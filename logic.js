// Pure business rules (no Firebase). Used by the pages and by tests/logic.test.mjs.

export const peso = (cents) =>
  '₱' + (Number(cents || 0) / 100).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** "12.50" → 1250 centavos; null when not a valid amount (max 2 decimals, not negative). */
export function parseMoney(text) {
  const t = String(text ?? '').replace(/[₱,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
}

export const centsToInput = (c) => (c == null ? '' : (c / 100).toFixed(2));

export function parseQty(text, { allowZero = false } = {}) {
  const t = String(text ?? '').trim();
  if (!/^\d+$/.test(t)) return null;
  const n = Number(t);
  if (n > 1000000) return null;
  return n === 0 && !allowZero ? null : n;
}

export function toDate(v) {
  if (!v) return null;
  if (v instanceof Date) return v;
  if (typeof v.toDate === 'function') return v.toDate();
  const d = new Date(v);
  return isNaN(d) ? null : d;
}

export function startOfDay(d) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function addDays(d, n) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, d.getHours(), d.getMinutes());
}

export function when(v) {
  const d = toDate(v);
  return d ? d.toLocaleString('en-PH', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—';
}

export function dateOnly(v) {
  const d = toDate(v);
  return d ? d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' }) : '—';
}

export function isoDate(d) {
  const x = toDate(d);
  if (!x) return '';
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
}

export function stockState(p) {
  if ((p.stock ?? 0) <= 0) return 'out';
  if (p.stock <= (p.minStock ?? 0)) return 'low';
  return 'ok';
}

export const MOVEMENT_LABELS = {
  opening: 'Opening stock',
  purchase: 'Stock in (purchase)',
  sale: 'Sold',
  damaged: 'Damaged',
  expired: 'Expired',
  used: 'Used / other',
  adjust_in: 'Count correction (+)',
  adjust_out: 'Count correction (−)',
};

export const OUT_REASONS = {
  sale: 'Sold',
  damaged: 'Damaged',
  expired: 'Expired',
  used: 'Used / other',
};

/** New average unit cost after receiving [qty] at [cost]. */
export function weightedCost(oldStock, oldCost, qty, cost) {
  const s = Math.max(oldStock, 0);
  if (s + qty <= 0) return cost;
  return Math.round((s * oldCost + qty * cost) / (s + qty));
}

/** Takes [qty] from the batches that expire first. Returns [{id, take}]. */
export function fefo(lots, qty) {
  const sorted = [...lots]
    .filter((l) => (l.remaining ?? 0) > 0)
    .sort((a, b) => (toDate(a.expiresOn) ?? 0) - (toDate(b.expiresOn) ?? 0));
  const out = [];
  let left = qty;
  for (const l of sorted) {
    if (left <= 0) break;
    const take = Math.min(left, l.remaining);
    out.push({ id: l.id, take });
    left -= take;
  }
  return out;
}

/** Units sold per product in the 30 days before [now]. */
export function sold30ByProduct(movements, now = new Date()) {
  const from = addDays(now, -30);
  const map = {};
  for (const m of movements) {
    if (m.type !== 'sale') continue;
    const d = toDate(m.at);
    if (!d || d < from || d > now) continue;
    map[m.productId] = (map[m.productId] || 0) + Math.abs(m.qty || 0);
  }
  return map;
}

/** Units sold per day for the last [days] days (oldest first). */
export function soldPerDay(movements, days = 14, now = new Date()) {
  const start = startOfDay(addDays(now, -(days - 1)));
  const out = Array.from({ length: days }, (_, i) => ({ day: addDays(start, i), units: 0, cents: 0 }));
  for (const m of movements) {
    if (m.type !== 'sale') continue;
    const d = toDate(m.at);
    if (!d) continue;
    const i = Math.round((startOfDay(d) - start) / 86400000);
    if (i >= 0 && i < days) {
      out[i].units += Math.abs(m.qty || 0);
      out[i].cents += Math.abs(m.qty || 0) * (m.priceCents || 0);
    }
  }
  return out;
}

/**
 * Smart Restock (same rule as the TindaLens phone app):
 * speed = units sold in 30 days / 30; restock when stock <= minimum or it runs out
 * within 7 days; buy = max(target - stock, speed * 14 - stock); within the budget,
 * first what each product needs for 7 days, then top up by priority
 * (out of stock, fewest days left, best sellers).
 */
export function planRestock(products, sold30, budgetCents = Infinity) {
  const items = [];
  for (const p of products) {
    if (p.active === false) continue;
    const stock = p.stock ?? 0, min = p.minStock ?? 0, target = Math.max(p.targetStock ?? min, min);
    const s30 = sold30[p.id] || 0;
    const speed = s30 / 30;
    const daysLeft = speed > 0 ? stock / speed : Infinity;
    if (!(stock <= min || daysLeft < 7)) continue;
    const want = Math.max(target - stock, Math.ceil(speed * 14 - stock), 0);
    if (want <= 0) continue;
    const essential = Math.min(want, Math.max(min + 1 - stock, Math.ceil(speed * 7 - stock), 0));
    let why;
    if (stock <= 0) why = 'Out of stock';
    else if (daysLeft < 7) why = `Runs out in about ${Math.max(1, Math.floor(daysLeft))} day(s)`;
    else why = `At or below the minimum (${min})`;
    if (speed > 0) why += ` · sells ${speed < 10 ? speed.toFixed(1) : Math.round(speed)} a day`;
    items.push({ p, stock, speed, daysLeft, want, essential, unit: p.costCents ?? 0, buy: 0, why, sold30: s30 });
  }
  items.sort((a, b) =>
    (a.stock <= 0) !== (b.stock <= 0) ? (a.stock <= 0 ? -1 : 1)
      : a.daysLeft !== b.daysLeft ? a.daysLeft - b.daysLeft
        : b.sold30 - a.sold30);
  let left = Number.isFinite(budgetCents) && budgetCents >= 0 ? budgetCents : Infinity;
  const take = (it, n) => {
    if (n <= 0) return;
    const can = it.unit > 0 ? Math.min(n, Math.floor(left / it.unit)) : n;
    it.buy += can;
    left -= can * it.unit;
  };
  for (const it of items) take(it, it.essential);
  for (const it of items) take(it, it.want - it.buy);
  const chosen = items.filter((it) => it.buy > 0);
  return {
    items: chosen,
    total: chosen.reduce((s, it) => s + it.buy * it.unit, 0),
    short: items.filter((it) => it.buy < it.want).length,
    needed: items.length,
  };
}

/** Totals for a list of movements in a period. */
export function summarize(movements) {
  const r = { salesUnits: 0, revenue: 0, cogs: 0, purchaseUnits: 0, purchaseCost: 0, writeOffUnits: 0, writeOffCost: 0, byProduct: {} };
  for (const m of movements) {
    const q = Math.abs(m.qty || 0);
    const bp = (r.byProduct[m.productId] ??= { id: m.productId, name: m.productName, units: 0, revenue: 0, profit: 0 });
    if (m.type === 'sale') {
      r.salesUnits += q;
      r.revenue += q * (m.priceCents || 0);
      r.cogs += q * (m.unitCostCents || 0);
      bp.units += q;
      bp.revenue += q * (m.priceCents || 0);
      bp.profit += q * ((m.priceCents || 0) - (m.unitCostCents || 0));
    } else if (m.type === 'purchase') {
      r.purchaseUnits += q;
      r.purchaseCost += q * (m.unitCostCents || 0);
    } else if (m.type === 'damaged' || m.type === 'expired') {
      r.writeOffUnits += q;
      r.writeOffCost += q * (m.unitCostCents || 0);
    }
  }
  r.profit = r.revenue - r.cogs;
  r.top = Object.values(r.byProduct).filter((b) => b.units > 0).sort((a, b) => b.units - a.units);
  return r;
}

export function toCsv(rows) {
  return rows.map((r) => r.map((v) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(',')).join('\r\n');
}

/** Checks a product form; returns an error message or null. */
export function validateProduct(p, others) {
  if (!p.name || !p.name.trim()) return 'Product name is required.';
  if (p.name.trim().length > 80) return 'Product name is too long (80 characters at most).';
  if (p.priceCents == null) return 'Enter a valid selling price (up to 2 decimals).';
  if (p.costCents == null) return 'Enter a valid unit cost (up to 2 decimals).';
  if (p.minStock == null || p.targetStock == null) return 'Enter whole numbers for minimum and target stock.';
  if (p.targetStock < p.minStock) return 'Target stock must be at least the minimum stock.';
  const name = p.name.trim().toLowerCase();
  const dupName = others.find((o) => o.id !== p.id && o.active !== false && String(o.name).trim().toLowerCase() === name);
  if (dupName) return `A product named "${dupName.name}" already exists.`;
  if (p.barcode) {
    const dupCode = others.find((o) => o.id !== p.id && o.barcode && o.barcode === p.barcode);
    if (dupCode) return `Barcode is already used by "${dupCode.name}".`;
  }
  return null;
}

/** Products matching a search (name or barcode), best first. */
export function searchProducts(products, text, max = 8) {
  const t = String(text || '').trim().toLowerCase();
  if (!t) return [];
  const exact = products.filter((p) => p.barcode && p.barcode === t);
  const starts = products.filter((p) => !exact.includes(p) && String(p.name).toLowerCase().startsWith(t));
  const has = products.filter((p) => !exact.includes(p) && !starts.includes(p) &&
    (String(p.name).toLowerCase().includes(t) || String(p.barcode || '').includes(t)));
  return [...exact, ...starts, ...has].slice(0, max);
}

export const ROLE_LABELS = { owner: 'Owner', manager: 'Manager', staff: 'Staff' };
export const canManage = (role) => role === 'owner' || role === 'manager';

// ------------------------------------------------------------------ sizes
// A product's size: how many ml, L, g, kg or pieces in one item. Stored as
// { size, unit, packOf } on the product; when empty it is read from the name
// ("Coca-Cola 1.5L" → 1.5 L, "SkyFlakes 10 x 25g" → 10 × 25 g).

export const SIZE_UNITS = ['ml', 'L', 'g', 'kg', 'pcs'];

const UNIT_WORDS = { ml: 'ml', l: 'L', ltr: 'L', liter: 'L', liters: 'L', litre: 'L', litres: 'L', g: 'g', gm: 'g', grams: 'g', kg: 'kg', pcs: 'pcs', pc: 'pcs', s: 'pcs' };

/** Size read from a product name, or null. */
export function parseSize(name) {
  const t = ` ${String(name || '').toLowerCase().replace(/,/g, '.')} `;
  const pack = t.match(/(\d+)\s*(?:x|×)\s*(\d+(?:\.\d+)?)\s*(ml|l|ltr|liters?|litres?|g|gm|grams|kg)\b/);
  if (pack) return { size: +pack[2], unit: UNIT_WORDS[pack[3]], packOf: +pack[1] };
  const all = [...t.matchAll(/(?:^|[^a-z0-9])(\d+(?:\.\d+)?)\s*(ml|l|ltr|liters?|litres?|g|gm|grams|kg|pcs|pc|s)(?![a-z0-9])/g)];
  if (!all.length) return null;
  // A volume or weight beats a piece count ("Sprite 1.5L 2s" is 1.5 L).
  const measures = all.filter((x) => UNIT_WORDS[x[2]] !== 'pcs');
  const m = (measures.length ? measures : all).at(-1);
  const size = +m[1];
  return size > 0 ? { size, unit: UNIT_WORDS[m[2]], packOf: 0 } : null;
}

/** The size saved on the product, else the one in its name (marked guessed). */
export function sizeOf(p) {
  if (p?.size > 0 && SIZE_UNITS.includes(p.unit)) return { size: p.size, unit: p.unit, packOf: p.packOf || 0, guessed: false };
  const s = parseSize(p?.name);
  return s ? { ...s, guessed: true } : null;
}

const num = (n) => Number(n).toLocaleString('en-PH', { maximumFractionDigits: 3 });

/** "1.5 L (1,500 ml)", "290 ml", "155 g", "1 kg (1,000 g)", "10 × 25 g", "24 pcs"; '' if none. */
export function formatSize(s) {
  if (!s) return '';
  let main = `${num(s.size)} ${s.unit}`;
  if (s.unit === 'L') main += ` (${num(s.size * 1000)} ml)`;
  if (s.unit === 'kg') main += ` (${num(s.size * 1000)} g)`;
  if (s.unit === 'ml' && s.size >= 1000) main += ` (${num(s.size / 1000)} L)`;
  if (s.unit === 'g' && s.size >= 1000) main += ` (${num(s.size / 1000)} kg)`;
  return s.packOf > 1 ? `${s.packOf} × ${main}` : main;
}

/** Size in ml or g (pieces as they are), to sort products from small to big. */
export function sizeValue(s) {
  if (!s) return Infinity;
  const base = s.unit === 'L' || s.unit === 'kg' ? s.size * 1000 : s.size;
  return base * (s.packOf > 1 ? s.packOf : 1);
}

/**
 * Price for comparing sizes: per 100 ml (ml, L), per 100 g (g, kg) or per piece.
 * {cents, per} or null. "Coke 290ml ₱20" → {cents: 690, per: '100 ml'}.
 */
export function unitPrice(priceCents, s) {
  if (!s || !(priceCents > 0)) return null;
  const v = sizeValue(s);
  if (!(v > 0) || v === Infinity) return null;
  if (s.unit === 'pcs') return { cents: Math.round(priceCents / v), per: 'pc' };
  const per = s.unit === 'ml' || s.unit === 'L' ? '100 ml' : '100 g';
  return { cents: Math.round((priceCents * 100) / v), per };
}
