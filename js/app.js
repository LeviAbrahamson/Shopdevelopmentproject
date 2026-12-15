import { MALL } from "../data/mall.js";
import { buildMall, LINKS } from "./layout.js";
import { pathBetween, dijkstra, describe, planTrip } from "./route.js";
import { createMap2D } from "./map2d.js";

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const mall = buildMall(MALL);
const shops = mall.shops.filter(s => !s.vacant);
const shopById = new Map(mall.shops.map(s => [s.id, s]));
const floorName = (f) => MALL.floors.find(x => x.id === f).name;
const floorShort = (f) => MALL.floors.find(x => x.id === f).short;
const cat = (s) => MALL.categories[s.category];
const secs = (cost) => cost / mall.unitsPerSecond;
const fmtMin = (cost) => { const m = Math.max(1, Math.round(secs(cost) / 60)); return `${m} min`; };

const state = {
  floor: 0, view: "2d", selected: null, category: null, query: "",
  start: `ent:${mall.entrances[0].id}`, stepFree: false,
  route: null, trip: [], pane: "explore",
};

// ---------- Start point ----------
function startInfo() {
  const [kind, id] = state.start.split(":");
  if (kind === "ent") { const e = mall.entrances.find(x => x.id === id); return { node: e.node, name: e.name, point: { x: e.x, y: e.y, f: e.floor } }; }
  const s = shopById.get(id); return { node: s.node, name: s.name, point: { x: s.door[0], y: s.door[1], f: s.floor } };
}
let distCache = null;
function distFromStart() {
  const key = state.start + state.stepFree;
  if (!distCache || distCache.key !== key) distCache = { key, dist: dijkstra(mall, startInfo().node, { stepFree: state.stepFree }).dist };
  return distCache.dist;
}

// ---------- Views ----------
const map = createMap2D($("#map2d"), mall, MALL, {
  select: (id) => select(id),
  floor: (f) => setFloor(f),
  background: () => { if (state.selected && !state.route) closeDetail(); },
  hover: (id) => showTip(id),
});
let view3d = null;
async function ensure3D() {
  if (view3d) return view3d;
  const { createView3D } = await import("./view3d.js");
  view3d = createView3D($("#map3d"), mall, MALL, { select: (id) => select(id), background: () => {} });
  view3d.setFocus(state.floor, { keepCamera: true });
  if (state.route) view3d.setRoute(state.route.track);
  view3d.setSelected(state.selected, state.trip);
  return view3d;
}

function draw() {
  map.render({
    floor: state.floor, selected: state.selected, category: state.category, query: state.query,
    route: state.route, startPoint: startInfo().point, tripIds: state.trip,
  });
  renderFloors();
}

function setFloor(f) {
  if (f === state.floor) return;
  state.floor = f;
  draw();
  view3d?.setFocus(f);
}

// ---------- Floors nav ----------
function renderFloors() {
  const routeFloors = new Set(state.route?.segments.map(s => s.f) || []);
  $("#floors").innerHTML = MALL.floors.map(f => `
    <button class="${f.id === state.floor ? "on" : ""}" data-f="${f.id}" aria-pressed="${f.id === state.floor}" title="${esc(f.name)}">
      <b>${esc(f.short)}</b><span>${esc(f.name.split(" ")[0])}</span>${routeFloors.has(f.id) ? '<i class="has-route" aria-label="route on this floor"></i>' : ""}
    </button>`).join("");
}
$("#floors").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) setFloor(+b.dataset.f); });

// ---------- Start select ----------
function renderStartSelect() {
  const sel = $("#start-select");
  let html = `<optgroup label="Entrances">${mall.entrances.map(e => `<option value="ent:${e.id}">${esc(e.name)} · ${esc(floorShort(e.floor))}</option>`).join("")}</optgroup>`;
  for (const f of MALL.floors) {
    html += `<optgroup label="${esc(f.name)}">${shops.filter(s => s.floor === f.id).sort((a, b) => a.name.localeCompare(b.name)).map(s => `<option value="shop:${s.id}">${esc(s.name)}</option>`).join("")}</optgroup>`;
  }
  sel.innerHTML = html;
  sel.value = state.start;
}
$("#start-select").addEventListener("change", (e) => setStart(e.target.value));
function setStart(v) {
  state.start = v; $("#start-select").value = v;
  const p = startInfo().point;
  if (p.f !== state.floor) setFloor(p.f);
  refreshAfterChange();
}

// ---------- Explore ----------
function renderChips() {
  $("#chips").innerHTML = Object.entries(MALL.categories).map(([k, c]) =>
    `<button class="chip ${state.category === k ? "on" : ""}" data-c="${k}" style="--c:${c.color}" aria-pressed="${state.category === k}"><i></i>${esc(c.label)}</button>`).join("");
}
$("#chips").addEventListener("click", (e) => {
  const b = e.target.closest(".chip"); if (!b) return;
  state.category = state.category === b.dataset.c ? null : b.dataset.c;
  renderChips(); renderResults(); draw();
});

function matches(s) {
  const q = state.query.trim().toLowerCase();
  return (!state.category || s.category === state.category) &&
    (!q || s.name.toLowerCase().includes(q) || cat(s).label.toLowerCase().includes(q) || s.unit.toLowerCase() === q);
}
function renderResults() {
  const dist = distFromStart();
  const list = shops.filter(matches);
  if (!list.length) { $("#results").innerHTML = `<div class="empty">No shops match “${esc(state.query)}”.</div>`; return; }
  let html = "";
  // Current floor first, then the others
  const order = [state.floor, ...MALL.floors.map(f => f.id).filter(f => f !== state.floor)];
  for (const f of order) {
    const items = list.filter(s => s.floor === f).sort((a, b) => (dist.get(a.node) ?? 1e9) - (dist.get(b.node) ?? 1e9));
    if (!items.length) continue;
    html += `<h3>${esc(floorName(f))}<small>${items.length} shop${items.length > 1 ? "s" : ""}</small></h3>`;
    html += items.map(s => `
      <button class="result" data-id="${s.id}" style="--c:${cat(s).color}">
        <span class="sw">${esc(s.name.slice(0, 2))}</span>
        <span class="t"><b>${esc(s.name)}</b><small>${esc(cat(s).label)} · ${esc(s.unit)}</small></span>
        <span class="eta">${dist.has(s.node) ? fmtMin(dist.get(s.node)) : "–"}</span>
      </button>`).join("");
  }
  $("#results").innerHTML = html;
}
$("#results").addEventListener("click", (e) => { const b = e.target.closest(".result"); if (b) select(b.dataset.id); });

let qTimer;
$("#search").addEventListener("input", (e) => {
  state.query = e.target.value;
  clearTimeout(qTimer); qTimer = setTimeout(() => { renderResults(); draw(); }, 90);
});
$("#search").addEventListener("keydown", (e) => {
  if (e.key === "Enter") { const first = shops.filter(matches)[0]; if (first) select(first.id); }
});

// ---------- Panes ----------
function showPane(name) {
  for (const p of ["explore", "trip", "detail", "route"]) $(`#pane-${p}`).hidden = p !== name;
  const pane = $(`#pane-${name}`); pane.classList.remove("slide-in"); void pane.offsetWidth; pane.classList.add("slide-in");
  $(".tabs").hidden = name === "detail" || name === "route";
  document.querySelectorAll(".tab").forEach(t => t.classList.toggle("on", t.dataset.tab === name));
  if (name === "explore" || name === "trip") state.pane = name;
}
document.querySelectorAll(".tab").forEach(t => t.addEventListener("click", () => showPane(t.dataset.tab)));

// ---------- Shop detail ----------
function select(id) {
  const s = shopById.get(id); if (!s || s.vacant) return;
  state.selected = id;
  if (s.floor !== state.floor) { state.floor = s.floor; view3d?.setFocus(s.floor, { keepCamera: true }); }
  draw();
  map.focus(s.rect);
  view3d?.setSelected(id, state.trip);
  if (!state.route) renderDetail();
  expandSheet(false);
}
function renderDetail() {
  const s = shopById.get(state.selected);
  const d = distFromStart().get(s.node);
  const inTrip = state.trip.includes(s.id);
  const isStart = state.start === `shop:${s.id}`;
  $("#pane-detail").innerHTML = `
    <button class="back" id="detail-back">← Back to ${state.pane === "trip" ? "shopping trip" : "all shops"}</button>
    <div class="hero-card" style="--c:${cat(s).color}">
      <span class="cat">● ${esc(cat(s).label)}</span>
      <h2>${esc(s.name)}</h2>
      <p>${esc(s.blurb)}</p>
    </div>
    <div class="facts">
      <div><small>Floor</small><b>${esc(floorName(s.floor).split(" ")[0])}</b></div>
      <div><small>Unit</small><b>${esc(s.unit)}</b></div>
      <div><small>Walk</small><b>${d != null ? fmtMin(d) : "–"}</b></div>
    </div>
    <div class="facts" style="grid-template-columns:1fr"><div><small>Opening hours</small><b>${esc(s.hours)}</b></div></div>
    <div class="actions">
      <button class="primary" id="d-go" ${isStart ? "disabled" : ""}>Directions from ${esc(startInfo().name)}</button>
      <button class="ghost" id="d-trip">${inTrip ? "✓ In trip" : "+ Add to trip"}</button>
      <button class="ghost" id="d-start" ${isStart ? "disabled" : ""}>${isStart ? "You're here" : "I'm here"}</button>
    </div>`;
  showPane("detail");
  $("#detail-back").onclick = closeDetail;
  $("#d-go").onclick = () => routeTo([s.id]);
  $("#d-trip").onclick = () => { toggleTrip(s.id); renderDetail(); };
  $("#d-start").onclick = () => { setStart(`shop:${s.id}`); renderDetail(); toast(`Starting point set to ${s.name}`); };
}
function closeDetail() {
  state.selected = null; draw(); view3d?.setSelected(null, state.trip);
  showPane(state.pane); map.fit();
}

// ---------- Trip ----------
function toggleTrip(id) {
  const i = state.trip.indexOf(id);
  if (i >= 0) state.trip.splice(i, 1); else { state.trip.push(id); toast(`Added ${shopById.get(id).name} to your trip`); }
  renderTrip(); draw(); view3d?.setSelected(state.selected, state.trip);
}
function renderTrip() {
  const n = state.trip.length;
  $("#trip-count").hidden = !n; $("#trip-count").textContent = n;
  $("#trip-list").innerHTML = n ? state.trip.map(id => { const s = shopById.get(id); return `
    <li style="--c:${cat(s).color}"><span>${esc(s.name)} <small>· ${esc(floorShort(s.floor))} ${esc(s.unit)}</small></span><button data-id="${id}" aria-label="Remove ${esc(s.name)}">×</button></li>`; }).join("")
    : `<li class="trip-empty" style="counter-increment:none">Open a shop and tap “Add to trip”.</li>`;
  $("#trip-go").disabled = !n;
  $("#trip-summary").textContent = n > 1 ? `${n} stops across ${new Set(state.trip.map(id => shopById.get(id).floor)).size} floor(s).` : "";
}
$("#trip-list").addEventListener("click", (e) => { const b = e.target.closest("button[data-id]"); if (b) toggleTrip(b.dataset.id); });
$("#trip-go").addEventListener("click", () => {
  const start = startInfo().node;
  const plan = planTrip(mall, start, state.trip.map(id => shopById.get(id).node), { stepFree: state.stepFree, returnToStart: $("#trip-return").checked });
  const ordered = plan.order.map(i => state.trip[i]);
  routeTo(ordered, { plan, returnToStart: $("#trip-return").checked });
});

// ---------- Routing ----------
function escalatorRamp(link, fromF, toF) {
  const L = LINKS.find(l => l.id === link);
  const lo = Math.min(fromF, toF);
  const lowX = lo % 2 ? L.x + 14 : L.x - 14, highX = lo % 2 ? L.x - 14 : L.x + 14;
  return toF > fromF ? [[lowX, L.y, fromF], [highX, L.y, toF]] : [[highX, L.y, fromF], [lowX, L.y, toF]];
}
function buildTrack(hops) {
  const N = (id) => mall.nodes.get(id);
  const pts = [];
  const push = (x, y, f, vertical) => pts.push({ x, y, f, vertical });
  hops.forEach((h, i) => {
    const a = N(h.from), b = N(h.to);
    if (i === 0) push(a.x, a.y, a.f);
    if (h.edge.kind === "escalator") {
      const [[x1, y1, f1], [x2, y2, f2]] = escalatorRamp(h.edge.meta.link, a.f, b.f);
      push(x1, y1, f1); push(x2, y2, f2, h.edge.w); push(b.x, b.y, b.f);
    } else push(b.x, b.y, b.f, h.edge.kind === "lift" ? h.edge.w : 0);
  });
  let s = 0;
  pts.forEach((p, i) => {
    if (i) { const q = pts[i - 1]; s += p.vertical || Math.hypot(p.x - q.x, p.y - q.y); }
    p.s = s;
  });
  return pts;
}
function trackAt(track, s) {
  if (!track.length) return null;
  let i = 1; while (i < track.length - 1 && track[i].s < s) i++;
  const a = track[i - 1] || track[0], b = track[i] || a;
  const t = b.s > a.s ? Math.min(1, Math.max(0, (s - a.s) / (b.s - a.s))) : 1;
  let hx = b.x - a.x, hy = b.y - a.y;
  if (!hx && !hy) { for (let j = i + 1; j < track.length; j++) { hx = track[j].x - b.x; hy = track[j].y - b.y; if (hx || hy) break; } }
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, fy: a.f + (b.f - a.f) * t, f: t < 0.5 ? a.f : b.f, hx, hy };
}

function routeTo(ids, opts = {}) {
  stopWalk();
  const st = startInfo();
  const stops = ids.map(id => shopById.get(id));
  const legs = [];
  let from = st.node, fromName = st.name;
  const targets = stops.map(s => ({ node: s.node, name: s.name, id: s.id }));
  if (opts.returnToStart) targets.push({ node: st.node, name: st.name, back: true });
  for (const t of targets) {
    const p = pathBetween(mall, from, t.node, { stepFree: state.stepFree });
    if (!p) { toast("No route found with these settings."); return; }
    const d = describe(mall, p.hops, {
      startName: fromName, endName: t.name, startNode: from, metresPerUnit: MALL.metresPerUnit,
      linkName: (id) => LINKS.find(l => l.id === id).name, floorName,
    });
    legs.push({ ...p, ...d, target: t });
    from = t.node; fromName = t.name;
  }
  const hops = legs.flatMap(l => l.hops);
  const cost = legs.reduce((a, l) => a + l.cost, 0);
  const metres = legs.reduce((a, l) => a + l.metres, 0);
  const segments = [];
  for (const l of legs) for (const sg of l.segments) {
    const last = segments[segments.length - 1];
    if (last && last.f === sg.f) last.pts.push(...sg.pts); else segments.push({ f: sg.f, pts: sg.pts.slice() });
  }
  const track = buildTrack(hops);
  state.route = { legs, hops, cost, metres, segments, track, ids, plan: opts.plan };
  state.selected = ids.length === 1 ? ids[0] : null;
  const f0 = startInfo().point.f;
  if (state.floor !== f0) state.floor = f0;
  draw(); map.fit();
  view3d?.setFocus(f0);
  view3d?.setRoute(track);
  view3d?.setSelected(state.selected, state.trip);
  renderRoute();
  $("#walkbar").hidden = false; document.body.classList.add("walking");
  $("#walk-title").textContent = ids.length > 1 ? `Walkthrough · ${ids.length} stops` : `Walkthrough to ${stops[0].name}`;
  setWalkProgress(0);
}

function renderRoute() {
  const r = state.route;
  const floorsUsed = [...new Set(r.segments.map(s => s.f))];
  let saving = "";
  if (r.plan && r.ids.length > 1) {
    const saved = secs(r.plan.naiveCost - r.plan.cost);
    saving = saved >= 30
      ? `<div class="saving">Reordered your stops: about ${Math.round(saved / 60) || 1} min faster than going in the order you added them.</div>`
      : `<div class="saving">Your stops are already in the fastest order.</div>`;
  }
  let stepsHtml = "";
  let k = 0;
  r.legs.forEach((leg, li) => {
    if (r.legs.length > 1) stepsHtml += `<li class="stop-head">${leg.target.back ? "Back to start" : `Stop ${li + 1}`}: ${esc(leg.target.name)} <span class="fl">${fmtMin(leg.cost)}</span></li>`;
    for (const s of leg.steps) {
      if (li > 0 && s.icon === "start") continue;
      const icon = { start: "●", walk: "↑", escalator: "⇅", lift: "⇵", arrive: "★" }[s.icon];
      const cls = s.icon === "escalator" || s.icon === "lift" ? "vertical" : s.icon === "arrive" ? "arrive" : "";
      stepsHtml += `<li data-f="${s.f ?? ""}" data-k="${k++}"><span class="ic ${cls}">${icon}</span><span>${esc(s.text)}</span>${s.f != null ? `<span class="fl">${esc(floorShort(s.f))}</span>` : ""}</li>`;
    }
  });
  const title = r.ids.length > 1 ? `${r.ids.length} stops` : esc(shopById.get(r.ids[0]).name);
  $("#pane-route").innerHTML = `
    <button class="back" id="route-back">← Close route</button>
    <div class="route-head"><span class="big">${fmtMin(r.cost)}</span><span class="sub">${r.metres} m · ${floorsUsed.length} floor${floorsUsed.length > 1 ? "s" : ""}${state.stepFree ? " · step-free" : ""}</span></div>
    <p class="route-to">From <b>${esc(startInfo().name)}</b> to <b>${title}</b></p>
    ${saving}
    <ol class="steps">${stepsHtml}</ol>
    <div class="route-actions">
      <button class="primary" id="route-walk">▶ Walkthrough</button>
      <button class="ghost" id="route-3d">${state.view === "3d" ? "Show 2D map" : "See it in 3D"}</button>
    </div>`;
  showPane("route");
  $("#route-back").onclick = clearRoute;
  $("#route-walk").onclick = () => playWalk();
  $("#route-3d").onclick = () => setView(state.view === "3d" ? "2d" : "3d");
  $("#pane-route .steps").addEventListener("click", (e) => {
    const li = e.target.closest("li[data-f]"); if (!li || li.dataset.f === "") return;
    setFloor(+li.dataset.f);
    document.querySelectorAll(".steps li").forEach(x => x.classList.toggle("active", x === li));
  });
}
function clearRoute() {
  stopWalk();
  state.route = null; $("#walkbar").hidden = true; document.body.classList.remove("walking");
  view3d?.setRoute(null); view3d?.setWalker(null);
  draw();
  if (state.selected) renderDetail(); else showPane(state.pane);
}

// ---------- Walkthrough ----------
const walk = { playing: false, s: 0, speed: 1, last: 0 };
const SIM = 10; // mall seconds per real second at 1×
function setWalkProgress(s) {
  const r = state.route; if (!r) return;
  const total = r.track[r.track.length - 1].s;
  walk.s = Math.max(0, Math.min(total, s));
  $("#walk-fill").style.width = `${(walk.s / total) * 100}%`;
  const p = trackAt(r.track, walk.s);
  if (p && p.f !== state.floor) { state.floor = p.f; draw(); view3d?.setFocus(p.f, { keepCamera: true }); }
  map.setWalker(walk.s > 0 ? p : null);
  view3d?.setWalker(walk.s > 0 ? { ...p, follow: walk.playing && state.view === "3d" } : null);
}
function tick(t) {
  if (!walk.playing) return;
  const dt = Math.min(0.1, (t - walk.last) / 1000); walk.last = t;
  const total = state.route.track[state.route.track.length - 1].s;
  setWalkProgress(walk.s + dt * mall.unitsPerSecond * SIM * walk.speed);
  if (walk.s >= total) { walk.playing = false; updatePlay(); view3d?.setWalker({ ...trackAt(state.route.track, total), follow: false }); toast("You've arrived"); return; }
  requestAnimationFrame(tick);
}
function playWalk() {
  if (!state.route) return;
  const total = state.route.track[state.route.track.length - 1].s;
  if (walk.s >= total) walk.s = 0;
  walk.playing = true; walk.last = performance.now(); updatePlay();
  requestAnimationFrame(tick);
}
function stopWalk() { walk.playing = false; walk.s = 0; updatePlay(); map.setWalker(null); }
function pauseWalk() { walk.playing = false; updatePlay(); if (state.route) setWalkProgress(walk.s); }
function updatePlay() {
  const b = $("#walk-play"); b.textContent = walk.playing ? "❚❚" : "▶";
  b.setAttribute("aria-label", walk.playing ? "Pause walkthrough" : "Play walkthrough");
}
$("#walk-play").addEventListener("click", () => (walk.playing ? pauseWalk() : playWalk()));
$(".speed").addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  walk.speed = +b.dataset.speed;
  document.querySelectorAll(".speed button").forEach(x => x.classList.toggle("on", x === b));
});
$(".walk-progress").addEventListener("click", (e) => {
  const r = e.currentTarget.getBoundingClientRect();
  const total = state.route.track[state.route.track.length - 1].s;
  setWalkProgress(((e.clientX - r.left) / r.width) * total);
});

// ---------- View toggle ----------
async function setView(v) {
  if (v === state.view) return;
  state.view = v;
  $("#view-2d").setAttribute("aria-selected", v === "2d");
  $("#view-3d").setAttribute("aria-selected", v === "3d");
  $(".view-toggle").classList.toggle("is-3d", v === "3d");
  $("#map2d").style.display = v === "2d" ? "" : "none";
  $("#map3d").hidden = v !== "3d";
  $("#zoom-in").hidden = $("#zoom-out").hidden = v === "3d";
  const host = v === "2d" ? $("#map2d") : $("#map3d");
  host.classList.remove("view-enter"); void host.getBoundingClientRect(); host.classList.add("view-enter");
  if (v === "3d") {
    const v3 = await ensure3D();
    v3.start(); v3.setFocus(state.floor);
    if (walk.s > 0 && state.route) setWalkProgress(walk.s);
  } else view3d?.stop();
  if (state.route) $("#route-3d") && ($("#route-3d").textContent = v === "3d" ? "Show 2D map" : "See it in 3D");
}
$("#view-2d").addEventListener("click", () => setView("2d"));
$("#view-3d").addEventListener("click", () => setView("3d"));
$("#zoom-in").addEventListener("click", () => map.zoom(0.75));
$("#zoom-out").addEventListener("click", () => map.zoom(1.33));
$("#zoom-fit").addEventListener("click", () => (state.view === "3d" ? view3d?.overview() : map.fit()));

$("#stepfree").addEventListener("change", (e) => {
  state.stepFree = e.target.checked;
  toast(state.stepFree ? "Step-free: routes use lifts only" : "Routes may use escalators");
  refreshAfterChange();
});

function refreshAfterChange() {
  distCache = null;
  renderResults();
  if (state.route) {
    const ids = state.route.ids;
    const plan = state.route.plan;
    if (plan) $("#trip-go").click(); else routeTo(ids);
  } else { draw(); if (state.selected) renderDetail(); }
}

// ---------- Tooltip ----------
const tip = $("#tooltip");
let mouse = [0, 0];
addEventListener("pointermove", (e) => {
  mouse = [e.clientX, e.clientY];
  if (!tip.hidden) { tip.style.left = `${mouse[0] + 14}px`; tip.style.top = `${mouse[1] + 14}px`; }
});
function showTip(id) {
  if (!id || matchMedia("(hover: none)").matches) { tip.hidden = true; return; }
  const s = shopById.get(id); const d = distFromStart().get(s.node);
  tip.innerHTML = `<b>${esc(s.name)}</b><small>${esc(cat(s).label)} · ${esc(s.unit)}${d != null ? ` · ${fmtMin(d)} walk` : ""}</small>`;
  tip.style.left = `${mouse[0] + 14}px`; tip.style.top = `${mouse[1] + 14}px`;
  tip.hidden = false;
}

// ---------- Misc ----------
function toast(msg) {
  document.querySelectorAll(".toast").forEach(t => t.remove());
  const t = document.createElement("div"); t.className = "toast"; t.setAttribute("role", "status"); t.textContent = msg;
  document.body.appendChild(t); setTimeout(() => t.remove(), 2500);
}
function expandSheet(on) { $("#panel").classList.toggle("expanded", on); }
$("#sheet-handle").addEventListener("click", () => $("#panel").classList.toggle("expanded"));

addEventListener("keydown", (e) => {
  if (e.key === "/" && document.activeElement !== $("#search")) { e.preventDefault(); showPane("explore"); $("#search").focus(); }
  if (e.key === "Escape") {
    if (walk.playing) pauseWalk();
    else if (state.route) clearRoute();
    else if (state.selected) closeDetail();
  }
});

// ---------- Init ----------
renderStartSelect();
renderChips();
renderResults();
renderTrip();
draw();
