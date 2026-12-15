import pyarrow.parquet as pq, shapely, math, json, sys
from shapely.geometry import Point, LineString
B = pq.read_table("sandton_buildings.parquet").to_pylist()
R = pq.read_table("sandton_roads.parquet").to_pylist()
name = lambda r: (r["names"] or {}).get("primary") if r["names"] else None
sc = next(r for r in B if name(r) == "Sandton City")
g0 = shapely.from_wkb(sc["geometry"])
lat0, lon0 = g0.centroid.y, g0.centroid.x
cosl = math.cos(math.radians(lat0))
def to_m(x, y): return ((x - lon0) * cosl * 111320, (y - lat0) * 110540)
def tf(geom): return shapely.transform(geom, lambda a: [to_m(x, y) for x, y in a])
mall = tf(g0)
rect = mall.minimum_rotated_rectangle
c = list(rect.exterior.coords)
edges = [(c[i+1][0]-c[i][0], c[i+1][1]-c[i][1]) for i in range(2)]
long_e = max(edges, key=lambda e: math.hypot(*e))
theta = math.atan2(long_e[1], long_e[0])
if theta > math.pi/2: theta -= math.pi
if theta < -math.pi/2: theta += math.pi
L = max(math.hypot(*e) for e in edges)
cx, cy = rect.centroid.x, rect.centroid.y
K = 100 / L                      # world units per metre (mall long axis = 100 world units)
ct, st = math.cos(-theta), math.sin(-theta)
def W(x, y):                     # metres (east, north) -> world (x, z); z points "south"
    x, y = x - cx, y - cy
    xr, yr = x * ct - y * st, x * st + y * ct
    return [round(xr * K, 2), round(-yr * K, 2)]
def ring(poly): return [W(x, y) for x, y in list(poly.exterior.coords)[:-1]]

out = {"source": "Overture Maps Foundation (OpenStreetMap, Microsoft and Google open buildings), release 2026-11-18.0",
       "license": "ODbL (OpenStreetMap data) and CDLA Permissive 2.0 (ML buildings)",
       "worldUnitsPerMetre": round(K, 5), "north": [round(-math.sin(-theta)*1,4), round(-math.cos(-theta)*1,4)],
       "mall": ring(mall), "buildings": [], "roads": [], "labels": [], "points": {}}
# north vector: world direction of geographic north (0,1) after rotation
nx, ny = 0 * ct - 1 * st, 0 * st + 1 * ct
out["north"] = [round(nx, 4), round(-ny, 4)]

KNOWN = {}  # only heights present in the data are used
nms = None
for r in B:
    if r is sc: continue
    g = tf(shapely.from_wkb(r["geometry"]))
    polys = [g] if g.geom_type == "Polygon" else list(getattr(g, "geoms", []))
    nm = name(r)
    for p in polys:
        if p.area < 25: continue
        h = r["height"]; est = False
        if not h and r["num_floors"]: h = r["num_floors"] * 3.6; est = True
        if not h:
            est = True
            h = 9 if p.area < 250 else 15 if p.area < 1200 else 24 if p.area < 4000 else 30
        item = {"p": ring(p), "h": round(h * K, 2)}
        if nm: item["n"] = nm
        if est: item["e"] = 1
        if nm == "Nelson Mandela Square": item["plaza"] = 1; nms = p
        out["buildings"].append(item)
WIDTH = {"motorway": 16, "trunk": 14, "primary": 13, "secondary": 11, "tertiary": 9, "residential": 7, "unclassified": 6, "service": 5, "unknown": 5, "pedestrian": 4, "footway": 2.2, "steps": 2.2, "cycleway": 2.2}
best = {}
for r in R:
    g = tf(shapely.from_wkb(r["geometry"]))
    cls = r["class"] or "unknown"
    out["roads"].append({"c": cls, "w": round(WIDTH.get(cls, 5) * K, 2), "p": [W(x, y) for x, y in g.coords]})
    nm = name(r)
    if nm and cls in ("primary", "secondary", "tertiary") and (nm not in best or g.length > best[nm][0]):
        best[nm] = (g.length, g)
for nm, (ln, g) in best.items():
    if ln < 120: continue
    mid = g.interpolate(0.5, normalized=True)
    out["labels"].append({"t": nm, "kind": "road", "at": W(mid.x, mid.y)})
for r in B:
    nm = name(r)
    if nm in ("The Leonardo", "Michelangelo Towers", "Sandton Gautrain Station", "Sandton Convention Centre", "Johannesburg Stock Exchange", "Nelson Mandela Square", "Alice Lane Sandton", "DAVINCI Hotel and Suites", "Discovery", "Hilton Sandton") and nm not in [l["t"] for l in out["labels"]]:
        g = tf(shapely.from_wkb(r["geometry"]))
        h = r["height"] or (r["num_floors"] or 4) * 3.6
        out["labels"].append({"t": nm, "kind": "landmark", "at": W(g.centroid.x, g.centroid.y), "h": round(h * K, 2)})
# Real-world points on the mall's outline nearest to key roads / the square
def near(geom):
    p = mall.exterior.interpolate(mall.exterior.project(geom.centroid if geom.geom_type != "Point" else geom))
    return W(p.x, p.y)
for key, rn in (("rivonia", "Rivonia Road"), ("sandtonDrive", "Sandton Drive"), ("fifth", "5th Street")):
    if rn in best: out["points"][key] = near(best[rn][1])
if nms is not None: out["points"]["nms"] = near(nms)
print(len(out["buildings"]), len(out["roads"]), len(out["labels"]), out["points"], "K", K, "north", out["north"], file=sys.stderr)
json.dump(out, open("/home/user/shopdevelopmentproject/data/surroundings.json", "w"), separators=(",", ":"))
