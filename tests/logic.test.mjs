// Run with:  node tests/logic.test.mjs
import assert from 'node:assert/strict';
import {
  parseMoney, parseQty, weightedCost, fefo, sold30ByProduct, soldPerDay, planRestock, summarize, toCsv,
  validateProduct, searchProducts, stockState, peso,
} from '../logic.js';

assert.equal(parseMoney('12.5'), 1250);
assert.equal(parseMoney('₱1,234.56'), 123456);
assert.equal(parseMoney('1.234'), null);
assert.equal(parseMoney('-5'), null);
assert.equal(parseQty('0'), null);
assert.equal(parseQty('0', { allowZero: true }), 0);
assert.equal(parseQty('2.5'), null);

assert.equal(weightedCost(10, 1000, 10, 1200), 1100);
assert.equal(weightedCost(0, 0, 24, 6200), 6200);
assert.equal(weightedCost(-3, 500, 5, 700), 700);

const lots = [{ id: 'b', remaining: 5, expiresOn: new Date(2026, 11, 20) }, { id: 'a', remaining: 4, expiresOn: new Date(2026, 11, 3) }];
assert.deepEqual(fefo(lots, 6), [{ id: 'a', take: 4 }, { id: 'b', take: 2 }]);

const now = new Date(2026, 11, 1, 12);
const mv = [
  { type: 'sale', productId: 'p1', qty: -10, priceCents: 1700, unitCostCents: 1450, at: new Date(2026, 10, 20), productName: 'Pancit' },
  { type: 'sale', productId: 'p1', qty: -2, priceCents: 1700, unitCostCents: 1450, at: new Date(2026, 11, 1, 9), productName: 'Pancit' },
  { type: 'sale', productId: 'p1', qty: -99, at: new Date(2026, 9, 1), productName: 'Pancit' },
  { type: 'purchase', productId: 'p1', qty: 24, unitCostCents: 1400, at: new Date(2026, 10, 25), productName: 'Pancit' },
  { type: 'damaged', productId: 'p2', qty: -3, unitCostCents: 500, at: new Date(2026, 10, 25), productName: 'Eggs' },
];
assert.deepEqual(sold30ByProduct(mv, now), { p1: 12 });
const days = soldPerDay(mv, 14, now);
assert.equal(days[13].units, 2);
assert.equal(days[13].cents, 3400);

const plan = planRestock([
  { id: 'p1', name: 'Pancit', stock: 6, minStock: 20, targetStock: 80, costCents: 1450 },
  { id: 'p2', name: 'Coke', stock: 0, minStock: 6, targetStock: 24, costCents: 6200 },
  { id: 'p3', name: 'Salt', stock: 30, minStock: 5, targetStock: 20, costCents: 1500 },
], { p1: 120, p2: 36, p3: 3 });
assert.deepEqual(plan.items.map((i) => [i.p.name, i.buy]), [['Coke', 24], ['Pancit', 74]]);
const tight = planRestock([{ id: 'p2', name: 'Coke', stock: 0, minStock: 6, targetStock: 24, costCents: 6200 }], { p2: 36 }, 50000);
assert.ok(tight.total <= 50000);
assert.equal(tight.short, 1);

const s = summarize(mv.slice(0, 2).concat(mv.slice(3)));
assert.equal(s.salesUnits, 12);
assert.equal(s.revenue, 20400);
assert.equal(s.profit, 12 * 250);
assert.equal(s.purchaseCost, 24 * 1400);
assert.equal(s.writeOffCost, 1500);

assert.equal(toCsv([['a,b', 'x"y'], [1, 2]]), '"a,b","x""y"\r\n1,2');
const others = [{ id: '1', name: 'Coke 1.5L', barcode: '480001' }];
assert.match(validateProduct({ name: 'coke 1.5l', priceCents: 1, costCents: 1, minStock: 1, targetStock: 2 }, others), /already exists/);
assert.match(validateProduct({ name: 'Sprite', barcode: '480001', priceCents: 1, costCents: 1, minStock: 1, targetStock: 2 }, others), /Barcode/);
assert.match(validateProduct({ name: 'Sprite', priceCents: 1, costCents: 1, minStock: 5, targetStock: 2 }, others), /Target/);
assert.equal(validateProduct({ name: 'Sprite', priceCents: 1, costCents: 1, minStock: 1, targetStock: 2 }, others), null);
assert.equal(searchProducts(others, '480001')[0].name, 'Coke 1.5L');
assert.equal(stockState({ stock: 0, minStock: 5 }), 'out');
assert.equal(peso(123456), '₱1,234.56');
console.log('All logic tests passed.');
