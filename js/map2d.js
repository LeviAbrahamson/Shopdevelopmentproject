// Interactive 2D floor plan drawn as SVG, with pan and zoom.
import { PLAN, CONCOURSES, PLAZA, LINKS } from "./layout.js";

const NS = "http://www.w3.org/2000/svg";
const el = (tag, attrs = {}, parent) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
};

const ICONS = {
  escalator: "M-7 6 L-2 6 L4 -4 L8 -4 M-7 6 L-7 3 M8 -4 L8 -1",
  lift: "M-6 -7 H6 V7 H-6 Z M-3 -1 L0 -4 L3 -1 M-3 2 L0 5 L3 2",
};

export function createMap2D(svg, mall, MALL, on) {
  const pad = 40;
  let view = { x: -pad, y: -pad, w: PLAN.w + pad * 2, h: PLAN.h + pad * 2 };
  const setVB = () => svg.setAttribute("viewBox", `${view.x} ${view.y} ${view.w} ${view.h}`);
  setVB();
  svg.setAttribute("preserveAspectRatio", "xMidYMid meet");

  const defs = el("defs", {}, svg);
  defs.innerHTML = `
    <filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="5" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
    <filter id="softshadow" x="-10%" y="-10%" width="130%" height="130%"><feDropShadow dx="0" dy="6" stdDeviation="10" flood-color="#3b3226" flood-opacity=".12"/></filter>
    <radialGradient id="plazaGrad"><stop offset="0" stop-color="#9a7442" stop-opacity=".1"/><stop offset="1" stop-color="#9a7442" stop-opacity=".02"/></radialGradient>
    <linearGradient id="floorGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#f2efe9"/></linearGradient>`;

  const world = el("g", { class: "world" }, svg);
  let layer = null;
  let state = {};

  function render(s) {
    state = s;
    const f = s.floor;
    const old = layer;
    layer = el("g", { class: "floor-layer entering" }, world);
    requestAnimationFrame(() => layer.classList.remove("entering"));
    if (old) { old.classList.add("leaving"); setTimeout(() => old.remove(), 350); }

    el("rect", { x: 0, y: 40, width: PLAN.w, height: PLAN.h - 80, rx: 28, fill: "url(#floorGrad)", filter: "url(#softshadow)", class: "floor-base" }, layer);

    // Concourses
    for (const c of CONCOURSES) {
      const r = c.axis === "h"
        ? { x: c.from, y: c.at - c.half, width: c.to - c.from, height: c.half * 2 }
        : { x: c.at - c.half, y: c.from, width: c.half * 2, height: c.to - c.from };
      el("rect", { ...r, rx: 10, class: "concourse" }, layer);
    }
    el("circle", { cx: PLAZA.x, cy: PLAZA.y, r: PLAZA.r, class: "plaza", fill: "url(#plazaGrad)" }, layer);
    const pl = el("text", { x: PLAZA.x, y: PLAZA.y - PLAZA.r - 8, class: "zone-label" }, layer); pl.textContent = PLAZA.name.toUpperCase();
    for (const c of CONCOURSES.filter(c => c.axis === "v")) {
      const t = el("text", { x: c.at, y: c.from - 10, class: "zone-label" }, layer); t.textContent = c.name.toUpperCase();
    }

    // Shops
    const q = (s.query || "").trim().toLowerCase();
    for (const shop of mall.shops.filter(x => x.floor === f)) {
      const cat = shop.category ? MALL.categories[shop.category] : null;
      const match = shop.vacant ? false :
        (!s.category || shop.category === s.category) && (!q || shop.name.toLowerCase().includes(q) || (cat && cat.label.toLowerCase().includes(q)));
      const g = el("g", { class: `shop${shop.vacant ? " vacant" : ""}${match ? "" : " dim"}${s.selected === shop.id ? " selected" : ""}${s.tripIds?.includes(shop.id) ? " in-trip" : ""}`, "data-id": shop.id, tabindex: shop.vacant ? -1 : 0, role: shop.vacant ? "presentation" : "button", "aria-label": shop.vacant ? "" : `${shop.name}, ${cat.label}, unit ${shop.unit}` }, layer);
      g.style.setProperty("--c", cat ? cat.color : "#9a9ea8");
      const { x, y, w, h } = shop.rect;
      el("rect", { x, y, width: w, height: h, rx: 8, class: "shop-box" }, g);
      // label
      const fs = shop.anchor ? 13 : Math.max(8.5, Math.min(11.5, w / 7.5));
      const label = el("text", { x: x + w / 2, y: y + h / 2, class: "shop-label", "font-size": fs }, g);
      const words = shop.name.split(" ");
      const maxChars = Math.max(5, Math.floor(shop.anchor ? 9 : w / (fs * 0.58)));
      const lines = []; let line = "";
      for (const wd of words) { if ((line + " " + wd).trim().length > maxChars && line) { lines.push(line); line = wd; } else line = (line + " " + wd).trim(); }
      lines.push(line);
      const shown = lines.slice(0, 3);
      shown.forEach((ln, i) => { const ts = el("tspan", { x: x + w / 2, dy: i === 0 ? `${-(shown.length - 1) * 0.6 + 0.35}em` : "1.2em" }, label); ts.textContent = ln; });
      if (!shop.vacant) {
        const u = el("text", { x: x + 7, y: y + 13, class: "unit-label" }, g); u.textContent = shop.unit;
        el("circle", { cx: shop.door[0], cy: shop.door[1], r: 2.6, class: "door" }, g);
      }
      if (!shop.vacant) {
        g.addEventListener("click", (e) => { if (!dragMoved) on.select(shop.id); e.stopPropagation(); });
        g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); on.select(shop.id); } });
        g.addEventListener("pointerenter", () => on.hover?.(shop.id));
        g.addEventListener("pointerleave", () => on.hover?.(null));
      }
    }

    // Vertical links
    for (const L of LINKS) {
      const dx = L.kind === "lift" ? 0 : 0;
      const g = el("g", { class: `link ${L.kind}`, transform: `translate(${L.x + dx} ${L.y})` }, layer);
      el("circle", { r: 13, class: "link-bg" }, g);
      el("path", { d: ICONS[L.kind], class: "link-icon" }, g);
      el("title", {}, g).textContent = L.name;
    }

    // Entrances
    for (const e of mall.entrances.filter(e => e.floor === f)) {
      const g = el("g", { class: "entrance", transform: `translate(${e.x} ${e.y})` }, layer);
      el("path", { d: "M-16 0 A16 16 0 0 1 16 0", class: "entrance-arc" }, g);
      const t = el("text", { y: e.y > 300 ? 30 : -22, class: "entrance-label" }, g); t.textContent = e.name;
    }

    // Route for this floor (smoothed track, drawn per floor)
    routePaths = [];
    if (s.route) {
      const lines = s.route.track.floorLines;
      for (const line of lines.filter(l => l.f === f)) {
        const d = "M" + line.pts.map(p => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(" L");
        const glow = el("path", { d, class: "route-glow" }, layer);
        const base = el("path", { d, class: "route-line" }, layer);
        el("path", { d, class: "route-flow" }, layer);
        const done = el("path", { d, class: "route-done" }, layer);
        const len = base.getTotalLength();
        done.style.strokeDasharray = `0 ${len + 1}`;
        if (s.revealRoute) {
          for (const pth of [base, glow]) {
            pth.style.strokeDasharray = `${len} ${len}`; pth.style.strokeDashoffset = len;
            pth.getBoundingClientRect();
            pth.style.transition = "stroke-dashoffset 1.1s cubic-bezier(.45,.05,.2,1)"; pth.style.strokeDashoffset = 0;
          }
        }
        routePaths.push({ line, done, len });
      }
      // Floor-change hints
      lines.forEach((line, i) => {
        const next = lines[i + 1];
        if (line.f === f && next && next.f !== f) {
          const [x, y] = line.pts[line.pts.length - 1];
          const up = next.f > f;
          const g = el("g", { class: "floor-hint", transform: `translate(${x} ${y - 30})` }, layer);
          el("rect", { x: -62, y: -14, width: 124, height: 24, rx: 12 }, g);
          const t = el("text", { y: 3 }, g); t.textContent = `${up ? "▲" : "▼"} ${MALL.floors.find(fl => fl.id === next.f).short} — continue`;
          g.addEventListener("click", (e) => { e.stopPropagation(); on.floor(next.f); });
        }
      });
      // Destination pins
      for (const id of s.route.ids || []) {
        const shop = mall.shops.find(x => x.id === id);
        if (!shop || shop.floor !== f) continue;
        const g = el("g", { class: "dest-pin", transform: `translate(${shop.door[0]} ${shop.door[1]})` }, layer);
        el("circle", { r: 14, class: "dest-ring" }, g);
        el("circle", { r: 5, class: "dest-dot" }, g);
      }
    }

    // Start marker
    if (s.startPoint && s.startPoint.f === f) {
      const g = el("g", { class: "you-are-here", transform: `translate(${s.startPoint.x} ${s.startPoint.y})` }, layer);
      el("circle", { r: 16, class: "pulse" }, g);
      el("circle", { r: 7, class: "dot" }, g);
    }
    // Trip numbers
    (s.tripIds || []).forEach((id, i) => {
      const shop = mall.shops.find(x => x.id === id);
      if (!shop || shop.floor !== f) return;
      const { x, y, w } = shop.rect;
      const g = el("g", { class: "trip-badge", transform: `translate(${x + w - 9} ${y + 9})` }, layer);
      el("circle", { r: 9 }, g);
      el("text", { y: 3.5 }, g).textContent = i + 1;
    });

    walker = el("g", { class: "walker", style: "display:none" }, layer);
    el("circle", { r: 18, class: "walker-halo" }, walker);
    walkerArrow = el("path", { d: "M0 -13 L7 -3 L-7 -3 Z", class: "walker-arrow" }, walker);
    el("circle", { r: 8, class: "walker-dot" }, walker);
  }

  let walker = null, walkerArrow = null, routePaths = [], heading = null;
  function setWalker(p, s = 0) {
    for (const r of routePaths) {
      const k = Math.max(0, Math.min(r.len, ((s - r.line.s0) / Math.max(1e-6, r.line.s1 - r.line.s0)) * r.len));
      r.done.style.strokeDasharray = `${k} ${r.len + 1}`;
    }
    if (!walker) return;
    if (!p || p.f !== state.floor) { walker.style.display = "none"; return; }
    walker.style.display = "";
    walker.setAttribute("transform", `translate(${p.x.toFixed(2)} ${p.y.toFixed(2)})`);
    if (p.hx || p.hy) {
      const target = Math.atan2(p.hx, -p.hy) * 180 / Math.PI;
      if (heading == null) heading = target;
      let d = ((target - heading + 540) % 360) - 180; heading += d * 0.2;
      walkerArrow.setAttribute("transform", `rotate(${heading.toFixed(1)})`);
    }
    walker.classList.toggle("riding", !!p.riding);
  }
  // Keep the camera on the walker, smoothly (called every animation frame).
  function follow(p, zoomW = 430) {
    if (!p) return;
    tween++;
    const h = zoomW * 0.62;
    const tx = p.x - zoomW / 2, ty = p.y - h / 2;
    const k = 0.08;
    view = { x: view.x + (tx - view.x) * k, y: view.y + (ty - view.y) * k, w: view.w + (zoomW - view.w) * k, h: view.h + (h - view.h) * k };
    setVB();
  }

  // ---- Pan & zoom ----
  const pointers = new Map();
  let dragMoved = false, last = null, pinchDist = null;
  const toWorld = (cx, cy) => {
    const r = svg.getBoundingClientRect();
    const s = Math.max(view.w / r.width, view.h / r.height);
    const ox = (r.width * s - view.w) / 2, oy = (r.height * s - view.h) / 2;
    return [view.x - ox + (cx - r.left) * s, view.y - oy + (cy - r.top) * s, s];
  };
  const zoomAt = (cx, cy, k) => {
    tween++;
    const nw = Math.min(PLAN.w * 2, Math.max(180, view.w * k));
    k = nw / view.w;
    const [wx, wy] = toWorld(cx, cy);
    view = { x: wx - (wx - view.x) * k, y: wy - (wy - view.y) * k, w: view.w * k, h: view.h * k };
    setVB();
  };
  svg.addEventListener("wheel", (e) => { e.preventDefault(); zoomAt(e.clientX, e.clientY, Math.exp(e.deltaY * 0.0015)); }, { passive: false });
  svg.addEventListener("pointerdown", (e) => {
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    dragMoved = false; last = [e.clientX, e.clientY];
  });
  svg.addEventListener("pointermove", (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (pinchDist) zoomAt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, pinchDist / d);
      pinchDist = d; dragMoved = true; return;
    }
    const [, , s] = toWorld(e.clientX, e.clientY);
    const dx = e.clientX - last[0], dy = e.clientY - last[1];
    if (Math.abs(dx) + Math.abs(dy) > 3) dragMoved = true;
    if (dragMoved) { svg.setPointerCapture?.(e.pointerId); svg.classList.add("dragging"); }
    tween++; view.x -= dx * s; view.y -= dy * s; setVB();
    last = [e.clientX, e.clientY];
  });
  const up = (e) => { pointers.delete(e.pointerId); pinchDist = null; svg.classList.remove("dragging"); setTimeout(() => (dragMoved = false), 0); };
  svg.addEventListener("pointerup", up); svg.addEventListener("pointercancel", up);
  svg.addEventListener("click", () => { if (!dragMoved) on.background?.(); });

  let tween = 0;
  function animateTo(target) {
    const from = { ...view }, t0 = performance.now(), id = ++tween;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const step = (t) => {
      if (id !== tween) return;
      const k = reduce ? 1 : Math.min(1, (t - t0) / 600), e = 1 - Math.pow(1 - k, 3);
      view = { x: from.x + (target.x - from.x) * e, y: from.y + (target.y - from.y) * e, w: from.w + (target.w - from.w) * e, h: from.h + (target.h - from.h) * e };
      setVB(); if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  function fit() { animateTo({ x: -pad, y: -pad, w: PLAN.w + pad * 2, h: PLAN.h + pad * 2 }); }
  function focus(rect) {
    const w = Math.max(360, rect.w * 4), h = w * 0.6;
    animateTo({ x: rect.x + rect.w / 2 - w / 2, y: rect.y + rect.h / 2 - h / 2, w, h });
  }
  const zoom = (k) => { const r = svg.getBoundingClientRect(); zoomAt(r.left + r.width / 2, r.top + r.height / 2, k); };

  return { render, setWalker, follow, fit, focus, zoom };
}
