// A smooth, continuous track along a route: rounded corners, escalator ramps,
// arc-length positions for animation, and per-floor polylines for drawing.
import { LINKS, ESC_RUN } from "./layout.js";

const CORNER = 14;      // corner radius in plan units
const CORNER_STEPS = 8; // samples per rounded corner

function escalatorRamp(link, fromF, toF) {
  const L = LINKS.find(l => l.id === link);
  const lo = Math.min(fromF, toF);
  const lowX = lo % 2 ? L.x + ESC_RUN : L.x - ESC_RUN, highX = lo % 2 ? L.x - ESC_RUN : L.x + ESC_RUN;
  return toF > fromF ? [[lowX, L.y, fromF], [highX, L.y, toF]] : [[highX, L.y, fromF], [lowX, L.y, toF]];
}

export function buildTrack(mall, hops) {
  const N = (id) => mall.nodes.get(id);
  // 1. Raw corner points. `w` is the travel cost of reaching this point when
  //    it ends a vertical move (escalator ride or lift); `hop` marks where a hop starts.
  const raw = [];
  const push = (x, y, f, extra = {}) => {
    const last = raw[raw.length - 1];
    if (last && last.x === x && last.y === y && last.f === f) { if (extra.hop != null && last.hop == null) last.hop = extra.hop; return; }
    raw.push({ x, y, f, ...extra });
  };
  hops.forEach((h, i) => {
    const a = N(h.from), b = N(h.to);
    push(a.x, a.y, a.f, { hop: i });
    if (h.edge.kind === "escalator") {
      const [[x1, y1, f1], [x2, y2, f2]] = escalatorRamp(h.edge.meta.link, a.f, b.f);
      push(x1, y1, f1); push(x2, y2, f2, { w: h.edge.w, ride: "escalator" }); push(b.x, b.y, b.f);
    } else if (h.edge.kind === "lift") {
      push(b.x, b.y, b.f, { w: h.edge.w, ride: "lift" });
    } else push(b.x, b.y, b.f);
  });
  if (hops.length) raw[raw.length - 1].end = true;

  // 2. Round off horizontal corners (only where both neighbours are on the same floor).
  const pts = [];
  raw.forEach((p, i) => {
    const a = raw[i - 1], b = raw[i + 1];
    const flatIn = a && a.f === p.f && !p.w, flatOut = b && b.f === p.f && !b.w;
    if (flatIn && flatOut) {
      const li = Math.hypot(p.x - a.x, p.y - a.y), lo = Math.hypot(b.x - p.x, b.y - p.y);
      const di = [(p.x - a.x) / li, (p.y - a.y) / li], dout = [(b.x - p.x) / lo, (b.y - p.y) / lo];
      const turn = Math.abs(di[0] * dout[1] - di[1] * dout[0]);
      if (li > 0 && lo > 0 && turn > 0.05) {
        const r = Math.min(CORNER, li / 2, lo / 2);
        const A = [p.x - di[0] * r, p.y - di[1] * r], B = [p.x + dout[0] * r, p.y + dout[1] * r];
        for (let k = 0; k <= CORNER_STEPS; k++) {
          const t = k / CORNER_STEPS, u = 1 - t;
          pts.push({ x: u * u * A[0] + 2 * u * t * p.x + t * t * B[0], y: u * u * A[1] + 2 * u * t * p.y + t * t * B[1], f: p.f,
            hop: k === CORNER_STEPS >> 1 ? p.hop : undefined });
        }
        return;
      }
    }
    pts.push({ ...p });
  });

  // 3. Arc length: walking distance on the flat, travel cost for vertical moves.
  let s = 0;
  pts.forEach((p, i) => {
    if (i) { const q = pts[i - 1]; s += p.w || Math.hypot(p.x - q.x, p.y - q.y); }
    p.s = s;
  });
  const total = s;

  // 4. Where each hop starts along the track (for syncing route steps).
  const hopS = [];
  for (const p of pts) if (p.hop != null && hopS[p.hop] == null) hopS[p.hop] = p.s;
  for (let i = 0; i <= hops.length; i++) if (hopS[i] == null) hopS[i] = i === 0 ? 0 : (i === hops.length ? total : hopS[i - 1]);

  // 5. Per-floor polylines for drawing (vertical moves split them).
  const floorLines = [];
  let cur = null;
  pts.forEach((p, i) => {
    if (!cur || p.w || cur.f !== p.f) { cur = { f: p.f, s0: p.s, pts: [] }; floorLines.push(cur); }
    cur.pts.push([p.x, p.y]); cur.s1 = p.s;
  });

  return { pts, total, hopS, floorLines: floorLines.filter(l => l.pts.length > 1) };
}

const ease = (t) => t * t * (3 - 2 * t);

// Position at arc length s. Vertical moves ease in and out so riding feels natural.
export function trackAt(track, s) {
  const P = track.pts;
  if (!P.length) return null;
  s = Math.max(0, Math.min(track.total, s));
  let lo = 0, hi = P.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (P[mid].s < s) lo = mid; else hi = mid; }
  const a = P[lo], b = P[hi];
  let t = b.s > a.s ? (s - a.s) / (b.s - a.s) : 1;
  const vertical = !!b.w;
  if (vertical) t = ease(t);
  // Heading: look ahead along the track for a smooth direction
  const ahead = pointAt(track, Math.min(track.total, s + 18));
  let hx = ahead.x - (a.x + (b.x - a.x) * t), hy = ahead.y - (a.y + (b.y - a.y) * t);
  if (Math.hypot(hx, hy) < 0.5) { hx = b.x - a.x; hy = b.y - a.y; }
  return {
    x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t,
    fy: a.f + (b.f - a.f) * t, f: vertical ? (t < 0.5 ? a.f : b.f) : b.f,
    hx, hy, riding: vertical ? b.ride : null,
  };
}
function pointAt(track, s) {
  const P = track.pts;
  let lo = 0, hi = P.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (P[mid].s < s) lo = mid; else hi = mid; }
  const a = P[lo], b = P[hi]; const t = b.s > a.s ? (s - a.s) / (b.s - a.s) : 1;
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}
