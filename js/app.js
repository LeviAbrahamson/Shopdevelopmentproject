import { MALL, SOURCES, MALL_SITE, shopPage } from "../data/mall.js";
import { buildMall, LINKS } from "./layout.js";
import { pathBetween, dijkstra, describe, planTrip } from "./route.js";
import { buildTrack, trackAt } from "./track.js";
import { createMap2D } from "./map2d.js";
import * as W from "./wallet.js";

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

const mall = buildMall(MALL);
const shops = mall.shops.filter(s => !s.vacant);
const shopById = new Map(mall.shops.map(s => [s.id, s]));
const entById = new Map(mall.entrances.map(e => [e.id, e]));
const floorName = (f) => MALL.floors.find(x => x.id === f).name;
const floorShort = (f) => MALL.floors.find(x => x.id === f).short;
const cat = (s) => MALL.categories[s.category] || { label: "Other", color: "#9aa7b8" };
const secs = (cost) => cost / mall.unitsPerSecond;
const fmtMin = (cost) => `${Math.max(1, Math.round(secs(cost) / 60))} min`;
const rand = (n) => crypto.getRandomValues(new Uint32Array(1))[0] % n;
const money = new Intl.NumberFormat("en-ZA", { style: "currency", currency: "ZAR" });
const R = (v) => money.format(v);
const fmtTime = (iso) => new Date(iso).toLocaleTimeString("en-ZA", { hour: "2-digit", minute: "2-digit" });
const fmtDate = (iso) => new Date(iso).toLocaleDateString("en-ZA", { day: "numeric", month: "short", year: "numeric" });
const fmtDur = (h) => { const m = Math.max(0, Math.round(h * 60)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`; };

const state = {
  floor: (mall.entrances.find(e => /rivonia/i.test(e.name)) || mall.entrances[0]).floor, view: "2d", selected: null, category: null, query: "",
  start: `ent:${(mall.entrances.find(e => /rivonia/i.test(e.name)) || mall.entrances[0]).id}`, stepFree: false,
  route: null, trip: [], pane: "explore",
};
let wallet = W.load();

// ---------- Start point ----------
function placeInfo(key) {
  const [kind, id] = key.split(":");
  if (kind === "ent") { const e = entById.get(id); return { node: e.node, name: e.name, id: key, point: { x: e.x, y: e.y, f: e.floor } }; }
  const s = shopById.get(id); return { node: s.node, name: s.name, id: s.id, shop: s, point: { x: s.door[0], y: s.door[1], f: s.floor } };
}
const startInfo = () => placeInfo(state.start);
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
  view3d = createView3D($("#map3d"), mall, MALL, {
    select: (id) => select(id), background: () => {}, walkState: renderWalkHud,
    walkFloor: (f) => { if (f !== state.floor) { state.floor = f; draw(); } },
  });
  view3d.setFocus(state.floor, { keepCamera: true });
  if (state.route) { view3d.setRoute(state.route.track); view3d.setExterior(false); }
  view3d.setSelected(state.selected, state.trip);
  return view3d;
}

let revealNext = false;
function draw() {
  map.render({
    floor: state.floor, selected: state.selected, category: state.category, query: state.query,
    route: state.route, startPoint: startInfo().point, tripIds: state.trip, revealRoute: revealNext,
  });
  revealNext = false;
  renderFloors();
}

function setFloor(f) {
  if (f === state.floor) return;
  state.floor = f;
  draw();
  if (view3d) { if (view3d.isExterior()) { view3d.setExterior(false); syncMode3d(); } view3d.setFocus(f); }
  if (walk.s > 0) setWalkProgress(walk.s);
}

// ---------- Floors nav ----------
function renderFloors() {
  const routeFloors = new Set(state.route?.track.floorLines.map(s => s.f) || []);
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
  if (p.f !== state.floor) { state.floor = p.f; view3d?.setFocus(p.f, { keepCamera: true }); }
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
  clearTimeout(qTimer); qTimer = setTimeout(() => { renderResults(); draw(); }, 120);
});
$("#search").addEventListener("keydown", (e) => {
  if (e.key === "Enter") { const first = shops.filter(matches)[0]; if (first) select(first.id); }
});

// ---------- Panes ----------
function showPane(name) {
  for (const p of ["explore", "trip", "detail", "route"]) $(`#pane-${p}`).hidden = p !== name;
  const pane = $(`#pane-${name}`); pane.classList.remove("slide-in"); void pane.offsetWidth; pane.classList.add("slide-in");
  $("#panel .tabs").hidden = name === "detail" || name === "route";
  $$("#panel .tab").forEach(t => t.classList.toggle("on", t.dataset.tab === name));
  if (name === "explore" || name === "trip") state.pane = name;
}
$$("#panel .tab").forEach(t => t.addEventListener("click", () => showPane(t.dataset.tab)));

// ---------- Shop detail ----------
function select(id) {
  const s = shopById.get(id); if (!s || s.vacant) return;
  state.selected = id;
  if (s.floor !== state.floor) { state.floor = s.floor; view3d?.setFocus(s.floor, { keepCamera: true }); }
  draw();
  map.focus(s.rect);
  view3d?.setSelected(id, state.trip); syncMode3d();
  if (!state.route) renderDetail();
  expandSheet(false);
}
function renderDetail() {
  const s = shopById.get(state.selected);
  const d = distFromStart().get(s.node);
  const inTrip = state.trip.includes(s.id);
  const isStart = state.start === `shop:${s.id}`;
  const mySlips = wallet.slips.filter(x => x.shopId === s.id);
  $("#pane-detail").innerHTML = `
    <button class="back" id="detail-back">← Back to ${state.pane === "trip" ? "shopping trip" : "all shops"}</button>
    <div class="hero-card" style="--c:${cat(s).color}">
      <span class="cat">● ${esc(cat(s).label)}</span>
      <h2>${esc(s.name)}</h2>
      <p>${esc(s.blurb)}</p>
    </div>
    <div class="facts">
      <div><small>Floor</small><b>${esc(floorName(s.floor).split(" ")[0])}</b></div>
      <div><small>Shop no.</small><b>${esc(s.unit)}</b></div>
      <div><small>Walk</small><b>${d != null ? fmtMin(d) : "–"}</b></div>
    </div>
    <div class="facts" style="grid-template-columns:1fr"><div><small>Opening hours</small><b>${esc(s.hours)}</b></div></div>
    ${(() => { const page = shopPage(s.name); return `
    <a class="site-link" href="${page || MALL_SITE}" target="_blank" rel="noopener">
      <span><b>${page ? `${esc(s.name)} on the Sandton City website` : "Sandton City website"}</b>
      <small>${page ? "Store page with contact details and news" : "This store's page isn't linked yet. Opens the mall's home page"}</small></span>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>
    </a>`; })()}
    <p class="data-note">Shop number and level from: ${esc(SOURCES[s.source] || "public listings")}. Position on the map is approximate.</p>
    ${mySlips.length ? `<button class="slip-hint" id="d-slips">🧾 ${mySlips.length} slip${mySlips.length > 1 ? "s" : ""} from here · ${R(mySlips.reduce((a, x) => a + x.total, 0))}</button>` : ""}
    <div class="actions">
      <button class="primary" id="d-go" ${isStart ? "disabled" : ""}>Directions from ${esc(startInfo().name)}</button>
      <button class="ghost" id="d-trip">${inTrip ? "✓ In trip" : "+ Add to trip"}</button>
      <button class="ghost" id="d-start" ${isStart ? "disabled" : ""}>${isStart ? "You're here" : "I'm here"}</button>
      <button class="ghost walk-in" id="d-walk">Walk in · first person</button>
    </div>`;
  showPane("detail");
  $("#detail-back").onclick = closeDetail;
  $("#d-go").onclick = () => routeTo([s.id]);
  $("#d-trip").onclick = () => { toggleTrip(s.id); renderDetail(); };
  $("#d-walk").onclick = () => startWalk({ shopId: s.id });
  $("#d-start").onclick = () => { setStart(`shop:${s.id}`); renderDetail(); toast(`Starting point set to ${s.name}`); };
  $("#d-slips") && ($("#d-slips").onclick = () => openWallet("slips"));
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
function planAndGo() {
  const start = startInfo().node;
  const back = $("#trip-return").checked;
  const plan = planTrip(mall, start, state.trip.map(id => shopById.get(id).node), { stepFree: state.stepFree, returnToStart: back });
  routeTo(plan.order.map(i => `shop:${state.trip[i]}`), { plan, returnToStart: back });
}
$("#trip-go").addEventListener("click", planAndGo);

// ---------- Routing ----------
// targets: "shop:<id>" or "ent:<id>" (or bare shop ids)
function routeTo(targetKeys, opts = {}) {
  stopWalk();
  const st = startInfo();
  const targets = targetKeys.map(k => placeInfo(k.includes(":") ? k : `shop:${k}`));
  if (opts.returnToStart) targets.push({ ...st, back: true });
  const legs = [];
  let from = st.node, fromName = st.name;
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
  const track = buildTrack(mall, hops);
  // Where each step starts along the track
  let offset = 0;
  const steps = [];
  legs.forEach((leg, li) => {
    if (legs.length > 1) steps.push({ head: true, leg: li, s: track.hopS[offset] });
    for (const st2 of leg.steps) {
      if (li > 0 && st2.icon === "start") continue;
      steps.push({ ...st2, leg: li, s: track.hopS[Math.min(hops.length, offset + (st2.hop ?? 0))] });
    }
    offset += leg.hops.length;
  });
  state.route = {
    legs, hops, track, steps, keys: targetKeys, plan: opts.plan, returnToStart: !!opts.returnToStart,
    cost: legs.reduce((a, l) => a + l.cost, 0), metres: legs.reduce((a, l) => a + l.metres, 0),
    ids: targets.filter(t => t.shop && !t.back).map(t => t.shop.id),
    names: targets.filter(t => !t.back).map(t => t.name),
  };
  state.selected = state.route.ids.length === 1 && targets.length === 1 ? state.route.ids[0] : null;
  state.floor = st.point.f;
  revealNext = true;
  draw(); map.fit();
  if (view3d) {
    view3d.setFocus(state.floor, { keepCamera: true });
    if (view3d.isExterior()) view3d.setExterior(false); else view3d.overview();
    view3d.setRoute(track); view3d.setSelected(null, state.trip); syncMode3d();
  }
  renderRoute();
  $("#walkbar").hidden = false; document.body.classList.add("walking");
  $("#walk-title").textContent = state.route.names.length > 1 ? `Walkthrough · ${state.route.names.length} stops` : `Walkthrough to ${state.route.names[0]}`;
  setWalkProgress(0);
}

const STEP_ICON = { start: "●", walk: "↑", escalator: "⇅", lift: "⇵", arrive: "★" };
function renderRoute() {
  const r = state.route;
  const floorsUsed = new Set(r.track.floorLines.map(s => s.f));
  let saving = "";
  if (r.plan && r.ids.length > 1) {
    const saved = secs(r.plan.naiveCost - r.plan.cost);
    saving = saved >= 30
      ? `<div class="saving">Reordered your stops: about ${Math.round(saved / 60) || 1} min faster than going in the order you added them.</div>`
      : `<div class="saving">Your stops are already in the fastest order.</div>`;
  }
  const stepsHtml = r.steps.map((s, k) => {
    if (s.head) { const leg = r.legs[s.leg]; return `<li class="stop-head" data-k="${k}">${leg.target.back ? "Back to start" : `Stop ${s.leg + 1}`}: ${esc(leg.target.name)} <span class="fl">${fmtMin(leg.cost)}</span></li>`; }
    const cls = s.icon === "escalator" || s.icon === "lift" ? "vertical" : s.icon === "arrive" ? "arrive" : "";
    return `<li data-k="${k}" tabindex="0"><span class="ic ${cls}">${STEP_ICON[s.icon]}</span><span>${esc(s.text)}</span>${s.f != null ? `<span class="fl">${esc(floorShort(s.f))}</span>` : ""}</li>`;
  }).join("");
  const title = r.names.length > 1 ? `${r.names.length} stops` : esc(r.names[0]);
  $("#pane-route").innerHTML = `
    <button class="back" id="route-back">← Close route</button>
    <div class="route-head"><span class="big">${fmtMin(r.cost)}</span><span class="sub">${r.metres} m · ${floorsUsed.size} floor${floorsUsed.size > 1 ? "s" : ""}${state.stepFree ? " · step-free" : ""}</span></div>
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
  const jump = (li) => {
    const st = r.steps[+li.dataset.k]; if (!st) return;
    pauseWalk();
    setWalkProgress(st.s + 0.01);
    if (state.view === "2d") { const p = trackAt(r.track, walk.s); map.focus({ x: p.x - 20, y: p.y - 20, w: 40, h: 40 }); }
  };
  $("#pane-route .steps").addEventListener("click", (e) => { const li = e.target.closest("li[data-k]"); if (li) jump(li); });
  $("#pane-route .steps").addEventListener("keydown", (e) => { const li = e.target.closest("li[data-k]"); if (li && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); jump(li); } });
}
function clearRoute() {
  stopWalk();
  state.route = null; $("#walkbar").hidden = true; document.body.classList.remove("walking");
  view3d?.setRoute(null); view3d?.setWalker(null);
  draw(); map.fit();
  if (state.selected) renderDetail(); else showPane(state.pane);
}

// ---------- Walkthrough ----------
const walk = { playing: false, s: 0, speed: 1, last: 0, startedAt: 0, step: -1 };
const SIM = 9; // mall seconds per real second at 1×
function currentStep(s) {
  const st = state.route.steps; let k = -1;
  for (let i = 0; i < st.length; i++) if (!st[i].head && st[i].s <= s + 0.5) k = i;
  return k;
}
function setWalkProgress(s) {
  const r = state.route; if (!r) return;
  const total = r.track.total;
  walk.s = Math.max(0, Math.min(total, s));
  $("#walk-fill").style.width = `${(walk.s / total) * 100}%`;
  $(".walk-progress").setAttribute("aria-valuenow", Math.round((walk.s / total) * 100));
  const p = trackAt(r.track, walk.s);
  if (p && p.f !== state.floor) { state.floor = p.f; draw(); view3d?.setFocus(p.f, { keepCamera: true }); }
  const show = walk.s > 0 || walk.playing;
  map.setWalker(show ? p : null, walk.s);
  view3d?.setWalker(show ? { ...p, follow: walk.playing && state.view === "3d" } : null, walk.s);
  // Sync the current step
  const k = currentStep(walk.s);
  if (k !== walk.step) {
    walk.step = k;
    $$("#pane-route .steps li").forEach(li => li.classList.toggle("active", +li.dataset.k === k));
    const li = $(`#pane-route .steps li[data-k="${k}"]`);
    if (li && show) li.scrollIntoView({ block: "nearest", behavior: reduceMotion ? "auto" : "smooth" });
    $("#walk-step").textContent = show && k >= 0 ? r.steps[k].text : "";
  }
  if (p?.riding && show) $("#walk-step").textContent = p.riding === "lift" ? "Riding the lift…" : "Riding the escalator…";
  else if (show && k >= 0) $("#walk-step").textContent = r.steps[k].text;
}
function tick(t) {
  if (!walk.playing || !state.route) return;
  const dt = Math.min(0.05, (t - walk.last) / 1000); walk.last = t;
  const total = state.route.track.total;
  // Ease in at the start and slow down on arrival.
  const easeIn = reduceMotion ? 1 : Math.min(1, 0.15 + (t - walk.startedAt) / 900);
  const easeOut = reduceMotion ? 1 : Math.max(0.22, Math.min(1, (total - walk.s) / 60));
  const v = mall.unitsPerSecond * SIM * walk.speed * easeIn * easeOut;
  setWalkProgress(walk.s + dt * v);
  if (state.view === "2d") map.follow(trackAt(state.route.track, walk.s));
  if (walk.s >= total) {
    walk.playing = false; updatePlay();
    view3d?.setWalker({ ...trackAt(state.route.track, total), follow: false }, total);
    toast(`You've arrived at ${state.route.names[state.route.names.length - 1]}`);
    return;
  }
  requestAnimationFrame(tick);
}
function playWalk() {
  if (!state.route) return;
  if (walk.s >= state.route.track.total - 0.5) walk.s = 0;
  walk.playing = true; walk.last = walk.startedAt = performance.now(); updatePlay();
  setWalkProgress(walk.s);
  requestAnimationFrame(tick);
}
function stopWalk() { walk.playing = false; walk.s = 0; walk.step = -1; updatePlay(); map.setWalker(null, 0); $("#walk-step").textContent = ""; }
function pauseWalk() { if (!walk.playing) return; walk.playing = false; updatePlay(); if (state.route) setWalkProgress(walk.s); }
function updatePlay() {
  const b = $("#walk-play"); b.textContent = walk.playing ? "❚❚" : "▶";
  b.setAttribute("aria-label", walk.playing ? "Pause walkthrough" : "Play walkthrough");
  document.body.classList.toggle("is-playing", walk.playing);
}
$("#walk-play").addEventListener("click", () => (walk.playing ? pauseWalk() : playWalk()));
$(".speed").addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  walk.speed = +b.dataset.speed;
  $$(".speed button").forEach(x => x.classList.toggle("on", x === b));
});
// Scrub by dragging the progress bar
(() => {
  const bar = $(".walk-progress");
  bar.setAttribute("role", "slider"); bar.setAttribute("aria-label", "Walkthrough position"); bar.setAttribute("tabindex", "0");
  bar.setAttribute("aria-valuemin", "0"); bar.setAttribute("aria-valuemax", "100");
  let dragging = false, wasPlaying = false;
  const seek = (e) => { const r = bar.getBoundingClientRect(); setWalkProgress(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * state.route.track.total); };
  bar.addEventListener("pointerdown", (e) => { if (!state.route) return; dragging = true; wasPlaying = walk.playing; walk.playing = false; bar.setPointerCapture(e.pointerId); seek(e); });
  bar.addEventListener("pointermove", (e) => dragging && seek(e));
  bar.addEventListener("pointerup", () => { dragging = false; if (wasPlaying) playWalk(); });
  bar.addEventListener("keydown", (e) => {
    if (!state.route) return;
    const step = state.route.track.total / 20;
    if (e.key === "ArrowRight") { e.preventDefault(); setWalkProgress(walk.s + step); }
    if (e.key === "ArrowLeft") { e.preventDefault(); setWalkProgress(walk.s - step); }
  });
})();

// ---------- View toggle ----------
async function setView(v) {
  if (v === state.view) return;
  if (v !== "3d" && view3d?.isWalking()) stopFirstPerson();
  state.view = v;
  $("#view-2d").setAttribute("aria-selected", v === "2d");
  $("#view-3d").setAttribute("aria-selected", v === "3d");
  $(".view-toggle").classList.toggle("is-3d", v === "3d");
  $("#map2d").style.display = v === "2d" ? "" : "none";
  $("#map3d").hidden = v !== "3d";
  $("#zoom-in").hidden = $("#zoom-out").hidden = v === "3d";
  $("#mode3d").hidden = v !== "3d";
  if (v !== "3d") $("#hint3d").hidden = $("#map-credit").hidden = true;
  const host = v === "2d" ? $("#map2d") : $("#map3d");
  host.classList.remove("view-enter"); void host.getBoundingClientRect(); host.classList.add("view-enter");
  if (v === "3d") {
    try {
      const v3 = await ensure3D();
      v3.start(); v3.setFocus(state.floor, { keepCamera: true });
      if (state.route || state.selected) v3.setExterior(false);
      syncMode3d();
      if (state.route) setWalkProgress(walk.s);
    } catch (err) {
      console.error(err); toast("3D isn't available on this device. Showing the 2D map.");
      state.view = "3d"; return setView("2d");
    }
  } else view3d?.stop();
  $("#route-3d") && ($("#route-3d").textContent = v === "3d" ? "Show 2D map" : "See it in 3D");
}
function syncMode3d() {
  const ext = view3d?.isExterior() ?? true;
  const walking = view3d?.isWalking() ?? false;
  $$("#mode3d button").forEach(b => b.setAttribute("aria-selected", walking ? b.dataset.m === "walk" : b.dataset.m !== "walk" && (b.dataset.m === "out") === ext));
  $("#hint3d").hidden = !(state.view === "3d" && ext);
  $("#map-credit").hidden = !(state.view === "3d" && ext);
}
$("#mode3d").addEventListener("click", async (e) => {
  const b = e.target.closest("button"); if (!b) return;
  if (b.dataset.m === "walk") return startWalk();
  const v3 = await ensure3D(); v3.setExterior(b.dataset.m === "out"); syncMode3d();
});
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
    if (state.route.plan) planAndGo(); else routeTo(state.route.keys, { returnToStart: state.route.returnToStart });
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

// =====================================================================
// Wallet: membership, virtual parking ticket, slips
// =====================================================================
let wtab = "ticket", walletTimer = null, lastFocus = null;
function openWallet(tab) {
  if (tab) wtab = tab;
  lastFocus = document.activeElement;
  $("#wallet").hidden = false; $("#scrim").hidden = false;
  document.body.classList.add("wallet-open");
  renderWallet();
  $("#wallet-close").focus();
  clearInterval(walletTimer);
  walletTimer = setInterval(() => { if (wtab === "ticket" && W.activeTicket(wallet)) updateTicketClock(); }, 1000);
}
function closeWallet() {
  $("#wallet").hidden = true; $("#scrim").hidden = true;
  document.body.classList.remove("wallet-open");
  clearInterval(walletTimer);
  lastFocus?.focus?.();
}
$("#pass-btn").addEventListener("click", () => openWallet());
$("#wallet-close").addEventListener("click", closeWallet);
$("#scrim").addEventListener("click", closeWallet);
$$("#wallet .tab").forEach(t => t.addEventListener("click", () => { wtab = t.dataset.wtab; renderWallet(); }));

function qrSvg(text, cell = 4) {
  if (!window.qrcode) return "";
  const qr = window.qrcode(0, "M"); qr.addData(text); qr.make();
  return qr.createSvgTag({ cellSize: cell, margin: 2, scalable: true });
}
function updatePassBadge() {
  const t = W.activeTicket(wallet);
  $("#pass-dot").hidden = !t;
  $("#slip-count").hidden = !wallet.slips.length; $("#slip-count").textContent = wallet.slips.length;
}
function visitSlips(t) { return wallet.slips.filter(s => s.ticketId === t.id); }

function renderWallet() {
  $$("#wallet .tab").forEach(t => { t.classList.toggle("on", t.dataset.wtab === wtab); t.setAttribute("aria-selected", t.dataset.wtab === wtab); });
  const body = $("#wallet-body");
  body.innerHTML = wtab === "ticket" ? ticketView() : wtab === "member" ? memberView() : slipsView();
  body.classList.remove("slide-in"); void body.offsetWidth; body.classList.add("slide-in");
  bindWallet();
  updatePassBadge();
}

const DEMO_NOTE = `<p class="demo-note"><b>Demo only.</b> This virtual ticket isn't connected to the real boom gates and won't open them or pay for parking. In a live system, the boom would issue it straight to your pass.</p>`;

function ticketView() {
  const t = W.activeTicket(wallet);
  const history = wallet.tickets.filter(x => x.exitAt).slice(0, 6);
  const parkingEnts = mall.entrances;
  const defEnt = parkingEnts.find(e => /park/i.test(e.name)) || parkingEnts[0];
  let html = "";
  if (!t) {
    html += `
      <div class="w-empty">
        <div class="w-illus" aria-hidden="true"><span></span><i></i></div>
        <h3>No active parking ticket</h3>
        <p>When you drive in, your ticket goes straight to your phone instead of a paper slip. It records where you parked, so the guide can route you back to your car.</p>
      </div>
      <form class="w-form" id="enter-form">
        <label>Boom / entrance<select name="ent">${parkingEnts.map(e => `<option value="${e.id}" ${e.id === defEnt.id ? "selected" : ""}>${esc(e.name)}</option>`).join("")}</select></label>
        <label>Vehicle registration <small>(optional)</small><input name="plate" maxlength="12" autocomplete="off" value="${esc(wallet.member?.plate || "")}" placeholder="e.g. CA 123-456"></label>
        <button class="primary wide" type="submit">Drive in · issue virtual ticket</button>
      </form>
      ${DEMO_NOTE}`;
  } else {
    const h = W.hoursParked(t);
    const slips = visitSlips(t);
    html += `
      <div class="ticket" id="ticket">
        <div class="ticket-top">
          <div><small>Virtual parking ticket · Concourse</small><b>${esc(t.entrance)}</b></div>
          <span class="live"><i></i>Parked</span>
        </div>
        <div class="demo-stamp">Demo · not valid at the mall</div>
        <div class="ticket-qr" aria-label="Demo ticket QR code">${qrSvg(W.ticketPayload(t))}</div>
        <div class="ticket-no">${esc(t.number.replace(/(\d{4})(?=\d)/g, "$1 "))}</div>
        <div class="ticket-grid">
          <div><small>Entered</small><b>${fmtTime(t.entryAt)}</b></div>
          <div><small>Time parked</small><b id="t-dur">${fmtDur(h)}</b></div>
          <div><small>Fee so far*</small><b id="t-fee">${R(W.feeFor(h))}</b></div>
          <div><small>Vehicle</small><b>${esc(t.plate || "—")}</b></div>
        </div>
        <div class="ticket-cut" aria-hidden="true"></div>
        <div class="ticket-foot">
          ${t.member ? `<span>Member ${esc(W.formatMember(t.member))}</span>` : `<span>No membership linked</span>`}
          <span>${slips.length} slip${slips.length === 1 ? "" : "s"} · ${R(slips.reduce((a, s) => a + s.total, 0))}</span>
        </div>
      </div>
      <div class="w-actions">
        <button class="primary" id="to-car">Route back to my car</button>
        <button class="ghost" id="see-boom">See the booms in 3D</button>
        <button class="ghost danger" id="exit-boom">Drive out · close ticket</button>
      </div>
      ${DEMO_NOTE}`;
  }
  html += `<details class="tariff"><summary>Parking tariff (sample)</summary><table>${W.TARIFF.map((b, i) => `<tr><td>${i ? `${W.TARIFF[i - 1].upTo}–${b.upTo} h` : `Up to ${b.upTo} h`}</td><td>${R(b.fee)}</td></tr>`).join("")}</table><p>*${esc(W.LOST_TICKET_NOTE)}</p></details>`;
  if (history.length) {
    html += `<h4 class="w-h">Past visits</h4><ul class="w-list">${history.map(x => {
      const sl = visitSlips(x);
      return `<li><div><b>${fmtDate(x.entryAt)}</b><small>${esc(x.entrance)} · ${fmtDur(W.hoursParked(x))}</small></div><div class="r"><b>${R(x.fee)}</b><small>${sl.length} slip${sl.length === 1 ? "" : "s"} · ${R(sl.reduce((a, s) => a + s.total, 0))}</small></div></li>`;
    }).join("")}</ul>`;
  }
  return html;
}
function updateTicketClock() {
  const t = W.activeTicket(wallet); if (!t || !$("#t-dur")) return;
  const h = W.hoursParked(t);
  $("#t-dur").textContent = fmtDur(h); $("#t-fee").textContent = R(W.feeFor(h));
}

function memberView() {
  const m = wallet.member;
  if (!m) return `
    <div class="w-empty">
      <div class="w-illus card" aria-hidden="true"><span></span></div>
      <h3>Create your membership</h3>
      <p>You get a membership number to give at the till, so your slips arrive in this app and match your purchases. No email or password is needed.</p>
    </div>
    <form class="w-form" id="member-form">
      <label>Name on pass <small>(optional)</small><input name="name" maxlength="40" autocomplete="name" placeholder="e.g. Levi"></label>
      <label>Vehicle registration <small>(optional, for parking)</small><input name="plate" maxlength="12" autocomplete="off" placeholder="e.g. CA 123-456"></label>
      <label class="check"><input type="checkbox" name="consent" required> I understand this is saved only in this browser on this device.</label>
      <button class="primary wide" type="submit">Create membership</button>
    </form>`;
  const spent = wallet.slips.reduce((a, s) => a + s.total, 0);
  return `
    <div class="member-card">
      <div class="mc-top"><span class="mc-logo">C</span><span>Concourse member</span><span class="demo-stamp">Demo · not valid at the mall</span></div>
      <div class="mc-number">${esc(W.formatMember(m.number))}</div>
      <div class="mc-bottom">
        <div><small>Member</small><b>${esc(m.name || "Guest")}</b></div>
        <div><small>Since</small><b>${fmtDate(m.createdAt)}</b></div>
      </div>
      <div class="mc-qr">${qrSvg("CONCOURSE-DEMO-MEMBER|" + m.number, 3)}</div>
    </div>
    <p class="w-hint">At the till, show this card or give your number. The shop's slip is sent to your pass and matched to your visit.</p>
    <div class="stats">
      <div><b>${wallet.tickets.length}</b><small>Visits</small></div>
      <div><b>${wallet.slips.length}</b><small>Slips</small></div>
      <div><b>${R(spent)}</b><small>Total spent</small></div>
    </div>
    <form class="w-form inline" id="member-edit">
      <label>Vehicle registration<input name="plate" maxlength="12" value="${esc(m.plate)}" autocomplete="off"></label>
      <button class="ghost" type="submit">Save</button>
    </form>
    <h4 class="w-h">Your data</h4>
    <p class="w-hint">Your membership, tickets and slips are stored only in this browser. Nothing is sent to the mall, shops or anyone else.</p>
    <div class="w-actions two">
      <button class="ghost" id="export">Download my data</button>
      <button class="ghost danger" id="wipe">Delete everything</button>
    </div>`;
}

function slipsView() {
  if (!wallet.member) return `
    <div class="w-empty">
      <div class="w-illus slip" aria-hidden="true"><span></span></div>
      <h3>Slips need a membership</h3>
      <p>Slips are sent to your membership number, so create one first.</p>
      <button class="primary" id="go-member">Create membership</button>
    </div>`;
  const t = W.activeTicket(wallet);
  const now = new Date();
  const month = wallet.slips.filter(s => { const d = new Date(s.at); return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear(); });
  const byCat = {};
  for (const s of month) byCat[s.category] = (byCat[s.category] || 0) + s.total;
  const max = Math.max(1, ...Object.values(byCat));
  const visit = t ? visitSlips(t) : [];
  return `
    <div class="w-actions two">
      <button class="primary" id="sim-slip">Simulate a till slip</button>
      <button class="ghost" id="add-slip">Add slip manually</button>
    </div>
    <form class="w-form" id="slip-form" hidden>
      <label>Shop<select name="shop">${shops.slice().sort((a, b) => a.name.localeCompare(b.name)).map(s => `<option value="${s.id}" ${s.id === state.selected ? "selected" : ""}>${esc(s.name)}</option>`).join("")}</select></label>
      <label>Total (R)<input name="total" type="number" min="0.01" step="0.01" required inputmode="decimal"></label>
      <label>What you bought <small>(optional)</small><input name="note" maxlength="60" placeholder="e.g. Running shoes"></label>
      <button class="primary wide" type="submit">Save slip</button>
    </form>
    <div class="spend">
      ${t ? `<div class="spend-card"><small>This visit</small><b>${R(visit.reduce((a, s) => a + s.total, 0))}</b><span>${visit.length} slip${visit.length === 1 ? "" : "s"} matched to your ticket</span></div>` : ""}
      <div class="spend-card"><small>This month</small><b>${R(month.reduce((a, s) => a + s.total, 0))}</b><span>${month.length} slip${month.length === 1 ? "" : "s"}</span></div>
    </div>
    ${Object.keys(byCat).length ? `<div class="bars">${Object.entries(byCat).sort((a, b) => b[1] - a[1]).map(([c, v]) => `
      <div class="bar"><span>${esc(MALL.categories[c]?.label || c)}</span><i style="--w:${(v / max) * 100}%;--c:${MALL.categories[c]?.color || "#999"}"></i><b>${R(v)}</b></div>`).join("")}</div>` : ""}
    <h4 class="w-h">Slips</h4>
    ${wallet.slips.length ? `<div class="slips">${wallet.slips.map(slipCard).join("")}</div>` : `<p class="w-hint">No slips yet. When you pay with your membership number, slips appear here. Try “Simulate a till slip”.</p>`}`;
}
function slipCard(s) {
  const shop = shopById.get(s.shopId)?.name === s.shopName ? shopById.get(s.shopId) : shops.find(x => x.name === s.shopName);
  const visit = wallet.tickets.find(t => t.id === s.ticketId);
  return `
    <article class="slip" style="--c:${MALL.categories[s.category]?.color || "#999"}">
      <header><b>${esc(s.shopName)}</b><small>${fmtDate(s.at)} · ${fmtTime(s.at)}</small></header>
      <ul>${s.items.map(i => `<li><span>${i.qty > 1 ? `${i.qty} × ` : ""}${esc(i.name)}</span><span>${R(i.qty * i.price)}</span></li>`).join("") || `<li><span>Purchase</span><span>${R(s.total)}</span></li>`}</ul>
      <footer>
        <div class="tot"><span>Total</span><b>${R(s.total)}</b></div>
        <div class="meta">Ref ${esc(s.ref)} · ${s.member ? `Member ${esc(W.formatMember(s.member))}` : "No member"}</div>
        <div class="match">${visit ? `✓ Matched to your visit on ${fmtDate(visit.entryAt)}` : "Not during a parking visit"}</div>
        <div class="slip-actions">${shop ? `<button class="link" data-show="${shop.id}">Show shop on map</button>` : ""}<button class="link danger" data-del="${s.id}">Delete</button></div>
      </footer>
    </article>`;
}

function bindWallet() {
  const on = (sel, ev, fn) => { const el = $(sel); if (el) el.addEventListener(ev, fn); };
  on("#enter-form", "submit", (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const ent = entById.get(fd.get("ent"));
    W.enterBoom(wallet, { entrance: ent.name, entranceId: ent.id, plate: fd.get("plate") });
    state.start = `ent:${ent.id}`; $("#start-select").value = state.start;
    state.floor = ent.floor; distCache = null; renderResults(); draw();
    view3d?.openBoom();
    toast("Boom open: your virtual ticket is ready");
    renderWallet();
  });
  on("#exit-boom", "click", () => {
    const t = W.exitBoom(wallet);
    view3d?.openBoom();
    toast(`Ticket closed · ${fmtDur(W.hoursParked(t))} · ${R(t.fee)} (sample)`);
    renderWallet();
  });
  on("#to-car", "click", () => {
    const t = W.activeTicket(wallet); if (!t) return;
    const cur = state.start;
    if (cur === `ent:${t.entranceId}`) { toast("You're already at your car's entrance. Set where you are under “Starting from”."); closeWallet(); return; }
    closeWallet(); routeTo([`ent:${t.entranceId}`]);
  });
  on("#see-boom", "click", async () => { closeWallet(); await setView("3d"); view3d?.showParking(); view3d?.openBoom(); syncMode3d(); });
  on("#member-form", "submit", (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    W.createMember(wallet, { name: fd.get("name"), plate: fd.get("plate") });
    const t = W.activeTicket(wallet); if (t && !t.member) { t.member = wallet.member.number; W.save(wallet); }
    toast("Membership created"); renderWallet();
  });
  on("#member-edit", "submit", (e) => {
    e.preventDefault();
    wallet.member.plate = String(new FormData(e.target).get("plate") || "").toUpperCase().trim(); W.save(wallet); toast("Saved");
  });
  on("#export", "click", () => W.exportData(wallet));
  on("#wipe", "click", () => {
    if (!confirm("Delete your membership, tickets and slips from this device? This can't be undone.")) return;
    wallet = W.wipe(); toast("All personal data deleted"); renderWallet();
  });
  on("#go-member", "click", () => { wtab = "member"; renderWallet(); });
  on("#sim-slip", "click", () => {
    const candidates = state.route?.ids.length ? state.route.ids : state.selected ? [state.selected] : state.trip.length ? state.trip : shops.map(s => s.id);
    const shop = shopById.get(candidates[rand(candidates.length)]);
    const items = W.sampleItems(shop.category);
    const total = items.reduce((a, i) => a + i.qty * i.price, 0);
    const slip = W.addSlip(wallet, { shopId: shop.id, shopName: shop.name, category: shop.category, items, total });
    toast(`Slip received from ${shop.name}: ${R(slip.total)}`);
    renderWallet();
  });
  on("#add-slip", "click", () => { const f = $("#slip-form"); f.hidden = !f.hidden; if (!f.hidden) f.querySelector("input").focus(); });
  on("#slip-form", "submit", (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const shop = shopById.get(fd.get("shop"));
    const total = +fd.get("total");
    const note = String(fd.get("note") || "").trim();
    W.addSlip(wallet, { shopId: shop.id, shopName: shop.name, category: shop.category, total, items: note ? [{ name: note, qty: 1, price: total }] : [] });
    toast("Slip saved"); renderWallet();
  });
  $$("#wallet-body [data-show]").forEach(b => b.addEventListener("click", () => { closeWallet(); if (state.route) clearRoute(); select(b.dataset.show); }));
  $$("#wallet-body [data-del]").forEach(b => b.addEventListener("click", () => { W.removeSlip(wallet, b.dataset.del); renderWallet(); }));
}

// ---------- Misc ----------
function toast(msg) {
  $$(".toast").forEach(t => t.remove());
  const t = document.createElement("div"); t.className = "toast"; t.setAttribute("role", "status"); t.textContent = msg;
  document.body.appendChild(t); setTimeout(() => t.remove(), 2600);
}
// ---------- Mobile bottom sheet ----------
// Three resting heights: peek (just the handle and start point), half and
// full. Drag the handle or the "Starting from" bar down to tuck the sheet
// away, and swipe up from the bottom edge to bring it back.
const sheet = (() => {
  const panel = $("#panel"), handle = $("#sheet-handle"), mq = matchMedia("(max-width: 820px)");
  const PEEK = 86;
  let state = "half", drag = null;
  const fullH = () => panel.offsetHeight;
  const heightFor = (s) => s === "peek" ? PEEK : s === "full" ? fullH() : Math.round(innerHeight * 0.46);
  function setMapBottom(h) {
    document.body.style.setProperty("--sheet-h", `${h}px`);
  }
  function set(s, { animate = true } = {}) {
    state = s;
    if (!mq.matches) { panel.style.transform = ""; panel.dataset.state = ""; document.body.style.removeProperty("--sheet-h"); return; }
    const h = heightFor(s);
    panel.classList.toggle("no-anim", !animate);
    panel.style.transform = `translateY(${fullH() - h}px)`;
    panel.style.setProperty("--sheet-hidden", `${fullH() - h}px`); // keeps the list scrollable to its end
    panel.dataset.state = s;
    handle.setAttribute("aria-expanded", String(s !== "peek"));
    handle.setAttribute("aria-label", s === "peek" ? "Show panel" : "Hide panel");
    setMapBottom(Math.min(h, heightFor("half")));
  }
  const order = ["peek", "half", "full"];
  function begin(e) {
    if (!mq.matches || (e.pointerType === "mouse" && e.button !== 0)) return;
    drag = { y0: e.clientY, t0: performance.now(), start: heightFor(state), moved: false, id: e.pointerId, target: e.currentTarget };
  }
  function move(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const dy = e.clientY - drag.y0;
    if (!drag.moved) {
      if (Math.abs(dy) < 8) return;
      drag.moved = true; drag.target.setPointerCapture?.(e.pointerId); panel.classList.add("no-anim");
      document.activeElement?.blur?.();
    }
    e.preventDefault();
    const h = Math.max(PEEK * 0.7, Math.min(fullH(), drag.start - dy));
    panel.style.transform = `translateY(${fullH() - h}px)`;
    drag.h = h;
  }
  function end(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag; drag = null;
    if (!d.moved) return;
    panel.classList.remove("no-anim");
    const v = (e.clientY - d.y0) / Math.max(1, performance.now() - d.t0); // px per ms, + is down
    let next;
    if (Math.abs(v) > 0.45) { // a flick moves one step in that direction
      const i = order.indexOf(state);
      next = order[Math.max(0, Math.min(2, i + (v > 0 ? -1 : 1)))];
      if (v > 0 && d.h < heightFor("half") * 0.75) next = "peek";
    } else { // otherwise snap to the nearest resting height
      next = order.reduce((a, b) => Math.abs(heightFor(b) - d.h) < Math.abs(heightFor(a) - d.h) ? b : a);
    }
    set(next);
    // Swallow the click that follows a drag so it doesn't open the select.
    const swallow = (ev) => { ev.preventDefault(); ev.stopPropagation(); };
    addEventListener("click", swallow, { capture: true, once: true });
    setTimeout(() => removeEventListener("click", swallow, { capture: true }), 50);
  }
  for (const el of [handle, $(".start-row"), $(".tabs")]) {
    el.addEventListener("pointerdown", begin);
    el.addEventListener("pointermove", move, { passive: false });
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
  }
  handle.addEventListener("click", () => set(state === "peek" ? "half" : state === "half" ? "full" : "half"));
  handle.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); handle.click(); }
    if (e.key === "ArrowUp") { e.preventDefault(); set(order[Math.min(2, order.indexOf(state) + 1)]); }
    if (e.key === "ArrowDown") { e.preventDefault(); set(order[Math.max(0, order.indexOf(state) - 1)]); }
  });
  // Swipe up from the very bottom of the screen (e.g. when the sheet is tucked away).
  let edge = null;
  addEventListener("touchstart", (e) => {
    const t = e.touches[0];
    edge = mq.matches && state === "peek" && t.clientY > innerHeight - 40 ? { y: t.clientY } : null;
  }, { passive: true });
  addEventListener("touchmove", (e) => {
    if (edge && edge.y - e.touches[0].clientY > 30) { set("half"); edge = null; }
  }, { passive: true });
  let raf = 0;
  const relayout = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => set(state, { animate: false })); };
  addEventListener("resize", relayout); mq.addEventListener("change", relayout);
  $("#search").addEventListener("focus", () => { if (mq.matches && state !== "full") set("full"); });
  set("half", { animate: false });
  return { set, get state() { return state; } };
})();
function expandSheet(on) { if (on) sheet.set("full"); else if (sheet.state !== "half") sheet.set("half"); }

addEventListener("keydown", (e) => {
  if (!$("#wallet").hidden) {
    if (e.key === "Escape") closeWallet();
    if (e.key === "Tab") { // keep focus inside the dialog
      const f = $$("#wallet button, #wallet input, #wallet select, #wallet summary, #wallet [tabindex]").filter(x => !x.disabled && x.offsetParent);
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    }
    return;
  }
  if (e.key === "/" && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) { e.preventDefault(); showPane("explore"); $("#search").focus(); }
  if (e.key === " " && state.route && document.activeElement === document.body) { e.preventDefault(); walk.playing ? pauseWalk() : playWalk(); }
  if (e.key === "Escape") {
    if (view3d?.isWalking() && !walk.playing) { stopFirstPerson(); return; }
    if (walk.playing) pauseWalk();
    else if (state.route) clearRoute();
    else if (state.selected) closeDetail();
  }
});

// ---------- First-person walk ----------
async function startWalk(opts) {
  if (state.view !== "3d") await setView("3d");
  const v3 = await ensure3D();
  if (state.view !== "3d") return; // no WebGL
  const p = startInfo().point;
  v3.enterWalk(opts?.shopId ? { shopId: opts.shopId } : { x: p.x, y: p.y, f: p.f });
  document.body.classList.add("fp");
  $("#joy").hidden = !matchMedia("(pointer: coarse)").matches;
  if (matchMedia("(max-width: 820px)").matches) sheet.set("peek");
  syncMode3d();
}
function stopFirstPerson() {
  view3d?.exitWalk();
  document.body.classList.remove("fp");
  $("#walkhud").hidden = true; $("#joy").hidden = true;
  syncMode3d();
}
let walkShopId = null, walkRideOpt = null;
function renderWalkHud(st) {
  const hud = $("#walkhud");
  if (!st) { hud.hidden = true; $("#joy").hidden = true; document.body.classList.remove("fp"); syncMode3d(); return; }
  hud.hidden = false;
  const fl = floorName(st.f);
  const where = st.shop ? (st.shop.vacant ? "an empty unit" : st.shop.name) : st.area || "the concourse";
  let place = `${fl} · ${where}`;
  if (st.riding) place = `Riding to ${floorName(walkRideOpt?.to ?? st.f)}…`;
  if (st.following) place = `Walkthrough · ${fl} · ${where}`;
  $("#wh-place").textContent = place;
  $("#wh-help").hidden = !!st.following || !!st.riding;
  const shopEl = $("#wh-shop");
  if (st.shop && !st.shop.vacant) {
    shopEl.hidden = false;
    shopEl.innerHTML = `<span>You're in <b>${esc(st.shop.name)}</b> · ${esc(st.shop.unit)}</span><button class="ghost" id="wh-details">Details</button>`;
    $("#wh-details").onclick = () => { select(st.shop.id); if (matchMedia("(max-width: 820px)").matches) sheet.set("half"); };
    if (walkShopId !== st.shop.id && !matchMedia("(max-width: 820px)").matches && !state.route) select(st.shop.id);
  } else shopEl.hidden = true;
  walkShopId = st.shop && !st.shop.vacant ? st.shop.id : null;
  const links = $("#wh-links");
  links.innerHTML = st.near.map((n, i) => {
    const label = n.kind === "lift" ? `Lift to ${floorName(n.to)}` : `Escalator ${n.dir > 0 ? "up" : "down"} to ${floorName(n.to)}`;
    return `<button class="ghost" data-i="${i}"><span aria-hidden="true">${n.kind === "lift" ? "⇅" : n.dir > 0 ? "↗" : "↘"}</span> ${esc(label)}</button>`;
  }).join("");
  links.querySelectorAll("button").forEach(b => { b.onclick = () => { walkRideOpt = st.near[+b.dataset.i]; view3d.walkRide(walkRideOpt); }; });
}
$("#wh-exit").addEventListener("click", stopFirstPerson);
{ // Touch joystick
  const joy = $("#joy"), knob = joy.querySelector("span");
  let pid = null;
  const moveTo = (e) => {
    const r = joy.getBoundingClientRect(), R = r.width / 2;
    let x = (e.clientX - r.left - R) / R, y = (e.clientY - r.top - R) / R;
    const m = Math.hypot(x, y); if (m > 1) { x /= m; y /= m; }
    knob.style.transform = `translate(${x * R * 0.55}px, ${y * R * 0.55}px)`;
    view3d?.setWalkInput(x, -y);
  };
  joy.addEventListener("pointerdown", (e) => { pid = e.pointerId; joy.setPointerCapture(pid); moveTo(e); e.preventDefault(); });
  joy.addEventListener("pointermove", (e) => { if (e.pointerId === pid) moveTo(e); });
  const end = () => { pid = null; knob.style.transform = ""; view3d?.setWalkInput(0, 0); };
  joy.addEventListener("pointerup", end); joy.addEventListener("pointercancel", end);
}

// ---------- Init ----------
renderStartSelect();
renderChips();
renderResults();
renderTrip();
draw();
updatePassBadge();
// Open on the 3D building where WebGL is available.
(() => {
  const c = document.createElement("canvas");
  const gl = c.getContext("webgl2") || c.getContext("webgl");
  if (gl && !new URLSearchParams(location.search).has("2d")) setView("3d");
})();
