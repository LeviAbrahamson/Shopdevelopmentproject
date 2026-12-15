// Personal wallet: membership, virtual parking tickets and purchase slips.
//
// Everything is stored only in this browser (localStorage). Nothing is sent
// to the mall, to shops or to any server. In a real deployment, the boom gates
// and shop tills would be connected to a backend that issues tickets and pushes
// slips to the membership number; this prototype simulates those parts.

const KEY = "scguide.wallet.v1";

// SAMPLE parking tariff (not the mall's real rates).
export const TARIFF = [
  { upTo: 1, fee: 10 }, { upTo: 2, fee: 15 }, { upTo: 3, fee: 20 },
  { upTo: 5, fee: 30 }, { upTo: 8, fee: 45 }, { upTo: 24, fee: 80 },
];
export const LOST_TICKET_NOTE = "Sample tariff for the demo only.";

const empty = () => ({ member: null, tickets: [], slips: [] });

export function load() {
  try { return { ...empty(), ...JSON.parse(localStorage.getItem(KEY) || "{}") }; }
  catch { return empty(); }
}
export function save(w) {
  try { localStorage.setItem(KEY, JSON.stringify(w)); return true; } catch { return false; }
}
export function wipe() { localStorage.removeItem(KEY); return empty(); }

const rand = (n) => { const a = new Uint32Array(n); crypto.getRandomValues(a); return [...a]; };
const digits = (n) => rand(n).map(v => v % 10).join("");
const uid = () => rand(2).map(v => v.toString(36)).join("");

// Luhn check digit, so a mistyped membership number can be caught.
function luhn(num) {
  let sum = 0, dbl = true;
  for (let i = num.length - 1; i >= 0; i--) {
    let d = +num[i];
    if (dbl) { d *= 2; if (d > 9) d -= 9; }
    sum += d; dbl = !dbl;
  }
  return (10 - (sum % 10)) % 10;
}
export function validMember(numStr) {
  const n = numStr.replace(/\D/g, "");
  return n.length === 12 && luhn(n.slice(0, 11)) === +n[11];
}
export const formatMember = (n) => `CNC ${n.slice(0, 4)} ${n.slice(4, 8)} ${n.slice(8, 12)}`;

export function createMember(w, { name, plate }) {
  const body = "7" + digits(10);
  const number = body + luhn(body);
  w.member = { number, name: name?.trim() || "", plate: (plate || "").toUpperCase().replace(/\s+/g, " ").trim(), createdAt: new Date().toISOString() };
  save(w); return w.member;
}

export const activeTicket = (w) => w.tickets.find(t => !t.exitAt) || null;

export function enterBoom(w, { entrance, entranceId, plate }) {
  if (activeTicket(w)) return activeTicket(w);
  const t = {
    id: uid(), number: digits(12), entrance, entranceId,
    plate: (plate || w.member?.plate || "").toUpperCase().trim(),
    member: w.member?.number || null, entryAt: new Date().toISOString(), exitAt: null, fee: null,
  };
  w.tickets.unshift(t); save(w); return t;
}
export function hoursParked(t, now = Date.now()) {
  return (((t.exitAt ? Date.parse(t.exitAt) : now) - Date.parse(t.entryAt)) / 3.6e6);
}
export function feeFor(hours) {
  const days = Math.floor(hours / 24), rest = hours - days * 24;
  const band = TARIFF.find(b => rest <= b.upTo) || TARIFF[TARIFF.length - 1];
  return days * TARIFF[TARIFF.length - 1].fee + (rest > 0 || !days ? band.fee : 0);
}
export function exitBoom(w) {
  const t = activeTicket(w); if (!t) return null;
  t.exitAt = new Date().toISOString(); t.fee = feeFor(hoursParked(t)); save(w); return t;
}
export const ticketPayload = (t) => `CONCOURSE-DEMO|T${t.number}|M${t.member || "-"}|IN${t.entryAt}`;

// Slips: a slip is matched to the member, and to the parking visit it fell in.
export function addSlip(w, { shopId, shopName, category, items, total, at }) {
  const when = at || new Date().toISOString();
  const visit = w.tickets.find(t => Date.parse(t.entryAt) <= Date.parse(when) && (!t.exitAt || Date.parse(t.exitAt) >= Date.parse(when)));
  const slip = {
    id: uid(), ref: `${digits(4)}-${digits(6)}`, shopId, shopName, category,
    items: items?.length ? items : [], total: +(+total).toFixed(2), at: when,
    member: w.member?.number || null, ticketId: visit?.id || null,
  };
  w.slips.unshift(slip); save(w); return slip;
}
export function removeSlip(w, id) { w.slips = w.slips.filter(s => s.id !== id); save(w); }

// Sample items per category, to simulate a till sending a slip.
const SAMPLE_ITEMS = {
  fashion: [["T-shirt", 199], ["Jeans", 599], ["Sneakers", 1299], ["Jacket", 899], ["Socks 3-pack", 129]],
  luxury: [["Card holder", 4200], ["Silk scarf", 6900], ["Bracelet", 3500]],
  beauty: [["Moisturiser", 249], ["Vitamins", 189], ["Lipstick", 320], ["Sunscreen", 159]],
  tech: [["Phone case", 299], ["USB-C cable", 249], ["Earbuds", 1499], ["Screen protector", 199]],
  food: [["Cappuccino", 38], ["Burger meal", 119], ["Croissant", 32], ["Smoothie", 59]],
  grocery: [["Milk 2L", 34], ["Bread", 22], ["Fruit box", 89], ["Coffee beans", 149], ["Chicken fillets", 112]],
  home: [["Scatter cushion", 149], ["Mug set", 199], ["Towel", 129]],
  books: [["Paperback novel", 289], ["Notebook", 99], ["Board game", 499]],
  sport: [["Running shoes", 1899], ["Water bottle", 199], ["Training shorts", 399]],
  leisure: [["Cinema ticket", 110], ["Popcorn combo", 85], ["Game card top-up", 150]],
  services: [["Service fee", 50], ["Prints", 35]],
};
export function sampleItems(category) {
  const pool = SAMPLE_ITEMS[category] || SAMPLE_ITEMS.services;
  const n = 1 + (rand(1)[0] % 3);
  const items = [];
  for (let i = 0; i < n; i++) {
    const [name, price] = pool[rand(1)[0] % pool.length];
    const ex = items.find(x => x.name === name);
    if (ex) ex.qty++; else items.push({ name, qty: 1, price });
  }
  return items;
}

export function exportData(w) {
  const blob = new Blob([JSON.stringify(w, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = "sandton-city-guide-wallet.json"; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}


