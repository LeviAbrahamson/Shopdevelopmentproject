// Builds the mall's geometry (shop units, concourses, escalators, lifts,
// entrances) and the walking graph used for routing, from data/mall.js.
//
// Plan coordinates: x 0..1000 (west → east), y 0..600 (north → south).

export const PLAN = { w: 1000, h: 600 };

// Concourses: walkable bands. `axis` says which way they run.
export const CONCOURSES = [
  { id: "main", name: "Main Concourse", axis: "h", at: 300, from: 100, to: 900, half: 30 },
  { id: "west", name: "West Court",     axis: "v", at: 330, from: 60,  to: 540, half: 20 },
  { id: "east", name: "East Court",     axis: "v", at: 670, from: 60,  to: 540, half: 20 },
];
export const PLAZA = { x: 500, y: 300, r: 62, name: "Centre Court" };

// Unit slots, in fill order. side: which edge of the unit faces the concourse.
function buildSlots() {
  const slots = [];
  // Anchors
  slots.push({ x: 10, y: 170, w: 90, h: 260, door: [100, 300], on: "main", anchor: true });
  slots.push({ x: 900, y: 170, w: 90, h: 260, door: [900, 300], on: "main", anchor: true });
  // Main concourse frontages: [x0, x1, count]
  const segs = [[110, 310, 3], [350, 440, 1], [560, 650, 1], [690, 890, 3]];
  for (const [north, y, h, dy] of [[true, 180, 90, 270], [false, 330, 90, 330]]) {
    for (const [x0, x1, n] of segs) {
      const w = (x1 - x0) / n;
      for (let i = 0; i < n; i++) {
        const x = x0 + i * w;
        slots.push({ x: x + 3, y: y + (north ? 0 : 0), w: w - 6, h, door: [x + w / 2, dy], on: "main" });
      }
    }
  }
  // Court frontages (single units above and below the main concourse)
  for (const c of [330, 670]) {
    for (const [y0, y1] of [[60, 170], [430, 540]]) {
      slots.push({ x: c - 110, y: y0 + 3, w: 87, h: y1 - y0 - 6, door: [c - 20, (y0 + y1) / 2], on: c === 330 ? "west" : "east" });
      slots.push({ x: c + 23, y: y0 + 3, w: 87, h: y1 - y0 - 6, door: [c + 20, (y0 + y1) / 2], on: c === 330 ? "west" : "east" });
    }
  }
  return slots;
}

// Vertical links. Escalators connect neighbouring floors; lifts serve all floors.
export const LINKS = [
  { id: "esc-w", kind: "escalator", name: "West Court escalators", x: 330, y: 300 },
  { id: "esc-e", kind: "escalator", name: "East Court escalators", x: 670, y: 300 },
  { id: "lift",  kind: "lift",      name: "Centre Court lifts",    x: 500, y: 300 },
];

// Entrance positions per floor, matched to floor.entrances by index.
const ENTRANCE_SPOTS = [[330, 540], [670, 540], [670, 60], [330, 60]];

const key = (f, x, y) => `${f}:${Math.round(x)}:${Math.round(y)}`;

export function buildMall(MALL) {
  const slots = buildSlots();
  const shops = [];
  const entrances = [];
  const nodes = new Map(); // id -> {id, f, x, y}
  const adj = new Map();   // id -> [{to, w, kind}]

  const node = (f, x, y) => {
    const id = key(f, x, y);
    if (!nodes.has(id)) { nodes.set(id, { id, f, x, y }); adj.set(id, []); }
    return id;
  };
  const edge = (a, b, w, kind = "walk", meta) => {
    adj.get(a).push({ to: b, w, kind, meta });
    adj.get(b).push({ to: a, w, kind, meta });
  };

  for (const floor of MALL.floors) {
    const f = floor.id;
    // Points that must exist on each concourse line, keyed by concourse id.
    const stops = { main: [100, 900, 330, 670, 500], west: [60, 540, 300], east: [60, 540, 300] };

    floor.shops.forEach((s, i) => {
      const slot = slots[i];
      if (!slot) return;
      const [name, category, blurb] = s;
      const unit = `${floor.short}${String(i + 1).padStart(2, "0")}`;
      shops.push({
        id: `${f}-${i}`, name, category, blurb, floor: f, unit,
        rect: { x: slot.x, y: slot.y, w: slot.w, h: slot.h },
        door: slot.door, on: slot.on, anchor: !!slot.anchor,
        hours: MALL.defaultHours,
      });
      stops[slot.on].push(slot.on === "main" ? slot.door[0] : slot.door[1]);
    });
    // Unused slots become vacant units, drawn but not routable.
    for (let i = floor.shops.length; i < slots.length; i++) {
      const slot = slots[i];
      shops.push({
        id: `${f}-v${i}`, name: "Available unit", category: null, vacant: true, floor: f,
        unit: `${floor.short}${String(i + 1).padStart(2, "0")}`,
        rect: { x: slot.x, y: slot.y, w: slot.w, h: slot.h }, door: slot.door, on: slot.on,
      });
    }

    // Concourse walking edges
    for (const c of CONCOURSES) {
      const pts = [...new Set(stops[c.id].map(Math.round))].sort((a, b) => a - b);
      for (let i = 0; i < pts.length - 1; i++) {
        const [a, b] = c.axis === "h"
          ? [node(f, pts[i], c.at), node(f, pts[i + 1], c.at)]
          : [node(f, c.at, pts[i]), node(f, c.at, pts[i + 1])];
        edge(a, b, pts[i + 1] - pts[i], "walk", { concourse: c.id });
      }
    }

    // Shop door edges
    for (const s of shops.filter(s => s.floor === f && !s.vacant)) {
      const c = CONCOURSES.find(c => c.id === s.on);
      const proj = c.axis === "h" ? [s.door[0], c.at] : [c.at, s.door[1]];
      s.node = node(f, s.door[0], s.door[1]);
      edge(s.node, node(f, ...proj), Math.hypot(s.door[0] - proj[0], s.door[1] - proj[1]), "door");
    }

    // Entrances
    floor.entrances.forEach((name, i) => {
      const [x, y] = ENTRANCE_SPOTS[i];
      entrances.push({ id: `ent-${f}-${i}`, name, floor: f, x, y, node: node(f, x, y) });
    });
  }

  // Vertical links (cost expressed in plan units of walking time)
  const unitsPerSecond = MALL.walkSpeed / MALL.metresPerUnit;
  const floorsIds = MALL.floors.map(f => f.id);
  for (const L of LINKS) {
    for (let i = 0; i < floorsIds.length - 1; i++) {
      const a = node(floorsIds[i], L.x, L.y), b = node(floorsIds[i + 1], L.x, L.y);
      // Lifts: average wait plus travel per floor; escalators: ride time.
      const secs = L.kind === "lift" ? 35 : 30;
      edge(a, b, secs * unitsPerSecond, L.kind, { link: L.id });
    }
  }

  return { shops, entrances, nodes, adj, unitsPerSecond };
}
