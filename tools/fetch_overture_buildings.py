import pyarrow.dataset as ds, pyarrow.fs as fs, pyarrow.compute as pc, json, sys, os
from urllib.parse import urlparse
px = urlparse(os.environ.get("HTTPS_PROXY") or os.environ.get("https_proxy"))
s3 = fs.S3FileSystem(anonymous=True, region="us-west-2",
     proxy_options={"scheme": "http", "host": px.hostname, "port": px.port})
CLAT, CLON, D = -26.1075, 28.0531, 0.0065
path = "overturemaps-us-west-2/release/2026-11-18.0/theme=buildings/type=building/"
d = ds.dataset(path, filesystem=s3, format="parquet")
F = lambda k: pc.field(("bbox", k))
flt = (F("xmin") < CLON + D) & (F("xmax") > CLON - D) & (F("ymin") < CLAT + D) & (F("ymax") > CLAT - D)
t = d.to_table(filter=flt, columns=["id", "geometry", "height", "num_floors", "names", "class", "subtype", "sources"])
print("rows", t.num_rows, file=sys.stderr)
import pyarrow.parquet as pq; pq.write_table(t, "sandton_buildings.parquet")
