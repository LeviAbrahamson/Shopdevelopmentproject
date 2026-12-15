// 3D view: the building from outside (real footprint, office tower, booms,
// and the surrounding Sandton blocks and streets), and inside (stacked floors, shops, escalators, lifts), plus the
// active route and a smooth follow-camera walkthrough.
import * as THREE from "three";
import { OrbitControls } from "../vendor/OrbitControls.js";
import { CSS2DRenderer, CSS2DObject } from "../vendor/CSS2DRenderer.js";
import { CONCOURSES, PLAZA, LINKS } from "./layout.js";

const S = 0.1;           // plan unit -> world unit
const FLOOR_H = 9;       // world units between floors
const SHOP_H = 4.6;
export const toWorld = (x, y, f) => new THREE.Vector3((x - 500) * S, f * FLOOR_H, (y - 300) * S);

// ---------- Procedural textures ----------
function canvasTex(w, h, draw, repeat) {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (repeat) t.repeat.set(...repeat);
  t.anisotropy = 4;
  return t;
}
// Daylight facade: stone frame with glazed bands.
function dayFacade(cols, bands, { glass = ["#a9bccd", "#8297ab"], frame = "#ebe7e0", seed = 1 } = {}) {
  let r = seed; const rnd = () => ((r = (r * 9301 + 49297) % 233280) / 233280);
  const W = 512, H = 512, cw = W / cols, bh = H / bands;
  return canvasTex(W, H, (g) => {
    g.fillStyle = frame; g.fillRect(0, 0, W, H);
    for (let b = 0; b < bands; b++) for (let c = 0; c < cols; c++) {
      const grd = g.createLinearGradient(0, b * bh, 0, (b + 1) * bh);
      const k = rnd() * 0.12;
      grd.addColorStop(0, glass[0]); grd.addColorStop(1, glass[1]);
      g.globalAlpha = 0.88 + k; g.fillStyle = grd;
      g.fillRect(c * cw + cw * 0.08, b * bh + bh * 0.22, cw * 0.84, bh * 0.6);
    }
    g.globalAlpha = 1;
  });
}
const skyTexture = () => {
  const t = canvasTex(16, 512, (g, w, h) => {
    const grd = g.createLinearGradient(0, 0, 0, h);
    grd.addColorStop(0, "#9fb6d1"); grd.addColorStop(0.45, "#c6d5e5"); grd.addColorStop(0.8, "#e6ebef"); grd.addColorStop(1, "#efeeea");
    g.fillStyle = grd; g.fillRect(0, 0, w, h);
  });
  t.mapping = THREE.EquirectangularReflectionMapping;
  return t;
};
const stripeTexture = () => canvasTex(64, 8, (g) => {
  for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? "#f4f4f4" : "#e03a3a"; g.fillRect(i * 8, 0, 8, 8); }
});

export function createView3D(host, mall, MALL, on) {
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  host.appendChild(renderer.domElement);
  const labels = new CSS2DRenderer();
  labels.domElement.className = "labels3d";
  host.appendChild(labels.domElement);

  const scene = new THREE.Scene();
  scene.background = skyTexture();
  scene.fog = new THREE.Fog("#e8ebed", 320, 980);

  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 2400);
  camera.position.set(-140, 115, 165);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true; controls.dampingFactor = 0.07;
  controls.maxPolarAngle = Math.PI * 0.48;
  controls.minDistance = 12; controls.maxDistance = 640;
  controls.target.set(0, 8, -8);
  controls.autoRotateSpeed = 0.35;
  controls.addEventListener("start", () => { controls.autoRotate = false; });

  scene.add(new THREE.HemisphereLight("#ffffff", "#cdc6b8", 1.25));
  const sun = new THREE.DirectionalLight("#fff2e0", 2.3);
  sun.position.set(-150, 230, 110); scene.add(sun);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -220, right: 220, top: 220, bottom: -220, near: 10, far: 700 });
  sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.6;
  const rim = new THREE.DirectionalLight("#dfe7f2", 0.45); rim.position.set(90, 60, -120); scene.add(rim);

  // ---------- Site: the real neighbourhood ----------
  // Footprints, heights and streets come from Overture Maps (OpenStreetMap
  // and open building data), pre-projected by gen_surroundings.py into this
  // scene's frame. Heights are exaggerated by V so the skyline reads at this
  // scale; the interior floors are drawn separately (FLOOR_H apart).
  const V = 2.5;
  const site = new THREE.Group(); scene.add(site);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(900, 72), new THREE.MeshStandardMaterial({ color: "#e4e0d8", roughness: 1 }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.62; ground.receiveShadow = true; site.add(ground);

  const extLabels = [];
  const extLabel = (text, pos, cls = "", parent = scene) => {
    const d = document.createElement("div"); d.className = "label3d ext " + cls; d.textContent = text;
    const o = new CSS2DObject(d); o.position.copy(pos); parent.add(o); extLabels.push(o); return o;
  };

  // Prism builder: walls with world-scaled UVs, plus a triangulated roof.
  const ringOf = (ring) => {
    const pts = ring.map(p => [p[0], p[1]]);
    const a = pts[0], b = pts[pts.length - 1];
    if (a[0] === b[0] && a[1] === b[1]) pts.pop();
    let area = 0;
    for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; area += p[0] * q[1] - q[0] * p[1]; }
    if (area > 0) pts.reverse(); // walls face outward
    return pts;
  };
  const newAcc = () => ({ pos: [], uv: [] });
  function addWalls(acc, pts, y0, y1, su, sv, u0 = 0) {
    let u = u0;
    for (let i = 0; i < pts.length; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % pts.length];
      const len = Math.hypot(bx - ax, bz - az); if (len < 1e-4) continue;
      const ua = u / su, ub = (u + len) / su, va = y0 / sv, vb = y1 / sv;
      acc.pos.push(ax, y0, az, bx, y0, bz, bx, y1, bz, ax, y0, az, bx, y1, bz, ax, y1, az);
      acc.uv.push(ua, va, ub, va, ub, vb, ua, va, ub, vb, ua, vb);
      u += len;
    }
  }
  function addCap(acc, pts, y) {
    const tris = THREE.ShapeUtils.triangulateShape(pts.map(p => new THREE.Vector2(p[0], p[1])), []);
    for (const [i, j, k] of tris) {
      const A = pts[i], B = pts[j], C = pts[k];
      const ny = (B[1] - A[1]) * (C[0] - A[0]) - (B[0] - A[0]) * (C[1] - A[1]);
      const [P, Q] = ny >= 0 ? [B, C] : [C, B];
      acc.pos.push(A[0], y, A[1], P[0], y, P[1], Q[0], y, Q[1]);
      acc.uv.push(A[0] / 20, A[1] / 20, P[0] / 20, P[1] / 20, Q[0] / 20, Q[1] / 20);
    }
  }
  const geomOf = (acc) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(acc.pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(acc.uv, 2));
    g.computeVertexNormals(); return g;
  };

  const STOREY = 3.6 * 0.218 * V; // one storey in world units
  const surroundMats = [];
  const surround = new THREE.Group(); scene.add(surround);
  let SITE = null;
  const siteReady = fetch(new URL("../data/surroundings.json", import.meta.url)).then(r => r.json()).then(data => {
    SITE = data;
    const map = dayFacade(8, 8, { glass: ["#b9c6d2", "#9aaabb"], frame: "#ece8e1", seed: 23 });
    const walls = newAcc(), roofs = newAcc(), plazas = newAcc();
    let seed = 3;
    for (const b of data.buildings) {
      const pts = ringOf(b.p); if (pts.length < 3) continue;
      if (b.plaza) { addCap(plazas, pts, 0.06); continue; }
      const h = Math.max(1.2, b.h * V);
      seed = (seed * 9301 + 49297) % 233280;
      addWalls(walls, pts, 0, h, 16, STOREY * 8, (seed / 233280) * 16);
      addCap(roofs, pts, h);
    }
    const wallMat = new THREE.MeshStandardMaterial({ map, color: "#ffffff", roughness: 0.85, metalness: 0.05, side: THREE.DoubleSide, transparent: true });
    const roofMat = new THREE.MeshStandardMaterial({ color: "#d9d4cb", roughness: 0.95, side: THREE.DoubleSide, transparent: true });
    roofMat.userData.base = 0;
    const plazaMat = new THREE.MeshStandardMaterial({ color: "#dcd2c0", roughness: 0.95, side: THREE.DoubleSide });
    wallMat.userData.base = 0; surroundMats.push(wallMat, roofMat);
    const wallMesh = new THREE.Mesh(geomOf(walls), wallMat), roofMesh = new THREE.Mesh(geomOf(roofs), roofMat), plazaMesh = new THREE.Mesh(geomOf(plazas), plazaMat);
    wallMesh.castShadow = roofMesh.castShadow = true; roofMesh.receiveShadow = plazaMesh.receiveShadow = true;
    surround.add(wallMesh, roofMesh, plazaMesh);

    // Streets as flat ribbons, widest first so junctions read cleanly.
    const RANK = { primary: 4, secondary: 3, tertiary: 2, residential: 1, unknown: 1, service: 0 };
    const TONE = { primary: "#b9b5ae", secondary: "#c0bcb5", tertiary: "#c7c3bc", residential: "#cdc9c2", unknown: "#cdc9c2", service: "#d4d0c9" };
    const pos = [], col = [];
    const c = new THREE.Color();
    for (const r of data.roads) {
      const rank = RANK[r.c]; if (rank === undefined) continue; // skip footways, steps, cycleways
      c.set(TONE[r.c]); const y = -0.58 + rank * 0.006, hw = r.w / 2;
      for (let i = 0; i < r.p.length - 1; i++) {
        let [ax, az] = r.p[i], [bx, bz] = r.p[i + 1];
        const len = Math.hypot(bx - ax, bz - az); if (len < 1e-4) continue;
        const dx = (bx - ax) / len, dz = (bz - az) / len, nx = -dz * hw, nz = dx * hw;
        ax -= dx * hw * 0.5; az -= dz * hw * 0.5; bx += dx * hw * 0.5; bz += dz * hw * 0.5;
        pos.push(ax + nx, y, az + nz, bx + nx, y, bz + nz, bx - nx, y, bz - nz, ax + nx, y, az + nz, bx - nx, y, bz - nz, ax - nx, y, az - nz);
        for (let k = 0; k < 6; k++) col.push(c.r, c.g, c.b);
      }
    }
    const rg = new THREE.BufferGeometry();
    rg.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    rg.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    rg.computeVertexNormals();
    const roads = new THREE.Mesh(rg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide }));
    roads.receiveShadow = true; surround.add(roads);

    for (const l of data.labels) {
      if (l.kind === "road") extLabel(l.t, new THREE.Vector3(l.at[0], 0.6, l.at[1]), "road");
      else extLabel(l.t, new THREE.Vector3(l.at[0], Math.max(4, l.h * V) + 2.5, l.at[1]), "landmark");
    }
    const [nx, nz] = data.north;
    extLabel("N", new THREE.Vector3(nx * 150, 1, nz * 150), "north");
    applyFloorFade();
    return data;
  }).catch(err => { console.warn("Surroundings unavailable", err); });

  // ---------- Building shell (fades out when you go inside) ----------
  const shell = new THREE.Group(); scene.add(shell);
  const shellMats = [];
  const shellMat = (m, base = 1) => { m.transparent = true; m.userData.base = base; shellMats.push(m); return m; };
  const nFloors = MALL.floors.length;
  const SHELL_H = 24 * 0.218 * V; // ~24 m podium
  const blinkers = [];
  const TOWER = { x: 30, z: -12, w: 9, d: 9 };
  const TOWER_TOP = 141 * 0.218 * V; // Sandton City Office Tower, 141 m
  const footprintReady = siteReady.then(data => {
    if (!data) return;
    const pts = ringOf(data.mall);
    const map = dayFacade(10, 3, { glass: ["#8fa6bb", "#6d8499"], frame: "#f1ede6", seed: 7 });
    const w = newAcc(); addWalls(w, pts, -0.6, SHELL_H, 30, SHELL_H + 0.6);
    const wallMesh = new THREE.Mesh(geomOf(w), shellMat(new THREE.MeshStandardMaterial({ map, roughness: 0.5, metalness: 0.15, side: THREE.DoubleSide }), 0.98));
    wallMesh.castShadow = true; shell.add(wallMesh);
    const r = newAcc(); addCap(r, pts, SHELL_H);
    const roofMesh = new THREE.Mesh(geomOf(r), shellMat(new THREE.MeshStandardMaterial({ color: "#dcd6cc", roughness: 0.9, side: THREE.DoubleSide })));
    roofMesh.receiveShadow = true; shell.add(roofMesh);
    const edge = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts.map(p => new THREE.Vector3(p[0], SHELL_H + 0.05, p[1]))),
      shellMat(new THREE.LineBasicMaterial({ color: "#9a7442" }), 0.7));
    shell.add(edge);
  });
  // Pyramid skylight over Centre Court
  {
    const pyrGeo = new THREE.ConeGeometry(PLAZA.r * S * 1.15, 6, 4, 1, true).rotateY(Math.PI / 4);
    const pyramid = new THREE.Mesh(pyrGeo,
      shellMat(new THREE.MeshStandardMaterial({ color: "#b9d8ee", emissive: "#3f86b0", emissiveIntensity: 0.6, roughness: 0.1, metalness: 0.3, side: THREE.DoubleSide }), 0.7));
    pyramid.position.y = SHELL_H + 3; shell.add(pyramid);
    const pyrEdges = new THREE.LineSegments(new THREE.EdgesGeometry(pyrGeo), shellMat(new THREE.LineBasicMaterial({ color: "#dfeefa" }), 0.6));
    pyrEdges.position.copy(pyramid.position); shell.add(pyrEdges);
  }
  // Sandton City Office Tower: concrete piers, glazed infill, pyramid crown and spire
  {
    const bodyTop = TOWER_TOP - 13, bodyH = bodyTop - SHELL_H, cy = SHELL_H + bodyH / 2;
    const map = dayFacade(6, 22, { glass: ["#8ea4b9", "#6b8196"], frame: "#e2ddd4", seed: 11 });
    const glass = shellMat(new THREE.MeshStandardMaterial({ map, roughness: 0.45, metalness: 0.2 }));
    const cap = shellMat(new THREE.MeshStandardMaterial({ color: "#cfc9bf" }));
    const body = new THREE.Mesh(new THREE.BoxGeometry(TOWER.w, bodyH, TOWER.d), [glass, glass, cap, cap, glass, glass]);
    body.position.set(TOWER.x, cy, TOWER.z); body.castShadow = true; shell.add(body);
    const concrete = shellMat(new THREE.MeshStandardMaterial({ color: "#d3cec5", roughness: 0.95 }));
    for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const pier = new THREE.Mesh(new THREE.BoxGeometry(1.4, bodyH + 0.6, 1.4), concrete);
      pier.position.set(TOWER.x + dx * (TOWER.w / 2 - 0.3), cy, TOWER.z + dz * (TOWER.d / 2 - 0.3)); shell.add(pier);
    }
    const crownGeo = new THREE.ConeGeometry(TOWER.w * 0.74, 6, 4).rotateY(Math.PI / 4);
    const crown = new THREE.Mesh(crownGeo, shellMat(new THREE.MeshStandardMaterial({ color: "#c9d6ea", emissive: "#000000", emissiveIntensity: 0, metalness: 0.5, roughness: 0.3 })));
    crown.position.set(TOWER.x, bodyTop + 3, TOWER.z); shell.add(crown);
    const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.3, 7, 8), shellMat(new THREE.MeshStandardMaterial({ color: "#e8ecf5", emissive: "#ffffff", emissiveIntensity: 0.5 })));
    spire.position.set(TOWER.x, bodyTop + 6 + 3.5, TOWER.z); shell.add(spire);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.35, 8, 6), new THREE.MeshBasicMaterial({ color: "#ff4d4d" }));
    tip.position.set(TOWER.x, TOWER_TOP, TOWER.z); shell.add(tip); blinkers.push(tip);
    extLabel("Sandton City Office Tower · 141 m", new THREE.Vector3(TOWER.x, TOWER_TOP + 3, TOWER.z), "tower");
  }
  extLabel("Sandton City", new THREE.Vector3(-18, SHELL_H + 2, 8), "mall");

  // Entrances, placed on the real footprint (positions approximate)
  const ENTRANCE_AT = [[/parking/i, "parking"], [/rivonia/i, "rivonia"], [/sandton drive/i, "sandtonDrive"], [/mandela/i, "nms"]];
  footprintReady.then(() => {
    if (!SITE) return;
    for (const e of mall.entrances) {
      const key = ENTRANCE_AT.find(([re]) => re.test(e.name))?.[1]; if (!key) continue;
      if (key === "parking") continue; // shown by the boom gates label
      const [px, pz] = key === "parking" ? [SITE.points.sandtonDrive[0], SITE.points.sandtonDrive[1] - 9] : SITE.points[key];
      const len = Math.hypot(px, pz) || 1, ox = px / len, oz = pz / len;
      const can = new THREE.Mesh(new THREE.BoxGeometry(5, 0.35, 5), shellMat(new THREE.MeshStandardMaterial({ color: "#f4f1ec", emissive: "#9a7442", emissiveIntensity: 0.15 })));
      can.position.set(px + ox * 1.5, 4.2, pz + oz * 1.5); can.lookAt(0, 4.2, 0); shell.add(can);
      extLabel(e.name.replace(/\s*\(position approx\.\)/, ""), new THREE.Vector3(px + ox * 3, 7, pz + oz * 3), "entrance");
    }
    applyFloorFade();
  });

  // ---------- Parking entrance booms (Sandton Drive side, approximate) ----------
  const BOOM_AT = new THREE.Vector3(-56, 0, 16);
  const booms = [];
  const stripe = stripeTexture();
  for (const [dz, dir] of [[3.2, 1], [-3.2, -1]]) {
    const base = new THREE.Group(); base.position.set(BOOM_AT.x, 0, BOOM_AT.z + dz); base.rotation.y = Math.PI / 2; site.add(base);
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.4, 0.5), new THREE.MeshStandardMaterial({ color: "#e0b528" }));
    post.position.y = 0.1; base.add(post);
    const pivot = new THREE.Group(); pivot.position.y = 0.7; base.add(pivot);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(3, 0.16, 0.16), new THREE.MeshBasicMaterial({ map: stripe }));
    arm.position.x = dir * 1.5; pivot.add(arm);
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), new THREE.MeshBasicMaterial({ color: "#ff4040" }));
    lamp.position.set(0, 0.85, 0); post.add(lamp);
    booms.push({ pivot, dir, lamp, open: 0, target: 0 });
  }
  extLabel("Parking entrance · booms", new THREE.Vector3(BOOM_AT.x - 2, 4, BOOM_AT.z), "boom");

  // ---------- Interior floors ----------
  const floors = new Map();
  const shopMeshes = [];
  const shopById = new Map();
  for (const floor of MALL.floors) {
    const f = floor.id;
    const group = new THREE.Group(); group.position.y = f * FLOOR_H; scene.add(group);
    const entry = { group, fades: [], labels: [] };
    floors.set(f, entry);
    const fade = (mat, base) => { mat.transparent = true; entry.fades.push({ mat, base }); return mat; };

    const slab = new THREE.Mesh(new THREE.BoxGeometry(100, 0.6, 52),
      fade(new THREE.MeshStandardMaterial({ color: "#f3f1ec", roughness: 0.9, metalness: 0 }), 0.95));
    slab.position.y = -0.3; group.add(slab);
    const slabEdge = new THREE.LineSegments(new THREE.EdgesGeometry(slab.geometry), fade(new THREE.LineBasicMaterial({ color: "#c9c3b8" }), 1));
    slabEdge.position.copy(slab.position); group.add(slabEdge);
    for (const c of CONCOURSES) {
      const w = c.axis === "h" ? (c.to - c.from) * S : c.half * 2 * S;
      const d = c.axis === "h" ? c.half * 2 * S : (c.to - c.from) * S;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), fade(new THREE.MeshStandardMaterial({ color: "#e3ddd3", roughness: 0.6, metalness: 0 }), 1));
      m.rotation.x = -Math.PI / 2;
      const cx = c.axis === "h" ? (c.from + c.to) / 2 : c.at, cy = c.axis === "h" ? c.at : (c.from + c.to) / 2;
      m.position.set((cx - 500) * S, 0.02, (cy - 300) * S); group.add(m);
    }
    const plaza = new THREE.Mesh(new THREE.RingGeometry(PLAZA.r * S - 0.25, PLAZA.r * S, 64), fade(new THREE.MeshBasicMaterial({ color: "#9a7442" }), 0.7));
    plaza.rotation.x = -Math.PI / 2; plaza.position.y = 0.04; group.add(plaza);

    for (const shop of mall.shops.filter(s => s.floor === f)) {
      const color = new THREE.Color(shop.category ? MALL.categories[shop.category].color : "#c8c4bc");
      const { x, y, w, h } = shop.rect;
      const height = shop.anchor ? SHOP_H + 1.2 : SHOP_H;
      const mat = fade(new THREE.MeshStandardMaterial({
        color: shop.vacant ? new THREE.Color("#e2ded6") : color.clone().lerp(new THREE.Color("#ffffff"), 0.35), emissive: color, emissiveIntensity: shop.vacant ? 0 : 0.04, roughness: 0.6, metalness: 0,
      }), shop.vacant ? 0.35 : 0.8);
      const box = new THREE.Mesh(new THREE.BoxGeometry(w * S, height, h * S), mat);
      box.position.set((x + w / 2 - 500) * S, height / 2, (y + h / 2 - 300) * S);
      box.userData = { shopId: shop.id, mat, base: 0.04 };
      group.add(box);
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(box.geometry),
        fade(new THREE.LineBasicMaterial({ color: shop.vacant ? new THREE.Color("#c9c3b8") : color.clone().multiplyScalar(0.7) }), shop.vacant ? 0.4 : 0.8));
      edges.position.copy(box.position); group.add(edges);
      if (!shop.vacant) {
        const glowMat = fade(new THREE.MeshBasicMaterial({ color: color.clone().multiplyScalar(0.8), depthWrite: false }), 0.9);
        const [dx, dy] = shop.door;
        const horizontalFront = Math.abs(dy - y) < 1 || Math.abs(dy - (y + h)) < 1;
        const strip = new THREE.Mesh(new THREE.BoxGeometry(horizontalFront ? w * S * 0.86 : 0.12, 0.35, horizontalFront ? 0.12 : h * S * 0.86), glowMat);
        strip.position.set((dx - 500) * S, height - 0.5, (dy - 300) * S); group.add(strip);
        shopMeshes.push(box); shopById.set(shop.id, box);
        const div = document.createElement("div");
        div.className = "label3d" + (shop.anchor ? " anchor" : "");
        div.textContent = shop.name;
        div.style.setProperty("--c", color.getStyle());
        div.addEventListener("click", () => on.select(shop.id));
        const lab = new CSS2DObject(div); lab.position.set(box.position.x, height + 1.4, box.position.z);
        group.add(lab); entry.labels.push(lab);
        box.userData.label = div;
      }
    }
    const fl = document.createElement("div"); fl.className = "label3d floor-name"; fl.textContent = floor.name;
    const flo = new CSS2DObject(fl); flo.position.set(-52, 0.5, 27); group.add(flo); entry.labels.push(flo); entry.floorLabel = flo;
  }

  // Escalators and lift (interior only)
  const interior = new THREE.Group(); scene.add(interior);
  const escMat = new THREE.MeshStandardMaterial({ color: "#aeb8e8", emissive: "#5866b8", emissiveIntensity: 0.1, metalness: 0.6, roughness: 0.3, transparent: true, opacity: 0.85 });
  for (const L of LINKS.filter(l => l.kind === "escalator")) {
    for (let f = 0; f < nFloors - 1; f++) {
      const a = toWorld(f % 2 ? L.x + 14 : L.x - 14, L.y, f), b = toWorld(f % 2 ? L.x - 14 : L.x + 14, L.y, f + 1);
      const len = a.distanceTo(b);
      const ramp = new THREE.Mesh(new THREE.BoxGeometry(len, 0.25, 1.1), escMat);
      ramp.position.copy(a).add(b).multiplyScalar(0.5);
      ramp.lookAt(b); ramp.rotateY(Math.PI / 2);
      interior.add(ramp);
    }
  }
  const lift = LINKS.find(l => l.kind === "lift");
  const top = (nFloors - 1) * FLOOR_H + 5;
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, top + 1, 24, 1, true),
    new THREE.MeshStandardMaterial({ color: "#9fe3ff", emissive: "#2a7fa0", emissiveIntensity: 0.5, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false }));
  const lp = toWorld(lift.x, lift.y, 0); shaft.position.set(lp.x, top / 2 - 0.5, lp.z); interior.add(shaft);
  const car = new THREE.Mesh(new THREE.BoxGeometry(2, 2.4, 2), new THREE.MeshStandardMaterial({ color: "#e8f7ff", emissive: "#64c8ff", emissiveIntensity: 0.6 }));
  car.position.set(lp.x, 1.2, lp.z); interior.add(car);

  // ---------- Route ----------
  let route = null; // {group, base, done, glow, total, idxCount, worldLen:[], track}
  const walker = new THREE.Group();
  const wDot = new THREE.Mesh(new THREE.SphereGeometry(0.6, 24, 16), new THREE.MeshBasicMaterial({ color: "#ffffff" }));
  const wHalo = new THREE.Mesh(new THREE.SphereGeometry(1.3, 24, 16), new THREE.MeshBasicMaterial({ color: "#9a7442", transparent: true, opacity: 0.25, depthWrite: false }));
  const wLight = new THREE.PointLight("#fff2e0", 20, 18);
  walker.add(wDot, wHalo, wLight); walker.visible = false; scene.add(walker);
  const trackWorld = (p) => toWorld(p.x, p.y, 0).setY((p.fy ?? p.f) * FLOOR_H + 0.6);

  function setRoute(track) {
    if (route) { scene.remove(route.group); route.group.traverse(o => o.geometry?.dispose()); route = null; }
    if (!track || track.pts.length < 2) return;
    const group = new THREE.Group();
    const pts = track.pts.map(trackWorld);
    const path = new THREE.CurvePath();
    const worldLen = [0];
    for (let i = 0; i < pts.length - 1; i++) {
      const d = pts[i].distanceTo(pts[i + 1]);
      worldLen.push(worldLen[i] + d);
      if (d > 1e-4) path.add(new THREE.LineCurve3(pts[i], pts[i + 1]));
    }
    const segs = Math.min(1600, Math.max(120, Math.round(worldLen[worldLen.length - 1] * 3)));
    const radial = 10;
    const base = new THREE.Mesh(new THREE.TubeGeometry(path, segs, 0.3, radial, false), new THREE.MeshBasicMaterial({ color: "#a6783c", transparent: true, opacity: 0.85 }));
    const glow = new THREE.Mesh(new THREE.TubeGeometry(path, segs, 0.95, radial, false),
      new THREE.MeshBasicMaterial({ color: "#a6783c", transparent: true, opacity: 0.14, depthWrite: false }));
    const done = new THREE.Mesh(new THREE.TubeGeometry(path, segs, 0.42, radial, false), new THREE.MeshBasicMaterial({ color: "#23262d" }));
    group.add(base, glow, done);
    const end = pts[pts.length - 1];
    const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 16, 20, 1, true),
      new THREE.MeshBasicMaterial({ color: "#a6783c", transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide }));
    beacon.position.set(end.x, end.y + 8, end.z); group.add(beacon);
    const idxCount = base.geometry.index.count, perSeg = radial * 6;
    route = { group, base, glow, done, beacon, worldLen, track, idxCount, perSeg, segs, reveal: performance.now() };
    done.geometry.setDrawRange(0, 0);
    if (!reduceMotion) { base.geometry.setDrawRange(0, 0); glow.geometry.setDrawRange(0, 0); }
    group.visible = !exterior;
    scene.add(group);
  }
  // Map track arc length (cost) to world-space length along the tube.
  function worldFraction(s) {
    if (!route) return 0;
    const P = route.track.pts, W = route.worldLen;
    let lo = 0, hi = P.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (P[mid].s < s) lo = mid; else hi = mid; }
    const t = P[hi].s > P[lo].s ? (s - P[lo].s) / (P[hi].s - P[lo].s) : 1;
    return (W[lo] + (W[hi] - W[lo]) * t) / W[W.length - 1];
  }
  const rangeFor = (frac) => Math.round(frac * route.segs) * route.perSeg;

  // ---------- Modes and focus ----------
  let exterior = true, shellK = 1, shellTarget = 1;
  let focusFloor = 0, walkDim = false;
  function applyFloorFade() {
    for (const [fid, entry] of floors) {
      entry.group.visible = !exterior;
      const k = exterior ? 0 : fid === focusFloor ? (walkDim ? 0.5 : 1) : fid < focusFloor ? 0.32 : 0.07;
      for (const { mat, base } of entry.fades) mat.opacity = base * k;
      entry.labels.forEach(l => (l.visible = !exterior && (fid === focusFloor || l === entry.floorLabel)));
      entry.floorLabel.element.classList.toggle("active", fid === focusFloor);
    }
    extLabels.forEach(l => (l.visible = exterior));
    interior.visible = !exterior;
    if (route) route.group.visible = !exterior;
  }
  function setFocus(f, opts = {}) {
    focusFloor = f; applyFloorFade();
    if (!opts.keepCamera && !exterior) flyTarget(new THREE.Vector3(controls.target.x, f * FLOOR_H, controls.target.z));
  }
  function setExterior(on, opts = {}) {
    if (exterior === on && !opts.force) return;
    exterior = on; shellTarget = on ? 1 : 0; applyFloorFade();
    controls.autoRotate = on && !reduceMotion;
    if (opts.keepCamera) return;
    if (on) flyTarget(new THREE.Vector3(0, 8, -8), new THREE.Vector3(-140, 115, 165), 1600);
    else flyTarget(new THREE.Vector3(0, focusFloor * FLOOR_H, 0), new THREE.Vector3(-55, focusFloor * FLOOR_H + 55, 80), 1600);
  }

  let fly = null;
  function flyTarget(target, camPos, dur = 1000) {
    fly = { t0: performance.now(), dur: reduceMotion ? 1 : dur, fromT: controls.target.clone(), toT: target, fromC: camera.position.clone(),
      toC: camPos || camera.position.clone().add(target.clone().sub(controls.target)) };
  }

  function setSelected(id, tripIds = []) {
    for (const m of shopMeshes) {
      const sel = m.userData.shopId === id, trip = tripIds.includes(m.userData.shopId);
      m.userData.mat.emissiveIntensity = sel ? 0.55 : trip ? 0.25 : m.userData.base;
      m.userData.label.classList.toggle("selected", sel);
      m.userData.label.classList.toggle("trip", trip);
    }
    if (id) {
      const shop = mall.shops.find(s => s.id === id);
      if (exterior) setExterior(false, { keepCamera: true });
      if (shop.floor !== focusFloor) setFocus(shop.floor, { keepCamera: true });
      const p = shopById.get(id).getWorldPosition(new THREE.Vector3());
      const dir = camera.position.clone().sub(controls.target).normalize();
      if (dir.y < 0.35) { dir.y = 0.5; dir.normalize(); }
      flyTarget(p.clone(), p.clone().add(dir.multiplyScalar(46)), 1100);
    }
  }

  // Picking
  const ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
  let downAt = null, hovered = null;
  const pick = (e) => {
    if (exterior) return null;
    const r = renderer.domElement.getBoundingClientRect();
    mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(mouse, camera);
    const visible = shopMeshes.filter(m => mall.shops.find(s => s.id === m.userData.shopId).floor === focusFloor);
    return ray.intersectObjects(visible)[0]?.object;
  };
  renderer.domElement.addEventListener("pointerdown", e => (downAt = [e.clientX, e.clientY]));
  renderer.domElement.addEventListener("pointerup", e => {
    if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 5) return;
    const o = pick(e); if (o) on.select(o.userData.shopId); else on.background?.();
  });
  renderer.domElement.addEventListener("pointermove", e => {
    if (e.buttons) return;
    const o = pick(e);
    if (hovered && hovered !== o) hovered.userData.label.classList.remove("hover");
    hovered = o || null;
    if (o) o.userData.label.classList.add("hover");
    renderer.domElement.style.cursor = o ? "pointer" : "grab";
  });

  // ---------- Walkthrough ----------
  let follow = null;          // {pos, h} target from the app
  const camH = new THREE.Vector3(1, 0, 0);
  let progressS = 0;
  function setWalker(p, s = 0) {
    progressS = s;
    if (route) route.done.geometry.setDrawRange(0, rangeFor(worldFraction(s)));
    if (!p) { walker.visible = false; follow = null; controls.enabled = true; if (walkDim) { walkDim = false; applyFloorFade(); } return; }
    walker.visible = true;
    walker.position.copy(trackWorld(p)).add(new THREE.Vector3(0, 0.8, 0));
    if (p.follow) {
      if (exterior) setExterior(false, { keepCamera: true });
      controls.enabled = false; controls.autoRotate = false;
      const h = new THREE.Vector3(p.hx || 0, 0, p.hy || 0);
      if (h.lengthSq() < 1e-6) h.copy(camH); else h.normalize();
      if (!follow) camH.copy(h);
      follow = { pos: walker.position.clone(), h };
      if (!walkDim) { walkDim = true; applyFloorFade(); }
    } else { follow = null; controls.enabled = true; if (walkDim) { walkDim = false; applyFloorFade(); } }
  }

  function openBoom() { booms.forEach(b => (b.target = 1)); setTimeout(() => booms.forEach(b => (b.target = 0)), 4000); }
  function showParking() {
    if (!exterior) setExterior(true, { keepCamera: true });
    controls.autoRotate = false;
    flyTarget(BOOM_AT.clone().setY(1), BOOM_AT.clone().add(new THREE.Vector3(-26, 16, 22)), 1400);
  }

  function resize() {
    const { clientWidth: w, clientHeight: h } = host;
    if (!w || !h) return;
    renderer.setSize(w, h, false); labels.setSize(w, h);
    camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(host); resize();

  let running = false, last = performance.now();
  const clock = new THREE.Clock();
  function frame() {
    if (!running) return;
    requestAnimationFrame(frame);
    const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now;
    const t = clock.getElapsedTime();
    car.position.y = 1.2 + (Math.sin(t * 0.35) * 0.5 + 0.5) * (nFloors - 1) * FLOOR_H;
    wHalo.scale.setScalar(1 + Math.sin(t * 4) * 0.15);
    blinkers.forEach((b, i) => (b.visible = Math.sin(t * 2.2 + i) > 0));
    // Shell fade
    if (Math.abs(shellK - shellTarget) > 0.001) {
      shellK += (shellTarget - shellK) * (reduceMotion ? 1 : 1 - Math.exp(-dt * 4));
      if (Math.abs(shellK - shellTarget) < 0.01) shellK = shellTarget;
      for (const m of shellMats) m.opacity = m.userData.base * shellK;
      sun.castShadow = shellK > 0.5; // no outdoor shadows across the floors inside
      for (const m of surroundMats) {
        m.emissiveIntensity = m.userData.base * shellK;
        m.opacity = 0.05 + 0.95 * shellK; m.depthWrite = shellK > 0.95;
      }
      shell.visible = shellK > 0.01;
    }
    // Booms
    for (const b of booms) {
      b.open += (b.target - b.open) * (1 - Math.exp(-dt * 3));
      b.pivot.rotation.z = b.dir * b.open * (Math.PI / 2.1);
      b.lamp.material.color.set(b.open > 0.5 ? "#40ff7a" : "#ff4040");
    }
    // Route reveal
    if (route && !reduceMotion) {
      const k = Math.min(1, (now - route.reveal) / 1400), e = 1 - Math.pow(1 - k, 3);
      const n = rangeFor(e);
      route.base.geometry.setDrawRange(0, n); route.glow.geometry.setDrawRange(0, n);
      route.beacon.scale.y = Math.max(0.01, e);
    }
    if (follow) {
      const a = 1 - Math.exp(-dt * 3.2);
      camH.lerp(follow.h, 1 - Math.exp(-dt * 2.4)).normalize();
      const desired = follow.pos.clone().addScaledVector(camH, -19).add(new THREE.Vector3(0, 15, 0));
      camera.position.lerp(desired, a);
      controls.target.lerp(follow.pos.clone().addScaledVector(camH, 7), a);
      camera.lookAt(controls.target);
    } else if (fly) {
      const k = Math.min(1, (now - fly.t0) / fly.dur), e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      controls.target.lerpVectors(fly.fromT, fly.toT, e);
      camera.position.lerpVectors(fly.fromC, fly.toC, e);
      if (k >= 1) fly = null;
      controls.update();
    } else controls.update();
    renderer.render(scene, camera);
    labels.render(scene, camera);
  }
  function start() { if (!running) { running = true; last = performance.now(); resize(); frame(); } }
  function stop() { running = false; }
  function overview() {
    if (exterior) flyTarget(new THREE.Vector3(0, 8, -8), new THREE.Vector3(-140, 115, 165), 1200);
    else flyTarget(new THREE.Vector3(0, focusFloor * FLOOR_H, 0), new THREE.Vector3(-55, focusFloor * FLOOR_H + 55, 80), 1200);
  }

  applyFloorFade();
  controls.autoRotate = !reduceMotion;
  return { start, stop, setFocus, setExterior, isExterior: () => exterior, setRoute, setSelected, setWalker, overview, openBoom, showParking };
}
