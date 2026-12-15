// 3D overview of the mall: stacked floors, shop volumes, escalators, lifts,
// the active route as a glowing path, and a follow-camera walkthrough.
import * as THREE from "three";
import { OrbitControls } from "../vendor/OrbitControls.js";
import { CSS2DRenderer, CSS2DObject } from "../vendor/CSS2DRenderer.js";
import { CONCOURSES, PLAZA, LINKS } from "./layout.js";

const S = 0.1;           // plan unit -> world unit
const FLOOR_H = 9;       // world units between floors
const SHOP_H = 4.6;
export const toWorld = (x, y, f) => new THREE.Vector3((x - 500) * S, f * FLOOR_H, (y - 300) * S);

export function createView3D(host, mall, MALL, on) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  host.appendChild(renderer.domElement);
  const labels = new CSS2DRenderer();
  labels.domElement.className = "labels3d";
  host.appendChild(labels.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#0b0d14");
  scene.fog = new THREE.Fog("#0b0d14", 120, 260);

  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 600);
  camera.position.set(-60, 70, 95);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI * 0.47;
  controls.minDistance = 15; controls.maxDistance = 220;
  controls.target.set(0, FLOOR_H, 0);

  scene.add(new THREE.HemisphereLight("#bcd0ff", "#1a1420", 0.9));
  const sun = new THREE.DirectionalLight("#fff1dd", 1.4);
  sun.position.set(-40, 120, 60); scene.add(sun);
  const rim = new THREE.PointLight("#7a6cff", 900, 200); rim.position.set(60, 40, -60); scene.add(rim);

  // Ground glow
  const ground = new THREE.Mesh(new THREE.CircleGeometry(160, 64), new THREE.MeshBasicMaterial({ color: "#11131d" }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.6; scene.add(ground);
  const grid = new THREE.GridHelper(300, 60, "#1f2333", "#161926"); grid.position.y = -0.55; scene.add(grid);

  const floors = new Map(); // f -> {group, mats:[], labels:[]}
  const shopMeshes = [];
  const shopById = new Map();

  for (const floor of MALL.floors) {
    const f = floor.id;
    const group = new THREE.Group(); group.position.y = f * FLOOR_H; scene.add(group);
    const entry = { group, fades: [], labels: [] };
    floors.set(f, entry);
    const fade = (mat, base) => { mat.transparent = true; entry.fades.push({ mat, base }); return mat; };

    // Slab
    const slab = new THREE.Mesh(new THREE.BoxGeometry(100, 0.6, 52),
      fade(new THREE.MeshStandardMaterial({ color: "#1b1f2d", roughness: 0.8, metalness: 0.1 }), 0.92));
    slab.position.y = -0.3; group.add(slab);
    const slabEdge = new THREE.LineSegments(new THREE.EdgesGeometry(slab.geometry),
      fade(new THREE.LineBasicMaterial({ color: "#3b4260" }), 1));
    slabEdge.position.copy(slab.position); group.add(slabEdge);

    // Concourses
    for (const c of CONCOURSES) {
      const w = c.axis === "h" ? (c.to - c.from) * S : c.half * 2 * S;
      const d = c.axis === "h" ? c.half * 2 * S : (c.to - c.from) * S;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d),
        fade(new THREE.MeshStandardMaterial({ color: "#2a3047", roughness: 0.35, metalness: 0.3 }), 1));
      m.rotation.x = -Math.PI / 2;
      const cx = c.axis === "h" ? (c.from + c.to) / 2 : c.at, cy = c.axis === "h" ? c.at : (c.from + c.to) / 2;
      m.position.set((cx - 500) * S, 0.02, (cy - 300) * S); group.add(m);
    }
    const plaza = new THREE.Mesh(new THREE.RingGeometry(PLAZA.r * S - 0.25, PLAZA.r * S, 64),
      fade(new THREE.MeshBasicMaterial({ color: "#d9b26a" }), 0.7));
    plaza.rotation.x = -Math.PI / 2; plaza.position.y = 0.04; group.add(plaza);

    // Shops
    for (const shop of mall.shops.filter(s => s.floor === f)) {
      const color = new THREE.Color(shop.category ? MALL.categories[shop.category].color : "#3a3f52");
      const { x, y, w, h } = shop.rect;
      const height = shop.anchor ? SHOP_H + 1.2 : SHOP_H;
      const mat = fade(new THREE.MeshStandardMaterial({
        color: color.clone().multiplyScalar(shop.vacant ? 0.5 : 0.55), emissive: color, emissiveIntensity: shop.vacant ? 0.02 : 0.12,
        roughness: 0.45, metalness: 0.15,
      }), shop.vacant ? 0.35 : 0.78);
      const box = new THREE.Mesh(new THREE.BoxGeometry(w * S, height, h * S), mat);
      box.position.set((x + w / 2 - 500) * S, height / 2, (y + h / 2 - 300) * S);
      box.userData = { shopId: shop.id, mat, base: 0.12 };
      group.add(box);
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(box.geometry),
        fade(new THREE.LineBasicMaterial({ color: color.clone().lerp(new THREE.Color("#fff"), 0.35) }), shop.vacant ? 0.2 : 0.75));
      edges.position.copy(box.position); group.add(edges);
      // Shopfront strip
      if (!shop.vacant) {
        const glowMat = fade(new THREE.MeshBasicMaterial({ color, blending: THREE.AdditiveBlending, depthWrite: false }), 0.9);
        const [dx, dy] = shop.door;
        const horizontalFront = Math.abs(dy - y) < 1 || Math.abs(dy - (y + h)) < 1;
        const strip = new THREE.Mesh(new THREE.BoxGeometry(horizontalFront ? w * S * 0.86 : 0.12, 0.35, horizontalFront ? 0.12 : h * S * 0.86), glowMat);
        strip.position.set((dx - 500) * S, height - 0.5, (dy - 300) * S); group.add(strip);
        shopMeshes.push(box);
        shopById.set(shop.id, box);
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

    // Floor name
    const fl = document.createElement("div"); fl.className = "label3d floor-name"; fl.textContent = floor.name;
    const flo = new CSS2DObject(fl); flo.position.set(-52, 0.5, 27); group.add(flo); entry.labels.push(flo); entry.floorLabel = flo;
  }

  // Escalators between neighbouring floors
  const escMat = new THREE.MeshStandardMaterial({ color: "#c9d3ff", emissive: "#5866b8", emissiveIntensity: 0.4, metalness: 0.6, roughness: 0.3, transparent: true, opacity: 0.85 });
  for (const L of LINKS.filter(l => l.kind === "escalator")) {
    for (let f = 0; f < MALL.floors.length - 1; f++) {
      const a = toWorld(L.x - 14, L.y + (f % 2 ? 1.4 : -1.4), f), b = toWorld(L.x + 14, L.y + (f % 2 ? 1.4 : -1.4), f + 1);
      if (f % 2) { const t = a.x; a.x = b.x; b.x = t; }
      const len = a.distanceTo(b);
      const ramp = new THREE.Mesh(new THREE.BoxGeometry(len, 0.25, 1.1), escMat);
      ramp.position.copy(a).add(b).multiplyScalar(0.5);
      ramp.lookAt(b); ramp.rotateY(Math.PI / 2);
      scene.add(ramp);
    }
  }
  // Lift shaft
  const lift = LINKS.find(l => l.kind === "lift");
  const top = (MALL.floors.length - 1) * FLOOR_H + 5;
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, top + 1, 24, 1, true),
    new THREE.MeshStandardMaterial({ color: "#9fe3ff", emissive: "#2a7fa0", emissiveIntensity: 0.5, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false }));
  const lp = toWorld(lift.x, lift.y, 0); shaft.position.set(lp.x, top / 2 - 0.5, lp.z); scene.add(shaft);
  const car = new THREE.Mesh(new THREE.BoxGeometry(2, 2.4, 2), new THREE.MeshStandardMaterial({ color: "#e8f7ff", emissive: "#64c8ff", emissiveIntensity: 0.6 }));
  car.position.set(lp.x, 1.2, lp.z); scene.add(car);

  // Route + walker
  let routeGroup = null;
  const walker = new THREE.Group();
  const wDot = new THREE.Mesh(new THREE.SphereGeometry(0.75, 24, 16), new THREE.MeshBasicMaterial({ color: "#ffffff" }));
  const wHalo = new THREE.Mesh(new THREE.SphereGeometry(1.7, 24, 16), new THREE.MeshBasicMaterial({ color: "#ffcf7a", transparent: true, opacity: 0.25, blending: THREE.AdditiveBlending, depthWrite: false }));
  const wLight = new THREE.PointLight("#ffcf7a", 60, 18);
  walker.add(wDot, wHalo, wLight); walker.visible = false; scene.add(walker);

  function setRoute(points3) {
    if (routeGroup) { scene.remove(routeGroup); routeGroup.traverse(o => o.geometry?.dispose()); }
    routeGroup = null;
    if (!points3 || points3.length < 2) return;
    routeGroup = new THREE.Group();
    const pts = points3.map(p => toWorld(p.x, p.y, p.f).add(new THREE.Vector3(0, 0.6, 0)));
    const path = new THREE.CurvePath();
    for (let i = 0; i < pts.length - 1; i++) if (pts[i].distanceToSquared(pts[i + 1]) > 1e-6) path.add(new THREE.LineCurve3(pts[i], pts[i + 1]));
    const segs = Math.max(64, path.curves.length * 12);
    routeGroup.add(new THREE.Mesh(new THREE.TubeGeometry(path, segs, 0.32, 10, false),
      new THREE.MeshBasicMaterial({ color: "#ffd27f" })));
    routeGroup.add(new THREE.Mesh(new THREE.TubeGeometry(path, segs, 0.9, 10, false),
      new THREE.MeshBasicMaterial({ color: "#ff9d4a", transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false })));
    // End beacon
    const end = pts[pts.length - 1];
    const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 14, 20, 1, true),
      new THREE.MeshBasicMaterial({ color: "#ffd27f", transparent: true, opacity: 0.25, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    beacon.position.set(end.x, end.y + 7, end.z); routeGroup.add(beacon);
    scene.add(routeGroup);
  }

  // Floor focus
  let focusFloor = 0;
  function setFocus(f, opts = {}) {
    focusFloor = f;
    for (const [fid, entry] of floors) {
      const k = fid === f ? 1 : fid < f ? 0.32 : 0.07;
      for (const { mat, base } of entry.fades) mat.opacity = base * k;
      entry.labels.forEach(l => (l.visible = fid === f || l === entry.floorLabel));
      entry.floorLabel.element.classList.toggle("active", fid === f);
    }
    if (!opts.keepCamera) flyTarget(new THREE.Vector3(controls.target.x, f * FLOOR_H, controls.target.z));
  }

  let fly = null;
  function flyTarget(target, camPos) {
    fly = { t0: performance.now(), fromT: controls.target.clone(), toT: target, fromC: camera.position.clone(),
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
      const m = shopById.get(id);
      const p = m.getWorldPosition(new THREE.Vector3());
      const dir = camera.position.clone().sub(controls.target).normalize();
      flyTarget(p.clone(), p.clone().add(dir.multiplyScalar(48)));
      if (shop.floor !== focusFloor) setFocus(shop.floor, { keepCamera: true });
    }
  }

  // Picking
  const ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
  let downAt = null, hovered = null;
  const pick = (e) => {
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

  // Walkthrough follow-camera
  let follow = null; // {pos:Vector3, heading:Vector3}
  function setWalker(p) {
    if (!p) { walker.visible = false; follow = null; controls.enabled = true; return; }
    walker.visible = true;
    const pos = toWorld(p.x, p.y, p.fy ?? p.f).add(new THREE.Vector3(0, 1.4, 0));
    walker.position.copy(pos);
    if (p.follow) {
      controls.enabled = false;
      const h = new THREE.Vector3(p.hx || 1, 0, p.hy || 0).normalize();
      follow = { pos, h };
    } else { follow = null; controls.enabled = true; }
  }

  function resize() {
    const { clientWidth: w, clientHeight: h } = host;
    renderer.setSize(w, h, false); labels.setSize(w, h);
    camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(host); resize();

  let running = false;
  const clock = new THREE.Clock();
  function frame() {
    if (!running) return;
    requestAnimationFrame(frame);
    const t = clock.getElapsedTime();
    car.position.y = 1.2 + (Math.sin(t * 0.35) * 0.5 + 0.5) * (MALL.floors.length - 1) * FLOOR_H;
    wHalo.scale.setScalar(1 + Math.sin(t * 4) * 0.15);
    if (follow) {
      const desired = follow.pos.clone().sub(follow.h.clone().multiplyScalar(16)).add(new THREE.Vector3(0, 9, 0));
      camera.position.lerp(desired, 0.06);
      controls.target.lerp(follow.pos.clone().add(follow.h.clone().multiplyScalar(6)), 0.1);
      camera.lookAt(controls.target);
    } else if (fly) {
      const k = Math.min(1, (performance.now() - fly.t0) / 900), e = 1 - Math.pow(1 - k, 3);
      controls.target.lerpVectors(fly.fromT, fly.toT, e);
      camera.position.lerpVectors(fly.fromC, fly.toC, e);
      if (k >= 1) fly = null;
      controls.update();
    } else controls.update();
    renderer.render(scene, camera);
    labels.render(scene, camera);
  }
  function start() { if (!running) { running = true; resize(); frame(); } }
  function stop() { running = false; }
  function overview() {
    flyTarget(new THREE.Vector3(0, focusFloor * FLOOR_H, 0), new THREE.Vector3(-60, focusFloor * FLOOR_H + 62, 95));
  }

  return { start, stop, setFocus, setRoute, setSelected, setWalker, overview };
}
