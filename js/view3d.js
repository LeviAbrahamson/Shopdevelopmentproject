// 3D view: the building from outside (real footprint, office tower, booms,
// and the surrounding Sandton blocks and streets), and inside (stacked floors, shops, escalators, lifts), plus the
// active route and a smooth follow-camera walkthrough.
import * as THREE from "three";
import { OrbitControls } from "../vendor/OrbitControls.js";
import { CSS2DRenderer, CSS2DObject } from "../vendor/CSS2DRenderer.js";
import { CONCOURSES, PLAZA, LINKS, ESC_RUN } from "./layout.js";
import { mergeGeometries } from "../vendor/BufferGeometryUtils.js";

const S = 0.1;           // plan unit -> world unit
const FLOOR_H = 4;       // world units between floors (10 m)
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

  // ---------- Interior: shop units at human scale ----------
  // One world unit is 2.5 m (a plan unit is 0.25 m), so a person is ~0.7 tall.
  // Each shop is a real unit: glazed shopfront with a doorway, a sign band,
  // side and back walls, a floor finish and fixtures that suit its category.
  const UNIT_H = 2.4;              // shop walls, 6 m
  const CEIL_H = FLOOR_H - 0.4;    // concourse ceiling, 9 m
  const GLASS_H = 1.5;             // shopfront glazing, 3.75 m
  const DOOR_W = 1.3;              // doorway, 3.25 m
  const WALL_T = 0.08;
  const STYLE = { fashion: "apparel", sport: "apparel", luxury: "boutique", beauty: "shelves", tech: "shelves", books: "shelves",
    home: "shelves", grocery: "grocery", food: "food", leisure: "cinema", services: "bank" };
  const FLOOR_FINISH = { fashion: "wood", luxury: "stone", beauty: "stone", tech: "stone", food: "tile", grocery: "tile",
    home: "wood", books: "wood", sport: "wood", leisure: "dark", services: "stone" };
  const GOODS = ["#2f3a4a", "#c9b79c", "#8c3b3b", "#e9e4da", "#3d5a4a", "#b7894f", "#5b6f8f", "#d8c8b8", "#1f2228", "#a14e3a", "#7d8a6a", "#e3d3b8"];

  const texTile = canvasTex(512, 512, (g, w) => {
    let r = 5; const rnd = () => ((r = (r * 9301 + 49297) % 233280) / 233280);
    const n = 4, t = w / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const k = Math.round((rnd() - 0.5) * 10);
      g.fillStyle = `rgb(${236 + k},${231 + k},${223 + k})`; g.fillRect(i * t, j * t, t, t);
    }
    g.fillStyle = "#d6cfc4";
    for (let i = 0; i <= n; i++) { g.fillRect(i * t - 1.5, 0, 3, w); g.fillRect(0, i * t - 1.5, w, 3); }
  });
  const texStone = canvasTex(512, 512, (g, w) => {
    let r = 9; const rnd = () => ((r = (r * 9301 + 49297) % 233280) / 233280);
    g.fillStyle = "#f3efe9"; g.fillRect(0, 0, w, w);
    g.strokeStyle = "rgba(140,128,110,.10)"; g.lineWidth = 1.5;
    for (let v = 0; v < 26; v++) {
      g.beginPath(); const x = rnd() * w, y = rnd() * w; g.moveTo(x, y);
      g.bezierCurveTo(x + rnd() * 160 - 80, y + rnd() * 160 - 80, x + rnd() * 220 - 110, y + rnd() * 220 - 110, x + rnd() * 260 - 130, y + rnd() * 260 - 130); g.stroke();
    }
    g.fillStyle = "#dcd4c8"; g.fillRect(w / 2 - 1, 0, 2, w); g.fillRect(0, w / 2 - 1, w, 2); g.fillRect(0, 0, 2, w); g.fillRect(0, 0, w, 2);
  });
  const texWood = canvasTex(512, 512, (g, w) => {
    let r = 13; const rnd = () => ((r = (r * 9301 + 49297) % 233280) / 233280);
    const rows = 10, ph = w / rows;
    for (let i = 0; i < rows; i++) {
      let x = -rnd() * 200;
      while (x < w) {
        const len = 180 + rnd() * 220, k = Math.round((rnd() - 0.5) * 26);
        g.fillStyle = `rgb(${182 + k},${143 + k},${102 + k})`; g.fillRect(x, i * ph, len, ph);
        g.strokeStyle = "rgba(90,60,30,.12)"; g.lineWidth = 1;
        for (let l = 0; l < 4; l++) { g.beginPath(); g.moveTo(x, i * ph + 4 + l * ph / 4.5); g.lineTo(x + len, i * ph + 4 + l * ph / 4.5 + (rnd() - 0.5) * 4); g.stroke(); }
        g.fillStyle = "rgba(60,40,20,.35)"; g.fillRect(x, i * ph, 2, ph);
        x += len;
      }
      g.fillStyle = "rgba(60,40,20,.35)"; g.fillRect(0, i * ph, w, 1.5);
    }
  });
  const texDark = canvasTex(256, 256, (g, w) => {
    let r = 3; const rnd = () => ((r = (r * 9301 + 49297) % 233280) / 233280);
    g.fillStyle = "#2e2a31"; g.fillRect(0, 0, w, w);
    for (let i = 0; i < 1400; i++) { g.fillStyle = rnd() < 0.5 ? "rgba(255,255,255,.05)" : "rgba(120,60,90,.12)"; g.fillRect(rnd() * w, rnd() * w, 2, 2); }
  });
  const texCeil = canvasTex(512, 512, (g, w) => {
    g.fillStyle = "#f6f4ef"; g.fillRect(0, 0, w, w);
    g.fillStyle = "#e7e3db"; for (let i = 0; i <= 4; i++) { g.fillRect(i * w / 4 - 1, 0, 2, w); g.fillRect(0, i * w / 4 - 1, w, 2); }
  });
  // Lights are painted into the ceiling texture; the ceiling is unlit (evenly bright).
  {
    const g = texCeil.image.getContext("2d"), w = texCeil.image.width;
    for (const [x, y] of [[0.25, 0.25], [0.75, 0.75]]) {
      const grd = g.createRadialGradient(x * w, y * w, 4, x * w, y * w, 40);
      grd.addColorStop(0, "#ffffff"); grd.addColorStop(0.35, "#fffaf0"); grd.addColorStop(1, "rgba(255,250,240,0)");
      g.fillStyle = grd; g.beginPath(); g.arc(x * w, y * w, 40, 0, Math.PI * 2); g.fill();
    }
    texCeil.needsUpdate = true;
  }
  const FINISH_TEX = { tile: [texTile, 2.4], stone: [texStone, 4.8], wood: [texWood, 2.4], dark: [texDark, 2.4] };

  function signTexture(text, color) {
    const c = document.createElement("canvas"); c.width = 1024; c.height = 160;
    const g = c.getContext("2d");
    g.fillStyle = "#23252a"; g.fillRect(0, 0, 1024, 160);
    g.fillStyle = color; g.fillRect(0, 150, 1024, 10);
    let size = 88;
    const font = (s) => `600 ${s}px Inter, "Helvetica Neue", Arial, sans-serif`;
    g.font = font(size);
    while (g.measureText(text).width > 900 && size > 30) { size -= 4; g.font = font(size); }
    g.fillStyle = "#f7f4ee"; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(text, 512, 78);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return t;
  }

  // Geometry is collected into bins (one per material) and merged per floor,
  // so each floor draws as a few dozen meshes instead of thousands.
  const BOX = new THREE.BoxGeometry(1, 1, 1);
  const PLANE_UP = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const CYL = new THREE.CylinderGeometry(0.5, 0.5, 1, 14);
  const BALL = new THREE.SphereGeometry(0.5, 10, 8);
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3(), _e = new THREE.Euler();
  function put(bins, key, geom, base, [lx, ly, lz], [sx, sy, sz] = [1, 1, 1], { ry = 0, color, uv } = {}) {
    let g = geom.clone();
    _m.compose(_v.set(lx, ly, lz), _q.setFromEuler(_e.set(0, ry, 0)), _s.set(sx, sy, sz));
    g.applyMatrix4(_m); if (base) g.applyMatrix4(base);
    if (g.index) g = g.toNonIndexed();
    if (uv) { const a = g.attributes.uv; for (let i = 0; i < a.count; i++) a.setXY(i, a.getX(i) * uv[0], a.getY(i) * uv[1]); }
    if (key.endsWith("*")) {
      const c = new THREE.Color(color || "#ffffff"), n = g.attributes.position.count, arr = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) arr.set([c.r, c.g, c.b], i * 3);
      g.setAttribute("color", new THREE.BufferAttribute(arr, 3));
    }
    if (!bins.has(key)) bins.set(key, []);
    bins.get(key).push(g);
  }
  function flush(bins, mats, parent, { shadows = false } = {}) {
    for (const [key, list] of bins) {
      if (!list.length) continue;
      const mesh = new THREE.Mesh(mergeGeometries(list, false), mats[key]);
      mesh.receiveShadow = shadows; parent.add(mesh);
      list.forEach(g => g.dispose());
    }
    bins.clear();
  }

  // Walk-mode collision walls per floor, in plan units: [x1, y1, x2, y2].
  const walls = new Map();
  const floors = new Map();
  const shopMeshes = [];
  const shopById = new Map();
  const ceilMat = new THREE.MeshBasicMaterial({ map: texCeil, color: "#f2efe9", side: THREE.DoubleSide });
  const skyMat = new THREE.MeshBasicMaterial({ color: "#dfeaf3", side: THREE.DoubleSide });
  const bulkMat = new THREE.MeshStandardMaterial({ color: "#efebe4", roughness: 0.9 });
  const rnd0 = (seed) => { let r = seed; return () => ((r = (r * 9301 + 49297) % 233280) / 233280); };
  const hash = (s) => { let h = 7; for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) % 233280; return h; };

  for (const floor of MALL.floors) {
    const f = floor.id;
    const group = new THREE.Group(); group.position.y = f * FLOOR_H; scene.add(group);
    const entry = { group, fades: [], labels: [] };
    floors.set(f, entry);
    const fade = (mat, base) => { mat.transparent = true; entry.fades.push({ mat, base }); return mat; };
    const mk = (o, base = 1) => fade(new THREE.MeshStandardMaterial(o), base);
    const finish = (tex) => mk({ map: tex, roughness: tex === texStone ? 0.18 : tex === texWood ? 0.55 : 0.35, metalness: 0.02 });
    const mats = {
      wall: mk({ color: "#f1ede6", roughness: 0.92 }), frame: mk({ color: "#3a3d44", roughness: 0.4, metalness: 0.6 }),
      glass: fade(new THREE.MeshStandardMaterial({ color: "#d3e3ec", roughness: 0.04, metalness: 0.35, depthWrite: false }), 0.2),
      white: mk({ color: "#f7f5f1", roughness: 0.6 }), wood: mk({ color: "#b58d63", roughness: 0.6 }),
      metal: mk({ color: "#aeb3ba", roughness: 0.3, metalness: 0.85 }), dark: mk({ color: "#2b2e34", roughness: 0.5 }),
      "goods*": mk({ vertexColors: true, roughness: 0.75 }), hoard: mk({ color: "#e2ded6", roughness: 0.95 }),
      plant: mk({ color: "#5b7d50", roughness: 0.85 }), pot: mk({ color: "#cfc6b8", roughness: 0.8 }),
      tile: finish(texTile), stone: finish(texStone), wood_floor: finish(texWood), dark_floor: finish(texDark),
      concourse: finish(texStone), slab: finish(texTile),
    };
    const bins = new Map();
    const seg = [];
    walls.set(f, seg);

    // Slab, with a stone concourse inlaid
    const slab = new THREE.Mesh(BOX, fade(new THREE.MeshStandardMaterial({ color: "#e9e4dc", roughness: 0.9 }), 0.95));
    slab.scale.set(100, 0.6, 52); slab.position.y = -0.31; group.add(slab);
    put(bins, "slab", PLANE_UP, null, [0, 0.002, 0], [100, 1, 52], { uv: [100 / 2.4, 52 / 2.4] });
    for (const c of CONCOURSES) {
      const w = c.axis === "h" ? (c.to - c.from) * S : c.half * 2 * S;
      const d = c.axis === "h" ? c.half * 2 * S : (c.to - c.from) * S;
      const cx = c.axis === "h" ? (c.from + c.to) / 2 : c.at, cy = c.axis === "h" ? c.at : (c.from + c.to) / 2;
      put(bins, "concourse", PLANE_UP, null, [(cx - 500) * S, 0.006 + (c.axis === "h" ? 0.001 : 0), (cy - 300) * S], [w, 1, d], { uv: [w / 4.8, d / 4.8] });
    }
    const plaza = new THREE.Mesh(new THREE.RingGeometry(PLAZA.r * S - 0.18, PLAZA.r * S, 64), fade(new THREE.MeshBasicMaterial({ color: "#9a7442" }), 0.8));
    plaza.rotation.x = -Math.PI / 2; plaza.position.y = 0.012; group.add(plaza);
    const inlay = new THREE.Mesh(new THREE.RingGeometry(PLAZA.r * S * 0.55 - 0.08, PLAZA.r * S * 0.55, 48), fade(new THREE.MeshBasicMaterial({ color: "#b9a07a" }), 0.8));
    inlay.rotation.x = -Math.PI / 2; inlay.position.y = 0.012; group.add(inlay);
    // Mall outer boundary (walk collisions)
    seg.push([0, 40, 1000, 40], [1000, 40, 1000, 560], [1000, 560, 0, 560], [0, 560, 0, 40]);

    // Benches and planters along the main concourse
    for (const px of [170, 250, 420, 580, 750, 830]) for (const py of [279, 321]) {
      const wx = (px - 500) * S, wz = (py - 300) * S;
      if ((px + py) % 2) {
        put(bins, "wood", BOX, null, [wx, 0.19, wz], [0.9, 0.05, 0.22]);
        put(bins, "metal", BOX, null, [wx - 0.35, 0.09, wz], [0.04, 0.18, 0.2]);
        put(bins, "metal", BOX, null, [wx + 0.35, 0.09, wz], [0.04, 0.18, 0.2]);
      } else {
        put(bins, "pot", CYL, null, [wx, 0.2, wz], [0.5, 0.4, 0.5]);
        put(bins, "plant", BALL, null, [wx, 0.62, wz], [0.62, 0.62, 0.62]);
        put(bins, "plant", BALL, null, [wx + 0.12, 0.85, wz - 0.06], [0.42, 0.5, 0.42]);
      }
    }

    // Ceiling, bulkheads and perimeter walls: only shown while walking.
    const ceiling = new THREE.Group(); ceiling.visible = false; group.add(ceiling); entry.ceiling = ceiling;
    {
      const cg = new THREE.PlaneGeometry(100, 52).rotateX(Math.PI / 2);
      const a = cg.attributes.uv; for (let i = 0; i < a.count; i++) a.setXY(i, a.getX(i) * 100 / 4.8, a.getY(i) * 52 / 4.8);
      const ceil = new THREE.Mesh(cg, ceilMat); ceil.position.y = CEIL_H; ceiling.add(ceil);
      const sky = new THREE.Mesh(new THREE.CircleGeometry(PLAZA.r * S * 0.9, 48).rotateX(Math.PI / 2), skyMat);
      sky.position.y = CEIL_H - 0.02; ceiling.add(sky);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(PLAZA.r * S * 0.9, 0.08, 8, 64).rotateX(Math.PI / 2), bulkMat);
      ring.position.y = CEIL_H - 0.05; ceiling.add(ring);
      for (const [x, z, w, d] of [[0, -26, 100, 0.2], [0, 26, 100, 0.2], [-50, 0, 0.2, 52], [50, 0, 0.2, 52]]) {
        const m = new THREE.Mesh(BOX, bulkMat); m.scale.set(w, CEIL_H, d); m.position.set(x, CEIL_H / 2, z); ceiling.add(m);
      }
    }
    const ceilBins = new Map();

    for (const shop of mall.shops.filter(s => s.floor === f)) {
      const color = new THREE.Color(shop.category ? MALL.categories[shop.category].color : "#c8c4bc");
      const { x, y, w, h } = shop.rect;
      const [dx, dy] = shop.door;
      let rot, cx, cz, fw, dd;
      if (Math.abs(dy - y) < 1) { rot = 0; fw = w; dd = h; cx = x + w / 2; cz = y; }
      else if (Math.abs(dy - (y + h)) < 1) { rot = Math.PI; fw = w; dd = h; cx = x + w / 2; cz = y + h; }
      else if (Math.abs(dx - x) < 1) { rot = Math.PI / 2; fw = h; dd = w; cx = x; cz = y + h / 2; }
      else { rot = -Math.PI / 2; fw = h; dd = w; cx = x + w; cz = y + h / 2; }
      fw *= S; dd *= S;
      const base = new THREE.Matrix4().compose(new THREE.Vector3((cx - 500) * S, 0, (cz - 300) * S), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rot, 0)), new THREE.Vector3(1, 1, 1));
      const P = (key, geom, pos, scl, o) => put(bins, key, geom, base, pos, scl, o);
      const DW = Math.min(DOOR_W, fw * 0.45);

      // Walls
      P("wall", BOX, [0, UNIT_H / 2, dd - WALL_T / 2], [fw, UNIT_H, WALL_T]);
      P("wall", BOX, [-fw / 2 + WALL_T / 2, UNIT_H / 2, dd / 2], [WALL_T, UNIT_H, dd]);
      P("wall", BOX, [fw / 2 - WALL_T / 2, UNIT_H / 2, dd / 2], [WALL_T, UNIT_H, dd]);
      // Bulkhead above the shopfront, up to the concourse ceiling (walk mode)
      put(ceilBins, "bulk", BOX, base, [0, (UNIT_H + CEIL_H) / 2, 0], [fw, CEIL_H - UNIT_H, WALL_T]);
      // Collision: plan-space corners of the unit; the front keeps a doorway.
      const toPlan = (lx, lz) => { const p = new THREE.Vector3(lx / S, 0, lz / S).applyAxisAngle(new THREE.Vector3(0, 1, 0), rot); return [cx + p.x, cz + p.z]; };
      const [aL, aR, bL, bR] = [toPlan(-fw / 2, 0), toPlan(fw / 2, 0), toPlan(-fw / 2, dd), toPlan(fw / 2, dd)];
      seg.push([...aL, ...bL], [...bL, ...bR], [...bR, ...aR]);

      if (shop.vacant) {
        P("hoard", BOX, [0, UNIT_H / 2, WALL_T / 2], [fw, UNIT_H, WALL_T]);
        P("tile", PLANE_UP, [0, 0.01, dd / 2], [fw - 0.1, 1, dd - 0.1], { uv: [fw / 2.4, dd / 2.4] });
        seg.push([...aL, ...aR]);
        continue;
      }
      const gl = toPlan(-DW / 2, 0), gr = toPlan(DW / 2, 0);
      seg.push([...aL, ...gl], [...gr, ...aR]);

      // Shopfront: glazing either side of the doorway, frames, sign band
      const sideW = (fw - DW) / 2;
      for (const sgn of [-1, 1]) {
        P("glass", BOX, [sgn * (DW / 2 + sideW / 2), GLASS_H / 2, 0.03], [sideW, GLASS_H, 0.03]);
        const n = Math.max(1, Math.round(sideW / 1.1));
        for (let i = 0; i <= n; i++) P("frame", BOX, [sgn * (DW / 2 + (sideW * i) / n), GLASS_H / 2, 0.03], [0.05, GLASS_H, 0.07]);
        P("frame", BOX, [sgn * (DW / 2 + sideW / 2), 0.03, 0.03], [sideW, 0.06, 0.09]);
      }
      P("frame", BOX, [0, GLASS_H, 0.03], [fw, 0.07, 0.1]);
      P("dark", BOX, [0, GLASS_H + 0.32, 0], [fw, 0.56, 0.14]);
      P("wall", BOX, [0, (GLASS_H + 0.6 + UNIT_H) / 2, WALL_T / 2], [fw, UNIT_H - GLASS_H - 0.6, WALL_T]);

      const signMat = fade(new THREE.MeshStandardMaterial({ map: signTexture(shop.name, color.getStyle()), emissive: "#ffffff", emissiveIntensity: 0.25, roughness: 0.6 }), 1);
      signMat.emissiveMap = signMat.map;
      const signW = Math.min(fw * 0.9, 2.7);
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(signW, signW * 0.156), signMat);
      sign.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(0, GLASS_H + 0.32, -0.075), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI, 0)), new THREE.Vector3(1, 1, 1)).premultiply(base));
      group.add(sign);

      // Floor finish
      const [ftex, fsize] = FINISH_TEX[FLOOR_FINISH[shop.category] || "tile"];
      const fkey = ftex === texWood ? "wood_floor" : ftex === texDark ? "dark_floor" : ftex === texStone ? "stone" : "tile";
      P(fkey, PLANE_UP, [0, 0.01, dd / 2], [fw - 0.1, 1, dd - 0.1], { uv: [fw / fsize, dd / fsize] });

      // Fixtures
      const rnd = rnd0(hash(shop.id + shop.name));
      const pick = () => GOODS[Math.floor(rnd() * GOODS.length)];
      const x0 = -fw / 2 + 0.3, x1 = fw / 2 - 0.3, z0 = 0.7, z1 = dd - 0.3;
      const style = STYLE[shop.category] || "shelves";
      const wallRail = (side) => {
        const xr = side * (fw / 2 - 0.22);
        P("metal", BOX, [xr, 0.66, (z0 + z1) / 2], [0.03, 0.03, z1 - z0]);
        for (let z = z0 + 0.1; z < z1 - 0.05; z += 0.11 + rnd() * 0.05) P("goods*", BOX, [xr, 0.42, z], [0.3, 0.44 + rnd() * 0.08, 0.025], { color: pick() });
      };
      const shelfWall = (along, at, len, side) => { // along "x": back wall; "z": side wall
        const depth = 0.18;
        if (along === "x") P("white", BOX, [0, 0.55, at], [len, 1.1, depth]);
        else P("white", BOX, [at, 0.55, (z0 + z1) / 2], [depth, 1.1, len]);
        for (const yy of [0.25, 0.55, 0.85]) {
          let t = -len / 2 + 0.06;
          while (t < len / 2 - 0.08) {
            const wdt = 0.05 + rnd() * 0.1, hh = 0.12 + rnd() * 0.1;
            if (along === "x") P("goods*", BOX, [t + wdt / 2, yy + hh / 2, at - side * 0.03], [wdt, hh, 0.12], { color: pick() });
            else P("goods*", BOX, [at - side * 0.03, yy + hh / 2, (z0 + z1) / 2 + t + wdt / 2], [0.12, hh, wdt], { color: pick() });
            t += wdt + 0.01;
          }
        }
      };
      const table = (tx, tz, tw = 0.8, td = 0.45, mat = "wood") => {
        P(mat, BOX, [tx, 0.31, tz], [tw, 0.04, td]);
        P(mat, BOX, [tx, 0.15, tz], [tw * 0.8, 0.3, td * 0.7]);
        for (let i = 0; i < 4; i++) P("goods*", BOX, [tx - tw / 2 + 0.12 + i * (tw - 0.24) / 3, 0.36, tz + (rnd() - 0.5) * td * 0.4], [0.14, 0.06 + rnd() * 0.06, 0.12], { color: pick() });
      };
      const counter = (tx, tz, len) => { P("white", BOX, [tx, 0.23, tz], [len, 0.46, 0.32]); P("wood", BOX, [tx, 0.47, tz], [len + 0.04, 0.03, 0.36]); };

      if (style === "apparel" || style === "boutique") {
        wallRail(-1); wallRail(1);
        const nT = style === "boutique" ? 1 : Math.max(1, Math.round((z1 - z0) / 2.6));
        for (let i = 0; i < nT; i++) {
          const tz = z0 + 0.6 + (i + 0.5) * (z1 - z0 - 1.2) / nT;
          if (style === "boutique") { P("white", BOX, [0, 0.22, tz], [0.5, 0.44, 0.5]); P("glass", BOX, [0, 0.6, tz], [0.5, 0.32, 0.5]); P("goods*", BOX, [0, 0.5, tz], [0.16, 0.08, 0.12], { color: "#b7894f" }); }
          else table(0, tz, Math.min(1, fw * 0.3));
        }
        counter(x1 - 0.5, z1 - 0.35, 0.8);
        if (style === "boutique") shelfWall("x", z1 - 0.12, Math.max(0.6, fw - 1.6), 1);
      } else if (style === "grocery") {
        for (let z = z0 + 0.9; z < z1 - 0.6; z += 1.3) {
          P("white", BOX, [0, 0.33, z], [fw - 1.6, 0.66, 0.32]);
          for (const sd of [-1, 1]) for (const yy of [0.15, 0.36, 0.56]) {
            let t = -(fw - 1.6) / 2 + 0.05;
            while (t < (fw - 1.6) / 2 - 0.08) { const wdt = 0.06 + rnd() * 0.08; P("goods*", BOX, [t + wdt / 2, yy + 0.06, z + sd * 0.17], [wdt, 0.12, 0.05], { color: pick() }); t += wdt + 0.008; }
          }
        }
        for (let i = 0; i < 3; i++) P("dark", BOX, [x0 + 0.5 + i * 0.9, 0.2, z0 - 0.1], [0.5, 0.4, 0.28]);
      } else if (style === "food") {
        counter(0, z1 - 0.4, fw - 1);
        P("dark", BOX, [0, 1.0, z1 - 0.06], [fw - 1, 0.35, 0.02]);
        for (let tz = z0 + 0.4; tz < z1 - 1.1; tz += 1.0) for (const tx of [x0 + 0.6, x1 - 0.6]) {
          P("wood", CYL, [tx, 0.3, tz], [0.42, 0.03, 0.42]); P("metal", CYL, [tx, 0.15, tz], [0.04, 0.3, 0.04]);
          for (const o of [-0.32, 0.32]) P("dark", BOX, [tx + o, 0.17, tz], [0.16, 0.34, 0.16]);
        }
      } else if (style === "bank") {
        counter(0, z1 - 0.5, fw - 1.2);
        for (let i = 0; i < 3; i++) P("dark", BOX, [-fw / 4 + i * fw / 4, 0.58, z1 - 0.5], [0.22, 0.16, 0.02]);
        for (const qx of [-0.4, 0, 0.4]) P("metal", CYL, [qx, 0.2, z0 + 0.4], [0.05, 0.4, 0.05]);
        P("white", BOX, [x0 + 0.3, 0.35, z0 + 0.6], [0.3, 0.7, 0.25]);
      } else if (style === "cinema") {
        counter(0, z0 + 1.2, fw - 1.4);
        for (const sd of [-1, 1]) for (let z = z0 + 0.4; z < z1 - 0.4; z += 1.1) P("goods*", BOX, [sd * (fw / 2 - 0.12), 0.9, z], [0.03, 0.7, 0.48], { color: GOODS[Math.floor(rnd() * 6)] });
      } else {
        shelfWall("x", z1 - 0.12, fw - 0.6, 1);
        shelfWall("z", -fw / 2 + 0.2, z1 - z0 - 0.4, -1);
        shelfWall("z", fw / 2 - 0.2, z1 - z0 - 0.4, 1);
        const n = Math.max(1, Math.floor((z1 - z0 - 0.8) / 1.5));
        for (let i = 0; i < n; i++) table(0, z0 + 0.5 + i * 1.5, Math.min(1.2, fw * 0.35), 0.5, i % 2 ? "white" : "wood");
        counter(x1 - 0.7, z0 + 0.25, 0.9);
      }

      // Invisible pick box over the whole unit (clicks and highlights)
      const pickBox = new THREE.Mesh(BOX, new THREE.MeshBasicMaterial({ visible: false }));
      pickBox.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(0, UNIT_H / 2, dd / 2), new THREE.Quaternion(), new THREE.Vector3(fw, UNIT_H, dd)).premultiply(base));
      pickBox.userData = { shopId: shop.id, mat: signMat, base: 0.25 };
      group.add(pickBox);
      shopMeshes.push(pickBox); shopById.set(shop.id, pickBox);

      const div = document.createElement("div");
      div.className = "label3d" + (shop.anchor ? " anchor" : "");
      div.textContent = shop.name;
      div.style.setProperty("--c", color.getStyle());
      div.addEventListener("click", () => on.select(shop.id));
      const lab = new CSS2DObject(div);
      lab.position.set(((x + w / 2) - 500) * S, UNIT_H + 0.9, ((y + h / 2) - 300) * S);
      group.add(lab); entry.labels.push(lab);
      pickBox.userData.label = div;
    }
    flush(bins, mats, group, { shadows: false });
    flush(ceilBins, { bulk: bulkMat }, ceiling);

    // Escalator and lift footprints block walking (ride them with the buttons).
    for (const L of LINKS) {
      if (L.kind === "escalator") seg.push([L.x - ESC_RUN - 2, L.y - 6, L.x + ESC_RUN + 2, L.y - 6], [L.x + ESC_RUN + 2, L.y - 6, L.x + ESC_RUN + 2, L.y + 6], [L.x + ESC_RUN + 2, L.y + 6, L.x - ESC_RUN - 2, L.y + 6], [L.x - ESC_RUN - 2, L.y + 6, L.x - ESC_RUN - 2, L.y - 6]);
      else for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2, b = ((i + 1) / 10) * Math.PI * 2; seg.push([L.x + Math.cos(a) * 17, L.y + Math.sin(a) * 17, L.x + Math.cos(b) * 17, L.y + Math.sin(b) * 17]); }
    }

    const fl = document.createElement("div"); fl.className = "label3d floor-name"; fl.textContent = floor.name;
    const flo = new CSS2DObject(fl); flo.position.set(-52, 0.5, 27); group.add(flo); entry.labels.push(flo); entry.floorLabel = flo;
  }

  // Escalators (stepped ramps with glass balustrades) and the glass lift
  const interior = new THREE.Group(); scene.add(interior);
  const stepTex = canvasTex(64, 64, (g) => { g.fillStyle = "#8e939b"; g.fillRect(0, 0, 64, 64); g.fillStyle = "#5d6168"; for (let i = 0; i < 64; i += 8) g.fillRect(0, i, 64, 3); g.fillStyle = "#e0b64a"; g.fillRect(0, 0, 3, 64); g.fillRect(61, 0, 3, 64); });
  const balMat = new THREE.MeshStandardMaterial({ color: "#d3e3ec", roughness: 0.05, metalness: 0.3, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide });
  const railMat = new THREE.MeshStandardMaterial({ color: "#26282d", roughness: 0.5 });
  const sideMat = new THREE.MeshStandardMaterial({ color: "#c9ccd1", roughness: 0.35, metalness: 0.7 });
  for (const L of LINKS.filter(l => l.kind === "escalator")) {
    for (let f = 0; f < nFloors - 1; f++) {
      const a = toWorld(f % 2 ? L.x + ESC_RUN : L.x - ESC_RUN, L.y, f), b = toWorld(f % 2 ? L.x - ESC_RUN : L.x + ESC_RUN, L.y, f + 1);
      const len = a.distanceTo(b);
      const esc = new THREE.Group();
      esc.position.copy(a).add(b).multiplyScalar(0.5);
      esc.lookAt(b); esc.rotateY(Math.PI / 2);
      const st = stepTex.clone(); st.needsUpdate = true; st.repeat.set(len / 0.6, 1);
      const steps = new THREE.Mesh(new THREE.BoxGeometry(len, 0.22, 0.9), [sideMat, sideMat, new THREE.MeshStandardMaterial({ map: st, roughness: 0.4, metalness: 0.6 }), sideMat, sideMat, sideMat]);
      esc.add(steps);
      for (const sz of [-0.5, 0.5]) {
        const bal = new THREE.Mesh(new THREE.BoxGeometry(len, 0.42, 0.03), balMat); bal.position.set(0, 0.32, sz); esc.add(bal);
        const rail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.05, 0.08), railMat); rail.position.set(0, 0.55, sz); esc.add(rail);
      }
      interior.add(esc);
    }
  }
  const lift = LINKS.find(l => l.kind === "lift");
  const top = (nFloors - 1) * FLOOR_H + CEIL_H;
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, top + 0.6, 32, 1, true),
    new THREE.MeshStandardMaterial({ color: "#d3e3ec", roughness: 0.05, metalness: 0.3, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false }));
  const lp = toWorld(lift.x, lift.y, 0); shaft.position.set(lp.x, top / 2 - 0.3, lp.z); interior.add(shaft);
  for (let f = 0; f < nFloors; f++) {
    const ringF = new THREE.Mesh(new THREE.TorusGeometry(1.62, 0.05, 6, 40).rotateX(Math.PI / 2), railMat);
    ringF.position.set(lp.x, f * FLOOR_H + 0.03, lp.z); interior.add(ringF);
  }
  const car = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 1.2, 24), new THREE.MeshStandardMaterial({ color: "#eef3f6", roughness: 0.2, metalness: 0.4 }));
  car.position.set(lp.x, 0.6, lp.z); interior.add(car);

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
    // First-person: a slim guide line on the floor instead of the fat overview tube.
    const thin = new THREE.Mesh(new THREE.TubeGeometry(path, segs, 0.045, 6, false), new THREE.MeshBasicMaterial({ color: "#b0813f" }));
    thin.visible = false;
    group.add(base, glow, done, thin);
    const end = pts[pts.length - 1];
    const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 16, 20, 1, true),
      new THREE.MeshBasicMaterial({ color: "#a6783c", transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide }));
    beacon.position.set(end.x, end.y + 8, end.z); group.add(beacon);
    const idxCount = base.geometry.index.count, perSeg = radial * 6;
    route = { group, base, glow, done, thin, beacon, worldLen, track, idxCount, perSeg, segs, reveal: performance.now() };
    done.geometry.setDrawRange(0, 0);
    if (!reduceMotion) { base.geometry.setDrawRange(0, 0); glow.geometry.setDrawRange(0, 0); }
    group.visible = !exterior;
    if (walkOn) { base.visible = glow.visible = done.visible = beacon.visible = false; thin.visible = true; group.position.y = -0.55; }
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
  let walkOn = false, walkRideTo = -1;
  function applyFloorFade() {
    for (const [fid, entry] of floors) {
      const shown = fid === focusFloor || fid === walkRideTo;
      entry.group.visible = walkOn ? shown : !exterior;
      entry.ceiling.visible = walkOn && shown;
      const k = walkOn ? (shown ? 1 : 0) : exterior ? 0 : fid === focusFloor ? (walkDim ? 0.5 : 1) : fid < focusFloor ? 0.32 : 0.07;
      for (const { mat, base } of entry.fades) mat.opacity = base * k;
      entry.labels.forEach(l => (l.visible = !walkOn && !exterior && (fid === focusFloor || l === entry.floorLabel)));
      entry.floorLabel.element.classList.toggle("active", fid === focusFloor);
    }
    extLabels.forEach(l => (l.visible = exterior));
    interior.visible = !exterior;
    if (route) {
      route.group.visible = !exterior; route.group.position.y = walkOn ? -0.55 : 0;
      route.base.visible = route.glow.visible = route.done.visible = route.beacon.visible = !walkOn;
      route.thin.visible = walkOn;
    }
    extLabels.forEach(l => (l.visible = exterior && !walkOn));
    labels.domElement.style.display = walkOn ? "none" : "";
  }
  function setFocus(f, opts = {}) {
    if (walkOn) { if (!opts.keepCamera && f !== walkSt.f) teleportWalk(f); return; }
    focusFloor = f; applyFloorFade();
    if (!opts.keepCamera && !exterior) flyTarget(new THREE.Vector3(controls.target.x, f * FLOOR_H, controls.target.z));
  }
  function setExterior(on, opts = {}) {
    if (walkOn) exitWalk();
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
      m.userData.mat.emissiveIntensity = sel ? 0.9 : trip ? 0.55 : m.userData.base;
      m.userData.label.classList.toggle("selected", sel);
      m.userData.label.classList.toggle("trip", trip);
    }
    if (id && !walkOn) {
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
    if (walkOn) {
      walker.visible = false;
      if (!p || !p.follow) { if (walkSt.following) { walkSt.following = false; emitWalk(true); } return; }
      walkSt.following = true;
      walkSt.pos = { x: p.x, y: p.y };
      walkSt.fy = p.fy ?? p.f;
      const lo = Math.floor(walkSt.fy + 1e-6), hi = Math.ceil(walkSt.fy - 1e-6);
      const fNow = p.f ?? lo;
      if (fNow !== walkSt.f || walkRideTo !== (hi !== lo ? (lo === fNow ? hi : lo) : -1)) {
        walkSt.f = fNow; focusFloor = fNow; walkRideTo = hi !== lo ? (lo === fNow ? hi : lo) : -1; applyFloorFade(); on.walkFloor?.(fNow);
      }
      if (Math.hypot(p.hx || 0, p.hy || 0) > 1e-6) walkSt.yawTarget = Math.atan2(p.hy, p.hx);
      walkSt.pitch += (-0.05 - walkSt.pitch) * 0.1;
      return;
    }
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

  // ---------- Walk mode: first person, at eye height ----------
  // Positions are in plan units (0.25 m); the camera sits 1.65 m above the floor.
  const EYE = 0.66;
  const WALK_SPEED = 9.6;       // plan units/s (2.4 m/s, a brisk walk)
  const RADIUS = 1.6;           // body radius in plan units (0.4 m)
  const shopsByFloor = new Map(MALL.floors.map(fl => [fl.id, mall.shops.filter(s => s.floor === fl.id)]));
  const walkSt = { pos: { x: 500, y: 300 }, f: 0, fy: 0, yaw: 0, yawTarget: null, pitch: -0.04, keys: new Set(), joy: { x: 0, y: 0 },
    bob: 0, ride: null, following: false, lastKey: "" };

  function collide(p, f) {
    const segs = walls.get(f) || [];
    for (let it = 0; it < 3; it++) for (const [x1, y1, x2, y2] of segs) {
      const ex = x2 - x1, ey = y2 - y1, L2 = ex * ex + ey * ey || 1;
      const t = Math.max(0, Math.min(1, ((p.x - x1) * ex + (p.y - y1) * ey) / L2));
      const cx = x1 + ex * t, cy = y1 + ey * t, dx = p.x - cx, dy = p.y - cy, d = Math.hypot(dx, dy);
      if (d < RADIUS && d > 1e-6) { p.x = cx + (dx / d) * RADIUS; p.y = cy + (dy / d) * RADIUS; }
    }
  }
  function walkArea() {
    const { x, y } = walkSt.pos;
    if (Math.hypot(x - PLAZA.x, y - PLAZA.y) < PLAZA.r) return PLAZA.name;
    for (const c of CONCOURSES) {
      const inside = c.axis === "h" ? Math.abs(y - c.at) <= c.half && x >= c.from && x <= c.to : Math.abs(x - c.at) <= c.half && y >= c.from && y <= c.to;
      if (inside) return c.name;
    }
    return "";
  }
  function walkShop() {
    const { x, y } = walkSt.pos;
    return (shopsByFloor.get(walkSt.f) || []).find(s => x > s.rect.x + 1 && x < s.rect.x + s.rect.w - 1 && y > s.rect.y + 1 && y < s.rect.y + s.rect.h - 1) || null;
  }
  function walkNear() {
    const out = [];
    if (walkSt.ride || walkSt.following) return out;
    for (const L of LINKS) {
      const d = Math.hypot(walkSt.pos.x - L.x, walkSt.pos.y - L.y);
      if (L.kind === "escalator" && d < ESC_RUN + 24) {
        if (walkSt.f < nFloors - 1) out.push({ id: L.id, kind: "escalator", dir: 1, to: walkSt.f + 1, name: L.name });
        if (walkSt.f > 0) out.push({ id: L.id, kind: "escalator", dir: -1, to: walkSt.f - 1, name: L.name });
      }
      if (L.kind === "lift" && d < 42) for (let t = nFloors - 1; t >= 0; t--) if (t !== walkSt.f) out.push({ id: L.id, kind: "lift", to: t, name: L.name });
    }
    return out;
  }
  function emitWalk(force = false) {
    if (!walkOn) return;
    const shop = walkShop(), near = walkNear(), area = walkArea();
    const key = [walkSt.f, shop?.id, area, near.map(n => n.id + n.to).join(","), !!walkSt.ride, walkSt.following].join("|");
    if (!force && key === walkSt.lastKey) return;
    walkSt.lastKey = key;
    on.walkState?.({ f: walkSt.f, area, shop, near, riding: !!walkSt.ride, following: walkSt.following });
  }

  function placeWalk(x, y, f, yaw) {
    walkSt.pos = { x, y }; walkSt.f = f; walkSt.fy = f; walkSt.yaw = yaw; walkSt.yawTarget = null; walkSt.pitch = -0.04;
    collide(walkSt.pos, f);
    focusFloor = f; walkRideTo = -1; applyFloorFade();
  }
  function enterWalk(opts = {}) {
    let x = opts.x ?? 500, y = opts.y ?? 300, f = opts.f ?? focusFloor, yaw;
    if (opts.shopId) {
      const s = mall.shops.find(sh => sh.id === opts.shopId);
      const [dx, dy] = s.door, cx = s.rect.x + s.rect.w / 2, cy = s.rect.y + s.rect.h / 2;
      const len = Math.hypot(cx - dx, cy - dy) || 1, ix = (cx - dx) / len, iy = (cy - dy) / len;
      x = dx - ix * 30; y = dy - iy * 30; f = s.floor; yaw = Math.atan2(iy, ix);
    } else {
      const len = Math.hypot(500 - x, 300 - y) || 1;
      x += ((500 - x) / len) * 10; y += ((300 - y) / len) * 10;
      yaw = opts.yaw ?? Math.atan2(300 - y, 500 - x);
    }
    walkOn = true; exterior = false; shellTarget = 0;
    controls.enabled = false; controls.autoRotate = false; fly = null; follow = null;
    camera.fov = 70; camera.near = 0.05; camera.updateProjectionMatrix();
    walker.visible = false;
    placeWalk(x, y, f, yaw);
    if (opts.shopId) walkSt.pitch = 0.12;
    emitWalk(true);
  }
  function exitWalk() {
    if (!walkOn) return;
    walkOn = false; walkSt.ride = null; walkSt.following = false; walkSt.keys.clear(); walkSt.joy = { x: 0, y: 0 };
    camera.fov = 42; camera.near = 0.1; camera.updateProjectionMatrix();
    controls.enabled = true;
    const p = toWorld(walkSt.pos.x, walkSt.pos.y, walkSt.f);
    controls.target.copy(p);
    flyTarget(p.clone(), p.clone().add(new THREE.Vector3(-Math.cos(walkSt.yaw) * 30, 34, -Math.sin(walkSt.yaw) * 30)), 1100);
    walkRideTo = -1; applyFloorFade();
    on.walkState?.(null);
  }
  function teleportWalk(f) {
    if (walkSt.ride) return;
    const L = LINKS.find(l => l.kind === "lift");
    placeWalk(L.x, L.y + 24, f, Math.PI / 2);
    emitWalk(true);
    on.walkFloor?.(f);
  }
  function walkRide(opt) {
    if (!walkOn || walkSt.ride) return;
    const L = LINKS.find(l => l.id === opt.id), f = walkSt.f;
    let pts;
    if (opt.kind === "escalator") {
      const lo = opt.dir > 0 ? f : f - 1;
      const lowX = lo % 2 ? L.x + ESC_RUN : L.x - ESC_RUN, highX = lo % 2 ? L.x - ESC_RUN : L.x + ESC_RUN;
      const d = Math.sign(highX - lowX);
      pts = opt.dir > 0
        ? [[lowX - d * 12, L.y, f, 0], [lowX, L.y, f, 0], [highX, L.y, f + 1, 1], [highX + d * 14, L.y, f + 1, 0]]
        : [[highX + d * 12, L.y, f, 0], [highX, L.y, f, 0], [lowX, L.y, f - 1, 1], [lowX - d * 14, L.y, f - 1, 0]];
    } else {
      pts = [[L.x, L.y + 22, f, 0], [L.x, L.y + 6, f, 0], [L.x, L.y + 6, opt.to, 2], [L.x, L.y + 24, opt.to, 0]];
    }
    pts.unshift([walkSt.pos.x, walkSt.pos.y, f, 0]);
    const legs = [];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], flat = Math.hypot(b[0] - a[0], b[1] - a[1]);
      legs.push({ a, b, dur: b[3] === 1 ? 6 : b[3] === 2 ? 1.4 * Math.abs(b[2] - a[2]) + 0.8 : Math.max(0.25, flat / 14) });
    }
    walkSt.ride = { legs, i: 0, t: 0, to: opt.to, kind: opt.kind };
    walkRideTo = opt.to; applyFloorFade();
    emitWalk(true);
  }
  const easeIO = (k) => (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2);
  const angLerp = (a, b, t) => { let d = ((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI; return a + d * t; };

  function updateWalk(dt) {
    const prev = { ...walkSt.pos };
    if (walkSt.ride) {
      const r = walkSt.ride, leg = r.legs[r.i];
      r.t += dt;
      const k = Math.min(1, r.t / leg.dur), e = leg.b[3] ? easeIO(k) : k;
      walkSt.pos.x = leg.a[0] + (leg.b[0] - leg.a[0]) * e;
      walkSt.pos.y = leg.a[1] + (leg.b[1] - leg.a[1]) * e;
      walkSt.fy = leg.a[2] + (leg.b[2] - leg.a[2]) * e;
      const hx = leg.b[0] - leg.a[0], hy = leg.b[1] - leg.a[1];
      if (Math.hypot(hx, hy) > 1) walkSt.yaw = angLerp(walkSt.yaw, Math.atan2(hy, hx), 1 - Math.exp(-dt * 5));
      if (leg.b[3] === 2) car.position.y = walkSt.fy * FLOOR_H + 0.6;
      if (k >= 1) {
        r.i++; r.t = 0;
        if (r.i >= r.legs.length) {
          walkSt.ride = null; walkSt.f = r.to; walkSt.fy = r.to; focusFloor = r.to; walkRideTo = -1;
          applyFloorFade(); on.walkFloor?.(r.to); emitWalk(true);
        }
      }
    } else if (walkSt.following) {
      // position set by setWalker (first-person walkthrough)
    } else {
      const K = walkSt.keys;
      const turn = (K.has("arrowleft") ? -1 : 0) + (K.has("arrowright") ? 1 : 0);
      walkSt.yaw += turn * 1.9 * dt;
      const fwd = (K.has("w") || K.has("arrowup") ? 1 : 0) - (K.has("s") || K.has("arrowdown") ? 1 : 0) + walkSt.joy.y;
      const str = (K.has("d") ? 1 : 0) - (K.has("a") ? 1 : 0) + walkSt.joy.x;
      const mag = Math.hypot(fwd, str);
      if (mag > 0.05) {
        const sp = WALK_SPEED * (K.has("shift") ? 2.2 : 1) * Math.min(1, mag) / mag;
        const cx = Math.cos(walkSt.yaw), cy = Math.sin(walkSt.yaw);
        walkSt.pos.x += (cx * fwd - cy * str) * sp * dt;
        walkSt.pos.y += (cy * fwd + cx * str) * sp * dt;
        collide(walkSt.pos, walkSt.f);
      }
    }
    if (walkSt.yawTarget != null) walkSt.yaw = angLerp(walkSt.yaw, walkSt.yawTarget, 1 - Math.exp(-dt * 3));
    const moved = Math.hypot(walkSt.pos.x - prev.x, walkSt.pos.y - prev.y);
    const onRamp = walkSt.fy % 1 !== 0;
    if (!onRamp && moved > 0.001) walkSt.bob += moved * 0.75; else walkSt.bob *= 0.9;
    const p = toWorld(walkSt.pos.x, walkSt.pos.y, 0);
    const stepUp = onRamp && walkSt.ride?.kind === "escalator" ? 0.12 : 0;
    camera.position.set(p.x, walkSt.fy * FLOOR_H + EYE + stepUp + Math.sin(walkSt.bob) * 0.022, p.z);
    const cp = Math.cos(walkSt.pitch);
    camera.lookAt(p.x + Math.cos(walkSt.yaw) * cp, camera.position.y + Math.sin(walkSt.pitch), p.z + Math.sin(walkSt.yaw) * cp);
    if (Math.abs(camera.position.x - (lastEmitPos?.x ?? 1e9)) + Math.abs(camera.position.z - (lastEmitPos?.z ?? 1e9)) > 0.3) { lastEmitPos = camera.position.clone(); emitWalk(); }
  }
  let lastEmitPos = null;

  // Look around: drag on the view (mouse or touch)
  let lookFrom = null;
  renderer.domElement.addEventListener("pointerdown", (e) => { if (walkOn) lookFrom = [e.clientX, e.clientY, walkSt.yaw, walkSt.pitch]; });
  addEventListener("pointermove", (e) => {
    if (!walkOn || !lookFrom || !e.buttons) return;
    const s = 0.0042;
    walkSt.yawTarget = null;
    walkSt.yaw = lookFrom[2] - (e.clientX - lookFrom[0]) * s * -1;
    walkSt.pitch = Math.max(-1.1, Math.min(1.0, lookFrom[3] - (e.clientY - lookFrom[1]) * s));
  });
  addEventListener("pointerup", () => { lookFrom = null; });
  const typing = () => /INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName || "");
  addEventListener("keydown", (e) => {
    if (!walkOn || typing()) return;
    const k = e.key.toLowerCase();
    if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright", "shift"].includes(k)) {
      walkSt.keys.add(k); if (k.startsWith("arrow")) e.preventDefault();
    }
  });
  addEventListener("keyup", (e) => walkSt.keys.delete(e.key.toLowerCase()));
  addEventListener("blur", () => walkSt.keys.clear());
  function setWalkInput(x, y) { walkSt.joy = { x, y }; }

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
    if (!(walkOn && walkSt.ride?.kind === "lift")) car.position.y = 0.6 + (Math.sin(t * 0.35) * 0.5 + 0.5) * (nFloors - 1) * FLOOR_H;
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
    if (walkOn) {
      updateWalk(dt);
    } else if (follow) {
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
  return { start, stop, setFocus, setExterior, isExterior: () => exterior, setRoute, setSelected, setWalker, overview, openBoom, showParking,
    enterWalk, exitWalk, isWalking: () => walkOn, walkRide, setWalkInput };
}
