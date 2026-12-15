// Shortest paths, turn-by-turn steps and multi-stop trip planning.
import { CONCOURSES } from "./layout.js";

class Heap {
  constructor() { this.a = []; }
  push(v, p) { const a = this.a; a.push([p, v]); let i = a.length - 1;
    while (i > 0) { const j = (i - 1) >> 1; if (a[j][0] <= a[i][0]) break; [a[i], a[j]] = [a[j], a[i]]; i = j; } }
  pop() { const a = this.a; const top = a[0]; const last = a.pop();
    if (a.length) { a[0] = last; let i = 0;
      for (;;) { const l = 2 * i + 1, r = l + 1; let m = i;
        if (l < a.length && a[l][0] < a[m][0]) m = l;
        if (r < a.length && a[r][0] < a[m][0]) m = r;
        if (m === i) break; [a[i], a[m]] = [a[m], a[i]]; i = m; } }
    return top; }
  get size() { return this.a.length; }
}

export function dijkstra(mall, from, opts = {}) {
  const dist = new Map([[from, 0]]), prev = new Map();
  const h = new Heap(); h.push(from, 0);
  while (h.size) {
    const [d, u] = h.pop();
    if (d > (dist.get(u) ?? Infinity)) continue;
    for (const e of mall.adj.get(u)) {
      if (opts.stepFree && e.kind === "escalator") continue;
      const nd = d + e.w;
      if (nd < (dist.get(e.to) ?? Infinity)) { dist.set(e.to, nd); prev.set(e.to, { from: u, edge: e }); h.push(e.to, nd); }
    }
  }
  return { dist, prev };
}

export function pathBetween(mall, from, to, opts) {
  const { dist, prev } = dijkstra(mall, from, opts);
  if (!dist.has(to)) return null;
  const hops = [];
  for (let n = to; n !== from; n = prev.get(n).from) hops.push({ from: prev.get(n).from, to: n, edge: prev.get(n).edge });
  hops.reverse();
  return { cost: dist.get(to), hops };
}

const dirName = (dx, dy) => Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "east" : "west") : (dy > 0 ? "south" : "north");
const concourseAt = (a, b) => {
  for (const c of CONCOURSES) {
    if (c.axis === "h" && Math.abs(a.y - c.at) < 1 && Math.abs(b.y - c.at) < 1) return c;
    if (c.axis === "v" && Math.abs(a.x - c.at) < 1 && Math.abs(b.x - c.at) < 1) return c;
  }
  return null;
};

// Turn a list of hops into readable steps plus drawable per-floor polylines.
export function describe(mall, hops, ctx) {
  const N = id => mall.nodes.get(id);
  const m = u => Math.round(u * ctx.metresPerUnit);
  const steps = [];
  const hidx = new Map(hops.map((h, i) => [h, i]));
  const segments = []; // {f, pts:[[x,y],...]}
  let curSeg = null;
  const addPt = (n) => {
    if (!curSeg || curSeg.f !== n.f) { curSeg = { f: n.f, pts: [] }; segments.push(curSeg); }
    const last = curSeg.pts[curSeg.pts.length - 1];
    if (!last || last[0] !== n.x || last[1] !== n.y) curSeg.pts.push([n.x, n.y]);
  };

  // Group hops into runs: walking runs and vertical runs.
  const runs = [];
  for (const h of hops) {
    const vertical = h.edge.kind === "escalator" || h.edge.kind === "lift";
    const kind = vertical ? h.edge.kind : "walk";
    const last = runs[runs.length - 1];
    if (last && last.kind === kind && (!vertical || last.link === h.edge.meta.link)) last.hops.push(h);
    else runs.push({ kind, link: vertical ? h.edge.meta.link : null, hops: [h] });
  }

  steps.push({ icon: "start", hop: 0, text: `Start at ${ctx.startName}`, f: N(hops[0]?.from ?? ctx.startNode)?.f });

  runs.forEach((run, ri) => {
    if (run.kind !== "walk") {
      const a = N(run.hops[0].from), b = N(run.hops[run.hops.length - 1].to);
      addPt(a); addPt(b);
      const up = b.f > a.f;
      const label = run.kind === "lift" ? "lift" : "escalator";
      steps.push({ icon: run.kind, hop: hidx.get(run.hops[0]), f: a.f, toF: b.f,
        text: `Take the ${ctx.linkName(run.link)} ${up ? "up" : "down"} to ${ctx.floorName(b.f)}` });
      return;
    }
    // Merge collinear walking pieces into legs
    const legs = [];
    for (const h of run.hops) {
      const a = N(h.from), b = N(h.to);
      addPt(a); addPt(b);
      const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
      if (len < 0.5) continue;
      const ux = dx / len, uy = dy / len;
      const L = legs[legs.length - 1];
      if (L && Math.abs(L.ux - ux) < 1e-6 && Math.abs(L.uy - uy) < 1e-6 && L.door === (h.edge.kind === "door")) { L.len += len; L.b = b; }
      else legs.push({ a, b, ux, uy, len, door: h.edge.kind === "door", c: concourseAt(a, b), hop: hidx.get(h) });
    }
    legs.forEach((L, i) => {
      const prev = legs[i - 1];
      const isFirstOverall = ri === 0 && i === 0;
      const isLastOverall = ri === runs.length - 1 && i === legs.length - 1;
      if (L.door && isFirstOverall) { steps.push({ icon: "walk", hop: L.hop, f: L.a.f, text: `Walk out of ${ctx.startName}` }); return; }
      if (L.door && isLastOverall) {
        const cross = prev ? prev.ux * L.uy - prev.uy * L.ux : 0;
        const side = cross > 0 ? "right" : cross < 0 ? "left" : "ahead";
        steps.push({ icon: "arrive", hop: L.hop, f: L.b.f,
          text: side === "ahead" ? `${ctx.endName} is straight ahead` : `${ctx.endName} is on your ${side}` });
        return;
      }
      if (L.door) return;
      const where = L.c ? ` along the ${L.c.name}` : "";
      let lead;
      if (!prev || prev.door) lead = `Head ${dirName(L.ux, L.uy)}${where}`;
      else {
        const cross = prev.ux * L.uy - prev.uy * L.ux;
        lead = Math.abs(cross) < 1e-6 ? `Continue${where}` : `Turn ${cross > 0 ? "right" : "left"}${where}`;
      }
      steps.push({ icon: "walk", hop: L.hop, f: L.a.f, dist: m(L.len), text: `${lead} for ${m(L.len)} m` });
    });
  });
  if (!hops.length) steps.push({ icon: "arrive", hop: 0, text: `You're already at ${ctx.endName}` });
  else if (steps[steps.length - 1].icon !== "arrive") steps.push({ icon: "arrive", hop: hops.length, f: N(hops[hops.length - 1].to).f, text: `Arrive at ${ctx.endName}` });

  let walked = 0;
  for (const h of hops) if (h.edge.kind === "walk" || h.edge.kind === "door") walked += h.edge.w;
  return { steps, segments, metres: m(walked) };
}

// Order a set of stops for the shortest total trip, starting at `start`.
export function planTrip(mall, start, stops, opts = {}) {
  const pts = [start, ...stops];
  const D = pts.map(p => { const { dist } = dijkstra(mall, p, opts); return pts.map(q => dist.get(q) ?? Infinity); });
  const n = stops.length;
  const idx = [...Array(n)].map((_, i) => i + 1);
  const tourCost = (order) => {
    let c = 0, cur = 0;
    for (const i of order) { c += D[cur][i]; cur = i; }
    if (opts.returnToStart) c += D[cur][0];
    return c;
  };
  let best = idx.slice(), bestC = tourCost(best);
  if (n <= 7) {
    const permute = (arr, k) => {
      if (k === arr.length) { const c = tourCost(arr); if (c < bestC) { bestC = c; best = arr.slice(); } return; }
      for (let i = k; i < arr.length; i++) { [arr[k], arr[i]] = [arr[i], arr[k]]; permute(arr, k + 1); [arr[k], arr[i]] = [arr[i], arr[k]]; }
    };
    permute(idx.slice(), 0);
  } else {
    // Nearest neighbour, then 2-opt
    const left = new Set(idx); let cur = 0; best = [];
    while (left.size) { let bi = null; for (const i of left) if (bi === null || D[cur][i] < D[cur][bi]) bi = i; best.push(bi); left.delete(bi); cur = bi; }
    let improved = true;
    while (improved) { improved = false;
      for (let i = 0; i < n - 1; i++) for (let j = i + 1; j < n; j++) {
        const cand = [...best.slice(0, i), ...best.slice(i, j + 1).reverse(), ...best.slice(j + 1)];
        const c = tourCost(cand); if (c < tourCost(best) - 1e-9) { best = cand; improved = true; }
      }
    }
    bestC = tourCost(best);
  }
  const naive = tourCost(idx);
  return { order: best.map(i => i - 1), cost: bestC, naiveCost: naive };
}
