// 3D view: the building from outside (podium, towers, parking, booms,
// streets), and inside (stacked floors, shops, escalators, lifts), plus the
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
// Curtain-wall glazing: `bands` storeys, lit windows at random.
function facadeTextures(cols, bands, seed = 1, warm = 0.75) {
  let r = seed; const rnd = () => ((r = (r * 9301 + 49297) % 233280) / 233280);
  const W = 512, H = 512;
  const cw = W / cols, bh = H / bands;
  const lit = [];
  for (let b = 0; b < bands; b++) for (let c = 0; c < cols; c++) lit.push(rnd() < warm ? 0.5 + rnd() * 0.5 : rnd() * 0.15);
  const map = canvasTex(W, H, (g) => {
    g.fillStyle = "#1b2233"; g.fillRect(0, 0, W, H);
    for (let b = 0; b < bands; b++) for (let c = 0; c < cols; c++) {
      const grd = g.createLinearGradient(0, b * bh, 0, (b + 1) * bh);
      grd.addColorStop(0, "#2c3a58"); grd.addColorStop(1, "#141c2e");
      g.fillStyle = grd; g.fillRect(c * cw + 2, b * bh + bh * 0.12, cw - 4, bh * 0.8);
    }
    g.fillStyle = "#0e121c";
    for (let b = 0; b <= bands; b++) g.fillRect(0, b * bh - 2, W, bh * 0.12);
  });
  const emissive = canvasTex(W, H, (g) => {
    g.fillStyle = "#000"; g.fillRect(0, 0, W, H);
    for (let b = 0; b < bands; b++) for (let c = 0; c < cols; c++) {
      const v = lit[b * cols + c];
      const hue = v > 0.5 ? `rgba(255,${205 + Math.round(v * 25)},${150 + Math.round(v * 50)},${v * 0.75})` : `rgba(120,160,240,${0.06 + v})`;
      g.fillStyle = hue; g.fillRect(c * cw + 3, b * bh + bh * 0.14, cw - 6, bh * 0.76);
    }
  });
  return { map, emissive };
}
const skyTexture = () => {
  const t = canvasTex(16, 512, (g, w, h) => {
    const grd = g.createLinearGradient(0, 0, 0, h);
    grd.addColorStop(0, "#05060c"); grd.addColorStop(0.45, "#141a34"); grd.addColorStop(0.72, "#3b2a4a"); grd.addColorStop(0.86, "#8a4a3c"); grd.addColorStop(1, "#d98a52");
    g.fillStyle = grd; g.fillRect(0, 0, w, h);
  });
  t.mapping = THREE.EquirectangularReflectionMapping;
  return t;
};
const pavingTexture = () => canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = "#1a1c24"; g.fillRect(0, 0, w, h);
  g.strokeStyle = "rgba(255,255,255,.05)"; g.lineWidth = 2;
  for (let i = 0; i <= 8; i++) { g.beginPath(); g.moveTo(i * 32, 0); g.lineTo(i * 32, h); g.stroke(); g.beginPath(); g.moveTo(0, i * 32); g.lineTo(w, i * 32); g.stroke(); }
}, [40, 40]);
const stripeTexture = () => canvasTex(64, 8, (g) => {
  for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? "#f4f4f4" : "#e03a3a"; g.fillRect(i * 8, 0, 8, 8); }
});

export function createView3D(host, mall, MALL, on) {
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  host.appendChild(renderer.domElement);
  const labels = new CSS2DRenderer();
  labels.domElement.className = "labels3d";
  host.appendChild(labels.domElement);

  const scene = new THREE.Scene();
  scene.background = skyTexture();
  scene.fog = new THREE.Fog("#1a1630", 170, 420);

  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 1200);
  camera.position.set(-200, 120, 250);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true; controls.dampingFactor = 0.07;
  controls.maxPolarAngle = Math.PI * 0.48;
  controls.minDistance = 12; controls.maxDistance = 320;
  controls.target.set(0, 40, 0);
  controls.autoRotateSpeed = 0.35;
  controls.addEventListener("start", () => { controls.autoRotate = false; });

  scene.add(new THREE.HemisphereLight("#a9b8ff", "#2a1a1a", 0.75));
  const sun = new THREE.DirectionalLight("#ffd2a8", 1.5);
  sun.position.set(-120, 90, 80); scene.add(sun);
  const rim = new THREE.PointLight("#7a6cff", 1400, 260); rim.position.set(80, 60, -80); scene.add(rim);

  // ---------- Site ----------
  const site = new THREE.Group(); scene.add(site);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(480, 64), new THREE.MeshStandardMaterial({ map: pavingTexture(), roughness: 0.95 }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.62; site.add(ground);
  const roadMat = new THREE.MeshStandardMaterial({ color: "#0f1016", roughness: 0.9 });
  const laneMat = new THREE.MeshBasicMaterial({ color: "#d7c28a" });
  const road = (x, z, w, d, along) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), roadMat); m.rotation.x = -Math.PI / 2; m.position.set(x, -0.58, z); site.add(m);
    const n = Math.floor((along === "x" ? w : d) / 8);
    for (let i = 0; i < n; i++) {
      const dash = new THREE.Mesh(new THREE.PlaneGeometry(along === "x" ? 3 : 0.35, along === "x" ? 0.35 : 3), laneMat);
      dash.rotation.x = -Math.PI / 2;
      dash.position.set(along === "x" ? x - w / 2 + 4 + i * 8 : x, -0.56, along === "x" ? z : z - d / 2 + 4 + i * 8); site.add(dash);
    }
  };
  road(0, 44, 360, 14, "x"); road(0, -96, 360, 14, "x"); road(-75, 0, 14, 200, "z"); road(110, 0, 14, 200, "z");

  // Trees and street lights (instanced)
  const treePos = [];
  for (let x = -150; x <= 150; x += 11) { treePos.push([x, 36]); if (x > 0) treePos.push([x, -40]); }
  for (let z = -30; z <= 30; z += 11) { treePos.push([-64, z]); }
  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.25, 0.35, 2.4, 6), new THREE.MeshStandardMaterial({ color: "#3b2a20" }), treePos.length);
  const crowns = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(2.1, 0), new THREE.MeshStandardMaterial({ color: "#2f6b48", roughness: 0.8, flatShading: true }), treePos.length);
  const lamps = new THREE.InstancedMesh(new THREE.SphereGeometry(0.28, 8, 6), new THREE.MeshBasicMaterial({ color: "#ffd9a0" }), treePos.length);
  const mtx = new THREE.Matrix4();
  treePos.forEach(([x, z], i) => {
    const s = 0.8 + ((i * 37) % 10) / 20;
    mtx.makeScale(1, s, 1).setPosition(x, 0.6, z); trunks.setMatrixAt(i, mtx);
    mtx.makeScale(s, s * 1.1, s).setPosition(x, 3 * s, z); crowns.setMatrixAt(i, mtx);
    mtx.makeTranslation(x + 5.5, 5.2, z + (z > 0 ? 2.6 : -2.6)); lamps.setMatrixAt(i, mtx);
  });
  site.add(trunks, crowns, lamps);

  // ---------- Building shell (fades out when you go inside) ----------
  const shell = new THREE.Group(); scene.add(shell);
  const shellMats = [];
  const shellMat = (m, base = 1) => { m.transparent = true; m.userData.base = base; shellMats.push(m); return m; };
  const nFloors = MALL.floors.length;
  const podiumH = nFloors * FLOOR_H;
  const { map: podMap, emissive: podEm } = facadeTextures(10, 3, 7, 0.85);
  const podium = (w, d, x, z) => {
    const tx = podMap.clone(), te = podEm.clone(); tx.needsUpdate = te.needsUpdate = true;
    tx.repeat.set(w / 20, 1); te.repeat.set(w / 20, 1);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, podiumH), shellMat(new THREE.MeshStandardMaterial({
      map: tx, emissiveMap: te, emissive: "#ffffff", emissiveIntensity: 0.8, roughness: 0.25, metalness: 0.6, side: THREE.DoubleSide,
    }), 0.96));
    m.position.set(x, podiumH / 2 - 0.6, z); return m;
  };
  const front = podium(103, 0, 0, 27.2), back = podium(103, 0, 0, -27.2);
  back.rotation.y = Math.PI;
  const west = podium(55, 0, -51.5, 0); west.rotation.y = -Math.PI / 2;
  const east = podium(55, 0, 51.5, 0); east.rotation.y = Math.PI / 2;
  shell.add(front, back, west, east);
  // Roof and parapet
  const roofMat = shellMat(new THREE.MeshStandardMaterial({ color: "#232838", roughness: 0.7, metalness: 0.2 }));
  const roof = new THREE.Mesh(new THREE.BoxGeometry(104, 1.2, 55.5), roofMat); roof.position.y = podiumH; shell.add(roof);
  const parapet = new THREE.LineSegments(new THREE.EdgesGeometry(roof.geometry), shellMat(new THREE.LineBasicMaterial({ color: "#ffc46b" }), 0.8));
  parapet.position.copy(roof.position); shell.add(parapet);
  // Pyramid skylight roof over Centre Court (the mall's signature roof, added in the 1990s)
  const pyrGeo = new THREE.ConeGeometry(PLAZA.r * S * 1.25, 9, 4, 1, true); pyrGeo.rotateY(Math.PI / 4);
  const pyramid = new THREE.Mesh(pyrGeo,
    shellMat(new THREE.MeshStandardMaterial({ color: "#b9e3ff", emissive: "#4aa6d8", emissiveIntensity: 0.75, roughness: 0.1, metalness: 0.3, side: THREE.DoubleSide }), 0.6));
  pyramid.position.y = podiumH + 5.1; shell.add(pyramid);
  const pyrEdges = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.ConeGeometry(PLAZA.r * S * 1.25 + 0.05, 9, 4, 3).rotateY(Math.PI / 4)),
    shellMat(new THREE.LineBasicMaterial({ color: "#e8f6ff" }), 0.7));
  pyrEdges.position.copy(pyramid.position); shell.add(pyrEdges);
  // Roof garden + plant
  const garden = new THREE.Mesh(new THREE.BoxGeometry(22, 0.6, 14), shellMat(new THREE.MeshStandardMaterial({ color: "#2e5e40", roughness: 0.9 })));
  garden.position.set(-28, podiumH + 0.9, 6); shell.add(garden);
  for (const [x, z] of [[18, 12], [24, 12], [18, -14]]) {
    const hv = new THREE.Mesh(new THREE.BoxGeometry(4, 2, 3), shellMat(new THREE.MeshStandardMaterial({ color: "#3a4054" })));
    hv.position.set(x, podiumH + 1.6, z); shell.add(hv);
  }
  // Sandton City Office Tower: 141 m, 22 storeys, concrete (Brutalist) with a
  // pyramid crown and spire from the recladding. Proportions are approximate.
  const blinkers = [];
  const TOWER = { x: 30, z: -12, w: 18, d: 18, h: 96 };
  {
    const { map, emissive } = facadeTextures(6, 22, 11, 0.4);
    const glass = [0, 1, 2, 3].map(() => shellMat(new THREE.MeshStandardMaterial({ map, emissiveMap: emissive, emissive: "#fff", emissiveIntensity: 0.7, roughness: 0.3, metalness: 0.5 })));
    const cap = shellMat(new THREE.MeshStandardMaterial({ color: "#2a2d36" }));
    const body = new THREE.Mesh(new THREE.BoxGeometry(TOWER.w, TOWER.h, TOWER.d), [glass[0], glass[1], cap, cap, glass[2], glass[3]]);
    body.position.set(TOWER.x, podiumH + TOWER.h / 2, TOWER.z); shell.add(body);
    // Concrete corner piers
    const concrete = shellMat(new THREE.MeshStandardMaterial({ color: "#8d8a82", roughness: 0.95 }));
    for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const pier = new THREE.Mesh(new THREE.BoxGeometry(2.4, TOWER.h + 1, 2.4), concrete);
      pier.position.set(TOWER.x + dx * (TOWER.w / 2 - 0.6), podiumH + TOWER.h / 2, TOWER.z + dz * (TOWER.d / 2 - 0.6)); shell.add(pier);
    }
    // Pyramid crown, lit edges and spire
    const crownGeo = new THREE.ConeGeometry(TOWER.w * 0.74, 14, 4).rotateY(Math.PI / 4);
    const crown = new THREE.Mesh(crownGeo, shellMat(new THREE.MeshStandardMaterial({ color: "#c9d6ea", emissive: "#ffc46b", emissiveIntensity: 0.35, metalness: 0.6, roughness: 0.25 })));
    crown.position.set(TOWER.x, podiumH + TOWER.h + 7, TOWER.z); shell.add(crown);
    const crownLines = new THREE.LineSegments(new THREE.EdgesGeometry(crownGeo), shellMat(new THREE.LineBasicMaterial({ color: "#ffd27f" })));
    crownLines.position.copy(crown.position); shell.add(crownLines);
    const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.45, 22, 8), shellMat(new THREE.MeshStandardMaterial({ color: "#e8ecf5", emissive: "#ffffff", emissiveIntensity: 0.6 })));
    spire.position.set(TOWER.x, podiumH + TOWER.h + 14 + 11, TOWER.z); shell.add(spire);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.5, 8, 6), new THREE.MeshBasicMaterial({ color: "#ff4d4d" }));
    tip.position.set(TOWER.x, podiumH + TOWER.h + 36.5, TOWER.z); shell.add(tip); blinkers.push(tip);
  }
  // Nelson Mandela Square: open piazza beside the mall (position approximate)
  const square = new THREE.Mesh(new THREE.BoxGeometry(46, 0.5, 30), new THREE.MeshStandardMaterial({ color: "#3a3630", roughness: 0.9 }));
  square.position.set(-30, -0.3, -66); site.add(square);
  const statue = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.2, 6, 10), new THREE.MeshStandardMaterial({ color: "#6b5a3a", metalness: 0.6, roughness: 0.4 }));
  statue.position.set(-30, 3, -64); site.add(statue);
  for (let i = 0; i < 6; i++) {
    const col = new THREE.Mesh(new THREE.BoxGeometry(1.2, 8, 1.2), new THREE.MeshStandardMaterial({ color: "#8d8a82" }));
    col.position.set(-50 + i * 8, 4, -80); site.add(col);
  }

  // Entrance canopies (glowing portals at each entrance)
  for (const e of mall.entrances) {
    const p = toWorld(e.x, e.y, e.floor);
    const outward = e.y > 300 ? 1 : -1;
    const can = new THREE.Mesh(new THREE.BoxGeometry(9, 0.5, 5), shellMat(new THREE.MeshStandardMaterial({ color: "#2a2f40", emissive: "#ffc46b", emissiveIntensity: 0.25 })));
    can.position.set(p.x, p.y + 5.2, 27.2 * outward + outward * 2.5); shell.add(can);
    const frame = new THREE.Mesh(new THREE.PlaneGeometry(7, 4.6), shellMat(new THREE.MeshBasicMaterial({ color: "#ffe2a8", side: THREE.DoubleSide }), 0.85));
    frame.position.set(p.x, p.y + 2.4, 27.25 * outward); shell.add(frame);
    if (e.floor > 0) { // bridge to the upper-level entrance
      const br = new THREE.Mesh(new THREE.BoxGeometry(6, 0.6, 16), shellMat(new THREE.MeshStandardMaterial({ color: "#3a4156", emissive: "#7fd3ff", emissiveIntensity: 0.15 })));
      br.position.set(p.x, p.y - 0.3, 27.2 * outward + outward * 8); shell.add(br);
    }
  }
  const extLabel = (text, pos, cls = "") => {
    const d = document.createElement("div"); d.className = "label3d ext " + cls; d.textContent = text;
    const o = new CSS2DObject(d); o.position.copy(pos); scene.add(o); return o;
  };
  const extLabels = [
    extLabel("Sandton City Office Tower · 141 m", new THREE.Vector3(TOWER.x, podiumH + TOWER.h + 40, TOWER.z)),
    extLabel("Nelson Mandela Square", new THREE.Vector3(-30, 9, -66)),
    ...mall.entrances.map(e => { const p = toWorld(e.x, e.y, e.floor); return extLabel(e.name, new THREE.Vector3(p.x, p.y + 8, p.z + (e.y > 300 ? 6 : -6)), "entrance"); }),
  ];

  // ---------- Parking deck with booms ----------
  const parking = new THREE.Group(); scene.add(parking);
  const deckMat = new THREE.MeshStandardMaterial({ color: "#2a2e3a", roughness: 0.85 });
  for (let l = 0; l < 3; l++) {
    const deck = new THREE.Mesh(new THREE.BoxGeometry(34, 0.6, 40), deckMat); deck.position.set(76, l * 4.2, -2); parking.add(deck);
    const edge = new THREE.LineSegments(new THREE.EdgesGeometry(deck.geometry), new THREE.LineBasicMaterial({ color: "#56607a" }));
    edge.position.copy(deck.position); parking.add(edge);
  }
  for (const x of [60, 76, 92]) for (const z of [-21, -2, 17]) {
    const col = new THREE.Mesh(new THREE.BoxGeometry(0.8, 8.4, 0.8), deckMat); col.position.set(x, 4.2, z); parking.add(col);
  }
  const carColors = ["#c9ccd6", "#2b2f3a", "#8a1c22", "#1e3a6e", "#e6e6e6", "#5b6170"];
  const cars = new THREE.InstancedMesh(new THREE.BoxGeometry(2, 1.1, 4), new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.6 }), 60);
  let ci = 0;
  for (let l = 0; l < 3 && ci < 60; l++) for (let r = 0; r < 2; r++) for (let k = 0; k < 10 && ci < 60; k++) {
    if (((l * 31 + r * 7 + k * 13) % 10) < 3) continue;
    mtx.makeTranslation(63 + k * 2.9, l * 4.2 + 0.85, -14 + r * 22); cars.setMatrixAt(ci, mtx);
    cars.setColorAt(ci, new THREE.Color(carColors[(l + r * 3 + k) % carColors.length])); ci++;
  }
  cars.count = ci; parking.add(cars);
  const pLabel = extLabel("Parking P1", new THREE.Vector3(76, 15, -2), "parking"); extLabels.push(pLabel);
  // Booms at the parking entrance
  const booms = [];
  const stripe = stripeTexture();
  for (const [x, dir] of [[68, 1], [84, -1]]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.6, 0.7), new THREE.MeshStandardMaterial({ color: "#f0c419" }));
    post.position.set(x, 0.2, 24); parking.add(post);
    const pivot = new THREE.Group(); pivot.position.set(x, 0.9, 24); parking.add(pivot);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(6.5, 0.22, 0.22), new THREE.MeshBasicMaterial({ map: stripe }));
    arm.position.x = dir * 3.25; pivot.add(arm);
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), new THREE.MeshBasicMaterial({ color: "#ff4040" }));
    lamp.position.set(0, 1.0, 0); post.add(lamp);
    booms.push({ pivot, dir, lamp, open: 0, target: 0 });
  }
  const boomLabel = extLabel("Boom gates", new THREE.Vector3(76, 4, 25), "boom"); extLabels.push(boomLabel);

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
      fade(new THREE.MeshStandardMaterial({ color: "#1b1f2d", roughness: 0.8, metalness: 0.1 }), 0.92));
    slab.position.y = -0.3; group.add(slab);
    const slabEdge = new THREE.LineSegments(new THREE.EdgesGeometry(slab.geometry), fade(new THREE.LineBasicMaterial({ color: "#3b4260" }), 1));
    slabEdge.position.copy(slab.position); group.add(slabEdge);
    for (const c of CONCOURSES) {
      const w = c.axis === "h" ? (c.to - c.from) * S : c.half * 2 * S;
      const d = c.axis === "h" ? c.half * 2 * S : (c.to - c.from) * S;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), fade(new THREE.MeshStandardMaterial({ color: "#2a3047", roughness: 0.3, metalness: 0.35 }), 1));
      m.rotation.x = -Math.PI / 2;
      const cx = c.axis === "h" ? (c.from + c.to) / 2 : c.at, cy = c.axis === "h" ? c.at : (c.from + c.to) / 2;
      m.position.set((cx - 500) * S, 0.02, (cy - 300) * S); group.add(m);
    }
    const plaza = new THREE.Mesh(new THREE.RingGeometry(PLAZA.r * S - 0.25, PLAZA.r * S, 64), fade(new THREE.MeshBasicMaterial({ color: "#d9b26a" }), 0.7));
    plaza.rotation.x = -Math.PI / 2; plaza.position.y = 0.04; group.add(plaza);

    for (const shop of mall.shops.filter(s => s.floor === f)) {
      const color = new THREE.Color(shop.category ? MALL.categories[shop.category].color : "#3a3f52");
      const { x, y, w, h } = shop.rect;
      const height = shop.anchor ? SHOP_H + 1.2 : SHOP_H;
      const mat = fade(new THREE.MeshStandardMaterial({
        color: color.clone().multiplyScalar(shop.vacant ? 0.5 : 0.55), emissive: color, emissiveIntensity: shop.vacant ? 0.02 : 0.12, roughness: 0.45, metalness: 0.15,
      }), shop.vacant ? 0.35 : 0.8);
      const box = new THREE.Mesh(new THREE.BoxGeometry(w * S, height, h * S), mat);
      box.position.set((x + w / 2 - 500) * S, height / 2, (y + h / 2 - 300) * S);
      box.userData = { shopId: shop.id, mat, base: 0.12 };
      group.add(box);
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(box.geometry),
        fade(new THREE.LineBasicMaterial({ color: color.clone().lerp(new THREE.Color("#fff"), 0.35) }), shop.vacant ? 0.2 : 0.75));
      edges.position.copy(box.position); group.add(edges);
      if (!shop.vacant) {
        const glowMat = fade(new THREE.MeshBasicMaterial({ color, blending: THREE.AdditiveBlending, depthWrite: false }), 0.9);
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

  // Escalators and lift
  const escMat = new THREE.MeshStandardMaterial({ color: "#c9d3ff", emissive: "#5866b8", emissiveIntensity: 0.4, metalness: 0.6, roughness: 0.3, transparent: true, opacity: 0.85 });
  for (const L of LINKS.filter(l => l.kind === "escalator")) {
    for (let f = 0; f < nFloors - 1; f++) {
      const a = toWorld(f % 2 ? L.x + 14 : L.x - 14, L.y, f), b = toWorld(f % 2 ? L.x - 14 : L.x + 14, L.y, f + 1);
      const len = a.distanceTo(b);
      const ramp = new THREE.Mesh(new THREE.BoxGeometry(len, 0.25, 1.1), escMat);
      ramp.position.copy(a).add(b).multiplyScalar(0.5);
      ramp.lookAt(b); ramp.rotateY(Math.PI / 2);
      scene.add(ramp);
    }
  }
  const lift = LINKS.find(l => l.kind === "lift");
  const top = (nFloors - 1) * FLOOR_H + 5;
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, top + 1, 24, 1, true),
    new THREE.MeshStandardMaterial({ color: "#9fe3ff", emissive: "#2a7fa0", emissiveIntensity: 0.5, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false }));
  const lp = toWorld(lift.x, lift.y, 0); shaft.position.set(lp.x, top / 2 - 0.5, lp.z); scene.add(shaft);
  const car = new THREE.Mesh(new THREE.BoxGeometry(2, 2.4, 2), new THREE.MeshStandardMaterial({ color: "#e8f7ff", emissive: "#64c8ff", emissiveIntensity: 0.6 }));
  car.position.set(lp.x, 1.2, lp.z); scene.add(car);

  // ---------- Route ----------
  let route = null; // {group, base, done, glow, total, idxCount, worldLen:[], track}
  const walker = new THREE.Group();
  const wDot = new THREE.Mesh(new THREE.SphereGeometry(0.6, 24, 16), new THREE.MeshBasicMaterial({ color: "#ffffff" }));
  const wHalo = new THREE.Mesh(new THREE.SphereGeometry(1.3, 24, 16), new THREE.MeshBasicMaterial({ color: "#ffcf7a", transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false }));
  const wLight = new THREE.PointLight("#ffcf7a", 80, 22);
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
    const base = new THREE.Mesh(new THREE.TubeGeometry(path, segs, 0.3, radial, false), new THREE.MeshBasicMaterial({ color: "#c79a55", transparent: true, opacity: 0.75 }));
    const glow = new THREE.Mesh(new THREE.TubeGeometry(path, segs, 0.95, radial, false),
      new THREE.MeshBasicMaterial({ color: "#ff9d4a", transparent: true, opacity: 0.18, blending: THREE.AdditiveBlending, depthWrite: false }));
    const done = new THREE.Mesh(new THREE.TubeGeometry(path, segs, 0.42, radial, false), new THREE.MeshBasicMaterial({ color: "#fff1c9" }));
    group.add(base, glow, done);
    const end = pts[pts.length - 1];
    const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 16, 20, 1, true),
      new THREE.MeshBasicMaterial({ color: "#ffd27f", transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    beacon.position.set(end.x, end.y + 8, end.z); group.add(beacon);
    const idxCount = base.geometry.index.count, perSeg = radial * 6;
    route = { group, base, glow, done, beacon, worldLen, track, idxCount, perSeg, segs, reveal: performance.now() };
    done.geometry.setDrawRange(0, 0);
    if (!reduceMotion) { base.geometry.setDrawRange(0, 0); glow.geometry.setDrawRange(0, 0); }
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
      const k = exterior ? 0.25 : fid === focusFloor ? (walkDim ? 0.5 : 1) : fid < focusFloor ? 0.32 : 0.07;
      for (const { mat, base } of entry.fades) mat.opacity = base * k;
      entry.labels.forEach(l => (l.visible = !exterior && (fid === focusFloor || l === entry.floorLabel)));
      entry.floorLabel.element.classList.toggle("active", fid === focusFloor);
    }
    extLabels.forEach(l => (l.visible = exterior));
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
    if (on) flyTarget(new THREE.Vector3(0, 40, 0), new THREE.Vector3(-200, 120, 250), 1600);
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
      m.userData.mat.emissiveIntensity = sel ? 0.9 : trip ? 0.45 : m.userData.base;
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
    flyTarget(new THREE.Vector3(76, 2, 20), new THREE.Vector3(48, 22, 62), 1400);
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
    if (exterior) flyTarget(new THREE.Vector3(0, 40, 0), new THREE.Vector3(-200, 120, 250), 1200);
    else flyTarget(new THREE.Vector3(0, focusFloor * FLOOR_H, 0), new THREE.Vector3(-55, focusFloor * FLOOR_H + 55, 80), 1200);
  }

  applyFloorFade();
  controls.autoRotate = !reduceMotion;
  return { start, stop, setFocus, setExterior, isExterior: () => exterior, setRoute, setSelected, setWalker, overview, openBoom, showParking };
}
