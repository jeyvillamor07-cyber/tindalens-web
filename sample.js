// Sample store data for demos: realistic Philippine convenience-store products and
// 35 days of deliveries, sales and write-offs. Pure function: no Firebase here.
import { addDays, startOfDay, parseSize } from './logic.js';
import { suggestCategory } from './categories.js';

const SUPPLIERS = [
  { key: 'coke', name: 'Coca-Cola Beverages PH', contact: 'Mark Reyes', phone: '0917 555 0101', weekday: 1 },
  { key: 'mondelez', name: 'Puregold Wholesale', contact: 'Ana Cruz', phone: '0918 555 0202', weekday: 2 },
  { key: 'mega', name: 'Mega Distribution Cebu', contact: 'Joel Tan', phone: '0919 555 0303', weekday: 4 },
  { key: 'nestle', name: 'Nestlé Philippines', contact: 'Liza Santos', phone: '0920 555 0404', weekday: 3 },
  { key: 'unilever', name: 'Unilever-RFM Supply', contact: 'Ben Lim', phone: '0921 555 0505', weekday: 5 },
  { key: 'smb', name: 'San Miguel Brewery & Ginebra Dealer', contact: 'Rico Dela Cruz', phone: '0922 555 0606', weekday: 6 },
  { key: 'grocer', name: 'Cebu Rice & Grocery Supply', contact: 'Nena Ybanez', phone: '0923 555 0707', weekday: 2 },
];

// name, barcode, category, supplier, cost, price (centavos), min, target, units per day, shelf-life days (0 = none), ending
// ending: 'ok' | 'low' | 'out' decides whether deliveries stop near the end.
const PRODUCTS = [
  ['Coca-Cola 1.5L', '4801981116126', 'Beverages', 'coke', 6200, 7500, 6, 24, 2.4, 0, 'ok'],
  ['Coca-Cola Mismo 290ml', '4801981118229', 'Beverages', 'coke', 1550, 2000, 12, 48, 5.5, 0, 'ok'],
  ['Sprite 1.5L', '4801981116133', 'Beverages', 'coke', 6000, 7300, 6, 18, 1.3, 0, 'low'],
  ['Royal Tru-Orange 1.5L', '4801981116140', 'Beverages', 'coke', 6000, 7300, 4, 12, 0.6, 0, 'ok'],
  ["Wilkins Distilled Water 500ml", '4801981120017', 'Beverages', 'coke', 1100, 1500, 24, 72, 6.5, 0, 'ok'],
  ['C2 Green Tea Apple 500ml', '4800016644306', 'Beverages', 'mega', 2200, 2800, 12, 36, 3.2, 0, 'ok'],
  ['Gatorade Blue Bolt 500ml', '4800110000183', 'Beverages', 'mega', 3600, 4500, 6, 18, 1.1, 0, 'out'],
  ['Red Bull 250ml', '8850228000165', 'Beverages', 'mega', 3500, 4300, 6, 24, 1.4, 0, 'ok'],
  ['Lucky Me Pancit Canton Original 60g', '4807770270017', 'Noodles', 'mega', 1450, 1700, 20, 80, 7.5, 0, 'ok'],
  ['Lucky Me Pancit Canton Chilimansi 60g', '4807770270055', 'Noodles', 'mega', 1450, 1700, 20, 60, 5.2, 0, 'low'],
  ['Lucky Me Beef Mami 55g', '4807770270208', 'Noodles', 'mega', 950, 1200, 20, 60, 3.6, 0, 'ok'],
  ['Nissin Cup Noodles Beef 60g', '4800016000416', 'Noodles', 'mega', 1950, 2400, 12, 36, 2.2, 0, 'ok'],
  ['Payless Xtra Big Pancit Canton', '4800016022456', 'Noodles', 'mega', 1600, 1900, 12, 36, 1.8, 0, 'out'],
  ['Piattos Cheese 85g', '4800016551215', 'Snacks', 'mondelez', 3400, 4000, 10, 30, 2.1, 0, 'ok'],
  ['Nova Country Cheddar 78g', '4800016551222', 'Snacks', 'mondelez', 3200, 3800, 10, 30, 1.7, 0, 'ok'],
  ['Oishi Prawn Crackers 60g', '4800194110013', 'Snacks', 'mondelez', 1300, 1600, 12, 36, 2.6, 0, 'ok'],
  ['SkyFlakes Crackers 10 x 25g', '4800092110016', 'Snacks', 'mondelez', 4200, 5000, 8, 24, 1.2, 60, 'ok'],
  ['Rebisco Sandwich Cracker 10s', '4800013110019', 'Snacks', 'mondelez', 5200, 6200, 6, 18, 0.9, 60, 'low'],
  ['Choc Nut 24 pcs', '4800051110018', 'Snacks', 'mondelez', 6800, 8200, 4, 12, 0.5, 0, 'ok'],
  ['Gardenia Classic White Bread 600g', '4800888100016', 'Snacks', 'mondelez', 7200, 8500, 4, 12, 2.3, 6, 'ok'],
  ['Century Tuna Flakes in Oil 155g', '4800249100013', 'Canned goods', 'mega', 3300, 3900, 12, 36, 2.0, 0, 'ok'],
  ['Argentina Corned Beef 150g', '4800110100017', 'Canned goods', 'mega', 3800, 4500, 10, 30, 1.6, 0, 'ok'],
  ['555 Sardines Tomato Sauce 155g', '4800249200010', 'Canned goods', 'mega', 2100, 2500, 12, 36, 2.4, 0, 'low'],
  ['Ligo Sardines Red 155g', '4800110200014', 'Canned goods', 'mega', 2200, 2600, 10, 30, 1.3, 0, 'ok'],
  ['Purefoods Vienna Sausage 130g', '4800110300011', 'Canned goods', 'mega', 3500, 4200, 6, 18, 0.7, 0, 'ok'],
  ['Bear Brand Swak 33g', '4800361380018', 'Milk & coffee', 'nestle', 1000, 1200, 24, 72, 5.8, 45, 'ok'],
  ['Nescafé 3in1 Original 28g', '4800361000017', 'Milk & coffee', 'nestle', 650, 800, 30, 100, 9.5, 0, 'ok'],
  ['Kopiko Brown Coffee 27.5g', '8996001410011', 'Milk & coffee', 'nestle', 700, 900, 30, 90, 6.0, 0, 'ok'],
  ['Milo Sachet 22g', '4800361370019', 'Milk & coffee', 'nestle', 900, 1100, 24, 72, 3.4, 0, 'ok'],
  ['Alaska Evaporada 370ml', '4800092370017', 'Milk & coffee', 'nestle', 3600, 4300, 6, 18, 1.0, 30, 'ok'],
  ['Datu Puti Vinegar 385ml', '4800047820017', 'Condiments', 'mega', 1700, 2100, 6, 18, 0.7, 0, 'ok'],
  ['Silver Swan Soy Sauce 385ml', '4800047830016', 'Condiments', 'mega', 1900, 2300, 6, 18, 0.6, 0, 'ok'],
  ['UFC Banana Catsup 320g', '4800047840015', 'Condiments', 'mega', 3100, 3700, 4, 12, 0.4, 0, 'ok'],
  ['Magic Sarap 8g', '4800361390017', 'Condiments', 'nestle', 400, 500, 30, 100, 4.2, 0, 'ok'],
  ['Safeguard Pure White 85g', '4902430400017', 'Personal care', 'unilever', 4300, 5200, 6, 18, 0.6, 0, 'ok'],
  ['Colgate Great Regular 50ml', '8850006320017', 'Personal care', 'unilever', 3900, 4700, 6, 18, 0.5, 0, 'ok'],
  ['Palmolive Shampoo Sachet 15ml', '8850006330016', 'Personal care', 'unilever', 600, 800, 24, 72, 3.0, 0, 'ok'],
  ['Joy Dishwashing Liquid 250ml', '4800888200013', 'Household', 'unilever', 4100, 4900, 6, 18, 0.5, 0, 'ok'],
  ['Surf Powder Detergent 65g', '4800888300010', 'Household', 'unilever', 750, 1000, 24, 72, 3.1, 0, 'ok'],
  ['Zonrox Bleach 250ml', '4800888400017', 'Household', 'unilever', 2300, 2800, 6, 18, 0.5, 0, 'ok'],
  // More products so every main and sub-category has some data.
  ['Coca-Cola 1L', '4801981116102', 'Beverages', 'coke', 4800, 5800, 6, 18, 1.0, 0, 'ok'],
  ['Mountain Dew 290ml', '4801981118243', 'Beverages', 'coke', 1500, 2000, 12, 36, 2.0, 0, 'ok'],
  ['Zesto Orange Juice 200ml', '4800016661204', 'Beverages', 'mega', 900, 1200, 12, 48, 2.8, 0, 'ok'],
  ['Absolute Distilled Water 1L', '4800016700019', 'Beverages', 'coke', 1800, 2500, 12, 36, 2.2, 0, 'ok'],
  ['Cobra Energy Drink 350ml', '4801981119004', 'Beverages', 'coke', 2300, 2800, 6, 24, 1.5, 0, 'ok'],
  ['Red Horse Beer 500ml', '4800049721015', 'Alcoholic drinks', 'smb', 6000, 7000, 12, 48, 3.5, 0, 'ok'],
  ['Red Horse Beer 1L', '4800049721107', 'Alcoholic drinks', 'smb', 10500, 12500, 6, 24, 1.8, 0, 'ok'],
  ['San Miguel Pale Pilsen 320ml', '4800049720018', 'Alcoholic drinks', 'smb', 4500, 5500, 12, 48, 2.6, 0, 'low'],
  ['Ginebra San Miguel 350ml', '4800049730017', 'Alcoholic drinks', 'smb', 5800, 7000, 6, 24, 1.6, 0, 'ok'],
  ['Ginebra San Miguel 700ml', '4800049730079', 'Alcoholic drinks', 'smb', 10800, 12800, 4, 12, 0.6, 0, 'ok'],
  ['Tanduay Rhum 5 Years 375ml', '4800058100014', 'Alcoholic drinks', 'smb', 6800, 8000, 4, 12, 0.7, 0, 'ok'],
  ['Emperador Light 1L', '4800036900016', 'Alcoholic drinks', 'smb', 15000, 17500, 4, 12, 0.5, 0, 'ok'],
  ['Alfonso Light 700ml', '8410702500012', 'Alcoholic drinks', 'smb', 28000, 32000, 2, 6, 0.15, 0, 'ok'],
  ['Tanduay Ice 330ml', '4800058200011', 'Alcoholic drinks', 'smb', 4000, 5000, 6, 24, 1.1, 0, 'out'],
  ['Novellino Rosso Wine 750ml', '4800888600013', 'Alcoholic drinks', 'smb', 26000, 30000, 2, 6, 0.1, 0, 'ok'],
  ['Dutch Mill Strawberry 180ml', '8851717030014', 'Milk & coffee', 'nestle', 1500, 1900, 12, 36, 1.8, 14, 'ok'],
  ['Alaska Fresh Milk 1L', '4800092410010', 'Milk & coffee', 'nestle', 9000, 10500, 4, 12, 0.5, 10, 'ok'],
  ['Royal Spaghetti 1kg', '4800016111112', 'Noodles', 'mega', 8800, 10500, 4, 12, 0.5, 0, 'ok'],
  ['Excellent Bihon 227g', '4800016222221', 'Noodles', 'mega', 2700, 3300, 6, 18, 0.8, 0, 'ok'],
  ['Del Monte Fruit Cocktail 432g', '4800024560014', 'Canned goods', 'mega', 6500, 7800, 4, 12, 0.3, 0, 'ok'],
  ['Hunts Pork and Beans 230g', '4800024570013', 'Canned goods', 'mega', 2300, 2800, 6, 18, 0.7, 0, 'ok'],
  ['Minola Cooking Oil 1L', '4800047110019', 'Condiments', 'grocer', 11000, 12800, 4, 12, 0.6, 0, 'ok'],
  ['Baguio Cooking Oil 500ml', '4800047120018', 'Condiments', 'grocer', 6000, 7200, 4, 12, 0.7, 0, 'low'],
  ['Rufina Patis 350ml', '4800047130017', 'Condiments', 'mega', 2800, 3400, 4, 12, 0.4, 0, 'ok'],
  ['Barrio Fiesta Bagoong 250g', '4800047140016', 'Condiments', 'mega', 5800, 6900, 2, 8, 0.2, 0, 'ok'],
  ['Dinorado Rice 1kg', '4800000100014', 'Rice & dry goods', 'grocer', 5600, 6500, 10, 40, 4.0, 0, 'ok'],
  ['Sinandomeng Rice 1kg', '4800000100021', 'Rice & dry goods', 'grocer', 4800, 5500, 10, 40, 5.0, 0, 'ok'],
  ['Washed Sugar 1kg', '4800000200011', 'Rice & dry goods', 'grocer', 7800, 9000, 4, 16, 1.2, 0, 'ok'],
  ['Iodized Salt 500g', '4800000200028', 'Rice & dry goods', 'grocer', 1500, 2000, 4, 12, 0.5, 0, 'ok'],
  ['Maya All Purpose Flour 400g', '4800000300018', 'Rice & dry goods', 'grocer', 3500, 4200, 2, 8, 0.2, 0, 'ok'],
  ['Fresh Eggs Medium 12 pcs', '4800000400015', 'Rice & dry goods', 'grocer', 9000, 10800, 4, 16, 1.4, 14, 'ok'],
  ['Rexona Deodorant Sachet 3g', '8850006340015', 'Personal care', 'unilever', 1000, 1300, 12, 36, 1.0, 0, 'ok'],
  ['Whisper Sanitary Napkin 8 pcs', '4902430500014', 'Personal care', 'unilever', 3800, 4500, 4, 12, 0.5, 0, 'ok'],
  ['Sunsilk Shampoo Sachet 12ml', '8850006350014', 'Personal care', 'unilever', 650, 900, 24, 72, 2.5, 0, 'ok'],
  ['Baygon Insect Spray 300ml', '4800888500016', 'Household', 'unilever', 19500, 22500, 2, 6, 0.15, 0, 'ok'],
  ['Sanicare Tissue 2 Ply 4 pcs', '4800888510015', 'Household', 'unilever', 1500, 2000, 6, 24, 0.9, 0, 'ok'],
  ['Eveready Battery AA 2 pcs', '4800888520014', 'Household', 'unilever', 4000, 5000, 4, 12, 0.3, 0, 'ok'],
  ['Tender Juicy Hotdog 500g', '4800110400018', 'Frozen & chilled', 'mega', 9500, 11500, 4, 12, 0.8, 30, 'ok'],
  ['Selecta Ice Cream Cookies and Cream 750ml', '4800110500015', 'Frozen & chilled', 'mega', 14500, 17500, 2, 6, 0.3, 60, 'ok'],
  ['Tube Ice 2kg', '4800110600012', 'Frozen & chilled', 'grocer', 2500, 3500, 4, 16, 1.5, 0, 'ok'],
  ['EQ Dry Diaper Medium 4 pcs', '4800888700010', 'Baby care', 'unilever', 3600, 4500, 6, 18, 0.9, 0, 'ok'],
  ['Uni-Love Baby Wipes 30 pcs', '4800888710019', 'Baby care', 'unilever', 4900, 5900, 2, 8, 0.25, 0, 'ok'],
];

function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}


/** Main and sub-category for a sample product: the suggestion, else its listed main. */
function pickCategory(name, main) {
  const g = suggestCategory(name);
  const z = parseSize(name);
  return { ...(g ? { category: g.main, subcategory: g.sub } : { category: main, subcategory: '' }), size: z?.size ?? 0, unit: z?.unit ?? '', packOf: z?.packOf ?? 0 };
}

/** Builds suppliers, products, purchases, movements and lots. Ids are made by [newId]. */
export function buildSampleStore(newId, now = new Date(), days = 35) {
  const rand = rng(20261203);
  const start = startOfDay(addDays(now, -days));
  const suppliers = SUPPLIERS.map((s) => ({ ...s, id: newId('suppliers') }));
  const sup = Object.fromEntries(suppliers.map((s) => [s.key, s]));
  const products = PRODUCTS.map(([name, barcode, category, sk, cost, price, min, target, rate, shelf, ending]) => ({
    id: newId('products'), name, barcode, ...pickCategory(name, category), supplierId: sup[sk].id, supplierName: sup[sk].name,
    costCents: cost, priceCents: price, minStock: min, targetStock: target, rate, shelf, ending, sk,
    stock: Math.round(target * (0.55 + rand() * 0.4)),
  }));
  const movements = [], purchases = [], lots = [];
  const at = (day, hour, min = 0) => { const d = addDays(start, day); d.setHours(hour, min, 0, 0); return d; };
  const lastLot = {};
  // Opening stock on day 0.
  for (const p of products) {
    movements.push({ productId: p.id, productName: p.name, type: 'opening', qty: p.stock, before: 0, after: p.stock,
      unitCostCents: p.costCents, priceCents: p.priceCents, note: 'Sample data: opening stock', at: at(0, 7) });
  }
  for (let day = 1; day <= days; day++) {
    const date = addDays(start, day);
    const isToday = day === days;
    // Deliveries in the morning, on each supplier's day.
    for (const s of suppliers) {
      if (date.getDay() !== s.weekday || isToday) continue;
      const lines = [];
      for (const p of products.filter((x) => x.sk === s.key)) {
        if (p.ending !== 'ok' && day > days - 12) continue;
        if (p.stock > p.minStock + p.rate * 7) continue;
        const qty = Math.max(p.targetStock - p.stock, Math.ceil(p.rate * 14 - p.stock));
        if (qty <= 0) continue;
        const exp = p.shelf ? addDays(date, p.shelf) : null;
        lines.push({ productId: p.id, name: p.name, qty, unitCostCents: p.costCents, expiresOn: exp });
      }
      if (!lines.length) continue;
      const pid = newId('purchases');
      const when = at(day, 8, 30);
      purchases.push({ id: pid, supplierId: s.id, supplierName: s.name, refNo: `SI-${String(1000 + purchases.length * 7).padStart(5, '0')}`,
        lines, totalCents: lines.reduce((t, l) => t + l.qty * l.unitCostCents, 0), at: when, note: 'Sample data' });
      for (const l of lines) {
        const p = products.find((x) => x.id === l.productId);
        movements.push({ productId: p.id, productName: p.name, type: 'purchase', qty: l.qty, before: p.stock, after: p.stock + l.qty,
          unitCostCents: p.costCents, priceCents: p.priceCents, note: '', refId: pid, at: when });
        p.stock += l.qty;
        if (l.expiresOn) lastLot[p.id] = { qty: l.qty, expiresOn: l.expiresOn, receivedAt: when, source: pid };
      }
    }
    // Sales through the day (one record per product per day), more on weekends and paydays.
    const wk = [1.3, 0.9, 0.9, 1.0, 1.0, 1.25, 1.45][date.getDay()];
    const payday = date.getDate() === 15 || date.getDate() === 30 ? 1.3 : 1;
    for (const p of products) {
      if (p.stock <= 0) continue;
      let qty = Math.round(p.rate * wk * payday * (0.45 + rand() * 1.1) * (isToday ? Math.min(1, now.getHours() / 20) : 1));
      qty = Math.min(qty, p.stock);
      if (qty <= 0) continue;
      const hour = isToday ? Math.max(7, Math.min(now.getHours() - 1, 7 + Math.floor(rand() * 12))) : 7 + Math.floor(rand() * 14);
      movements.push({ productId: p.id, productName: p.name, type: 'sale', qty: -qty, before: p.stock, after: p.stock - qty,
        unitCostCents: p.costCents, priceCents: p.priceCents, note: '', at: at(day, hour, Math.floor(rand() * 60)) });
      p.stock -= qty;
    }
    // A few write-offs.
    if (day % 9 === 4) {
      const p = products[Math.floor(rand() * products.length)];
      if (p.stock > 1) {
        const type = rand() < 0.5 ? 'damaged' : 'used';
        movements.push({ productId: p.id, productName: p.name, type, qty: -1, before: p.stock, after: p.stock - 1,
          unitCostCents: p.costCents, priceCents: p.priceCents, note: type === 'used' ? 'Store use (sample)' : 'Dented can (sample)', at: at(day, 18) });
        p.stock -= 1;
      }
    }
  }
  // Batches with an expiry date: what is left of the latest delivery. Two are made to expire soon.
  let soon = 0;
  for (const p of products) {
    const l = lastLot[p.id];
    if (!l || p.stock <= 0) continue;
    let expiresOn = l.expiresOn;
    if (soon < 2 && p.shelf >= 30) { expiresOn = addDays(startOfDay(now), soon === 0 ? 3 : 6); soon++; }
    lots.push({ productId: p.id, productName: p.name, remaining: Math.min(p.stock, l.qty), expiresOn, receivedAt: l.receivedAt, source: l.source });
  }
  return {
    suppliers: suppliers.map(({ key, weekday, id, ...s }) => ({ id, ...s, notes: `Delivers every ${['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][weekday]}`, active: true })),
    products: products.map(({ rate, shelf, ending, sk, ...p }) => p),
    purchases, movements, lots,
  };
}
