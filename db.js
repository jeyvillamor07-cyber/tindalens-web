// Data layer: every read and write to Cloud Firestore. Stock changes run in
// transactions so the stock, the history and the batches always agree.
import {
  auth, db, createAccountAside, createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut,
  doc, collection, getDoc, getDocs, setDoc, updateDoc, onSnapshot, query, where, orderBy, limit,
  runTransaction, writeBatch,
} from './firebase.js';
import { weightedCost, fefo, addDays } from './logic.js';
import { TAXONOMY } from './categories.js';

export class AppError extends Error {}

/** The signed-in user and their store. */
export const ctx = { uid: null, email: '', name: '', role: null, storeId: null, storeName: '' };

const S = () => `stores/${ctx.storeId}`;
const col = (name) => collection(db, `${S()}/${name}`);
const ref = (name, id) => doc(db, `${S()}/${name}/${id}`);
const newId = (name) => doc(col(name)).id;
const by = () => ({ by: ctx.name || ctx.email, byUid: ctx.uid });

export function friendly(e) {
  if (e instanceof AppError) return e.message;
  const c = String(e?.code || e?.message || e);
  if (c.includes('email-already-in-use')) return 'This email already has an account.';
  if (c.includes('invalid-credential') || c.includes('wrong-password') || c.includes('user-not-found')) return 'Wrong email or password.';
  if (c.includes('expired-action-code') || c.includes('invalid-action-code')) return 'This reset link has expired or was already used. Ask for a new link below.';
  if (c.includes('weak-password')) return 'The password must have at least 6 characters.';
  if (c.includes('invalid-email')) return 'That email address is not valid.';
  if (c.includes('too-many-requests')) return 'Too many tries. Wait a minute and try again.';
  if (c.includes('network') || c.includes('unavailable')) return 'No internet connection. Please try again.';
  if (c.includes('permission-denied')) return 'You are not allowed to do this (check your role, or publish firestore.rules).';
  if (c.includes('api-key-not-valid') || c.includes('invalid-api-key')) return 'The Firebase apiKey in config.js is not valid. Copy it again from Firebase → Project settings.';
  if (c.includes('operation-not-allowed')) return 'Turn on Email/Password sign-in in Firebase Authentication.';
  return c.replace(/^Error:\s*/, '');
}

// ------------------------------------------------------------------ accounts

export async function signIn(email, password) {
  await signInWithEmailAndPassword(auth, email.trim(), password);
}

export const logOut = () => signOut(auth);

/** First use: creates the owner's account and the store. */
export async function createStore({ storeName, fullName, email, password }) {
  if (!storeName.trim() || !fullName.trim()) throw new AppError('Enter the store name and your full name.');
  const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
  const uid = cred.user.uid;
  const now = new Date();
  const b = writeBatch(db);
  b.set(doc(db, `stores/${uid}`), { name: storeName.trim(), ownerUid: uid, createdAt: now });
  b.set(doc(db, `stores/${uid}/members/${uid}`), { name: fullName.trim(), email: email.trim(), role: 'owner', active: true, createdAt: now });
  b.set(doc(db, `users/${uid}`), { storeId: uid });
  await b.commit();
  // Starter main and sub-categories (a second write: the rules check that the owner now exists).
  const c = writeBatch(db);
  for (const t of TAXONOMY) {
    c.set(doc(collection(db, `stores/${uid}/categories`)), { name: t.main, parent: '', active: true, preset: `/${t.main}` });
    for (const [sub] of t.subs) c.set(doc(collection(db, `stores/${uid}/categories`)), { name: sub, parent: t.main, active: true, preset: `${t.main}/${sub}` });
  }
  await c.commit();
}

/** Loads who the user is and which store they belong to. */
export async function loadContext(user) {
  const u = await getDoc(doc(db, `users/${user.uid}`));
  if (!u.exists()) throw new AppError('This account is not linked to a store. Ask the owner to add you.');
  const storeId = u.data().storeId;
  let m;
  try {
    m = await getDoc(doc(db, `stores/${storeId}/members/${user.uid}`));
  } catch (e) {
    // A deactivated member may no longer read the store (security rules).
    if (String(e?.code || e).includes('permission-denied')) throw new AppError('This account was deactivated by the owner.');
    throw e;
  }
  if (!m.exists() || m.data().active === false) throw new AppError('This account was deactivated by the owner.');
  const s = await getDoc(doc(db, `stores/${storeId}`));
  Object.assign(ctx, {
    uid: user.uid, email: user.email || '', name: m.data().name || user.email, role: m.data().role,
    storeId, storeName: s.exists() ? s.data().name : 'My store',
  });
}

/** Owner adds a manager or staff account (the owner stays signed in). */
export async function addMember({ name, email, password, role }) {
  if (ctx.role !== 'owner') throw new AppError('Only the owner can add users.');
  if (!name.trim()) throw new AppError('Enter the full name.');
  if (!['manager', 'staff'].includes(role)) throw new AppError('Choose Manager or Staff.');
  const uid = await createAccountAside(email.trim(), password);
  const b = writeBatch(db);
  b.set(doc(db, `users/${uid}`), { storeId: ctx.storeId });
  b.set(ref('members', uid), { name: name.trim(), email: email.trim(), role, active: true, createdAt: new Date() });
  await b.commit();
}

export async function setMember(uid, patch) {
  if (ctx.role !== 'owner') throw new AppError('Only the owner can change users.');
  if (uid === ctx.uid) throw new AppError('You cannot change your own owner account.');
  await updateDoc(ref('members', uid), patch);
}

export async function renameStore(name) {
  if (!name.trim()) throw new AppError('Enter the store name.');
  await updateDoc(doc(db, S()), { name: name.trim() });
  ctx.storeName = name.trim();
}

// ------------------------------------------------------------- live lists

/** Subscribes to the store's data; calls onData(key, rows). Returns an unsubscribe function. */
export function listen(onData, onError) {
  const since = addDays(new Date(), -60);
  const unsubs = [
    onSnapshot(col('products'), (s) => onData('products', s.docs.map((d) => ({ id: d.id, ...d.data() }))), onError),
    onSnapshot(col('categories'), (s) => onData('categories', s.docs.map((d) => ({ id: d.id, ...d.data() }))), onError),
    onSnapshot(col('suppliers'), (s) => onData('suppliers', s.docs.map((d) => ({ id: d.id, ...d.data() }))), onError),
    onSnapshot(query(col('lots'), where('remaining', '>', 0)), (s) => onData('lots', s.docs.map((d) => ({ id: d.id, ...d.data() }))), onError),
    onSnapshot(query(col('movements'), where('at', '>=', since), orderBy('at', 'desc'), limit(3000)),
      (s) => onData('movements', s.docs.map((d) => ({ id: d.id, ...d.data() }))), onError),
  ];
  if (ctx.role === 'owner') {
    unsubs.push(onSnapshot(col('members'), (s) => onData('members', s.docs.map((d) => ({ id: d.id, ...d.data() }))), onError));
  }
  return () => unsubs.forEach((u) => u());
}

/** Stock changes in a date range (for reports and older history). */
export async function movementsBetween(from, to) {
  const s = await getDocs(query(col('movements'), where('at', '>=', from), where('at', '<', to), orderBy('at', 'desc'), limit(10000)));
  return s.docs.map((d) => ({ id: d.id, ...d.data() }));
}

// ------------------------------------------------------------------ catalog

export async function saveProduct(p, { openingStock = 0, expiresOn = null } = {}) {
  const now = new Date();
  const fields = {
    name: p.name.trim(), barcode: (p.barcode || '').trim(), category: p.category || '', subcategory: p.subcategory || '',
    supplierId: p.supplierId || '', supplierName: p.supplierName || '',
    priceCents: p.priceCents, minStock: p.minStock, targetStock: p.targetStock, updatedAt: now,
    size: p.size || 0, unit: p.unit || '', packOf: p.packOf || 0,
  };
  if (p.id) {
    await updateDoc(ref('products', p.id), { ...fields, costCents: p.costCents });
    return p.id;
  }
  const id = newId('products');
  const b = writeBatch(db);
  b.set(ref('products', id), { ...fields, costCents: p.costCents, stock: openingStock, active: true, createdAt: now });
  if (openingStock > 0) {
    b.set(ref('movements', newId('movements')), {
      productId: id, productName: fields.name, type: 'opening', qty: openingStock, before: 0, after: openingStock,
      unitCostCents: p.costCents, priceCents: p.priceCents, note: 'Opening stock', at: now, ...by(),
    });
    if (expiresOn) {
      b.set(ref('lots', newId('lots')), {
        productId: id, productName: fields.name, remaining: openingStock, expiresOn, receivedAt: now, source: 'opening',
      });
    }
  }
  await b.commit();
  return id;
}

export const setProductActive = (id, active) => updateDoc(ref('products', id), { active, updatedAt: new Date() });

/** Runs many writes in batches of 400 (Firestore allows 500 a batch). */
async function batched(writes) {
  for (let i = 0; i < writes.length; i += 400) {
    const b = writeBatch(db);
    for (const w of writes.slice(i, i + 400)) w(b);
    await b.commit();
  }
}

/**
 * Saves a main category (parent '') or a sub-category (parent = its main's name).
 * A rename is copied to every product that uses the old name, so nothing is orphaned.
 * [products] is the current product list; [all] the current categories.
 */
export async function saveCategory(item, { products = [], all = [] } = {}) {
  const name = (item.name || '').trim(), parent = (item.parent || '').trim();
  if (!name) throw new AppError('Enter a name.');
  const old = item.id ? all.find((c) => c.id === item.id) : null;
  const writes = [];
  const fields = { name, parent };
  if (item.active != null) fields.active = item.active;
  if (old) writes.push((b) => b.update(ref('categories', old.id), fields));
  else writes.push((b) => b.set(ref('categories', newId('categories')), { ...fields, active: true }));
  if (old && (old.name !== name || (old.parent || '') !== parent)) {
    const now = new Date();
    if (!(old.parent || '')) {
      // A main category: its products and its sub-categories follow the new name.
      for (const p of products.filter((x) => x.category === old.name)) writes.push((b) => b.update(ref('products', p.id), { category: name, updatedAt: now }));
      for (const c of all.filter((x) => (x.parent || '') === old.name)) writes.push((b) => b.update(ref('categories', c.id), { parent: name }));
    } else {
      for (const p of products.filter((x) => x.category === (old.parent || '') && x.subcategory === old.name)) {
        writes.push((b) => b.update(ref('products', p.id), { category: parent, subcategory: name, updatedAt: now }));
      }
    }
  }
  await batched(writes);
}

/** Adds the suggested main and sub-categories that the store does not have yet. Returns how many. */
export async function addSuggestedCategories(all = [], only = null) {
  // "preset" remembers which suggested category a doc was made from, so a renamed one is not added again.
  const have = new Set(all.flatMap((c) => [`${c.parent || ''}/${c.name}`.toLowerCase(), String(c.preset || '').toLowerCase()]));
  const writes = [];
  for (const t of TAXONOMY) {
    if (only && ![...only].some((k) => k.startsWith(t.main + '/'))) continue;
    if (!have.has(`/${t.main}`.toLowerCase())) writes.push((b) => b.set(ref('categories', newId('categories')), { name: t.main, parent: '', active: true, preset: `/${t.main}` }));
    for (const [sub] of t.subs) {
      if (only && !only.has(`${t.main}/${sub}`)) continue;
      if (!have.has(`${t.main}/${sub}`.toLowerCase())) writes.push((b) => b.set(ref('categories', newId('categories')), { name: sub, parent: t.main, active: true, preset: `${t.main}/${sub}` }));
    }
  }
  await batched(writes);
  return writes.length;
}

/** Sets the size of many products at once: [{id, size, unit}]. */
export async function setProductSizes(list) {
  const now = new Date();
  await batched(list.map((x) => (b) => b.update(ref('products', x.id), { size: x.size, unit: x.unit, updatedAt: now })));
}

/** Sets the main and sub-category of many products at once: [{id, category, subcategory}]. */
export async function setProductCategories(list) {
  const now = new Date();
  await batched(list.map((x) => (b) => b.update(ref('products', x.id), { category: x.category, subcategory: x.subcategory || '', updatedAt: now })));
}

export async function saveNamed(kind, item) {
  const name = (item.name || '').trim();
  if (!name) throw new AppError('Enter a name.');
  const data = { ...item, name };
  delete data.id;
  if (item.id) await updateDoc(ref(kind, item.id), data);
  else await setDoc(ref(kind, newId(kind)), { ...data, active: true });
}

// -------------------------------------------------------------- stock moves

/**
 * Stock in from a purchase. lines: [{productId, qty, unitCostCents, expiresOn?}].
 * [clientRef] makes a double click save only once.
 */
export async function stockIn({ clientRef, supplierId = '', supplierName = '', refNo = '', date = new Date(), lines, note = '' }) {
  if (!lines.length) throw new AppError('Add at least one item.');
  for (const l of lines) {
    if (!(l.qty > 0)) throw new AppError('Every quantity must be greater than zero.');
    if (!(l.unitCostCents >= 0)) throw new AppError('Every unit cost must be a valid amount.');
  }
  const purchaseRef = ref('purchases', clientRef);
  return runTransaction(db, async (tx) => {
    if ((await tx.get(purchaseRef)).exists()) return { duplicate: true };
    const ids = [...new Set(lines.map((l) => l.productId))];
    const snaps = {};
    for (const id of ids) {
      const s = await tx.get(ref('products', id));
      if (!s.exists()) throw new AppError('A product in this list no longer exists.');
      snaps[id] = { ...s.data() };
    }
    let total = 0;
    const out = [];
    for (const l of lines) {
      const p = snaps[l.productId];
      const before = p.stock || 0;
      p.costCents = weightedCost(before, p.costCents || 0, l.qty, l.unitCostCents);
      p.stock = before + l.qty;
      total += l.qty * l.unitCostCents;
      out.push({ productId: l.productId, name: p.name, qty: l.qty, unitCostCents: l.unitCostCents, expiresOn: l.expiresOn || null });
      tx.set(ref('movements', newId('movements')), {
        productId: l.productId, productName: p.name, type: 'purchase', qty: l.qty, before, after: p.stock,
        unitCostCents: l.unitCostCents, priceCents: p.priceCents || 0, note: note || (refNo ? `Ref ${refNo}` : ''),
        refId: clientRef, at: date, ...by(),
      });
      if (l.expiresOn) {
        tx.set(ref('lots', newId('lots')), {
          productId: l.productId, productName: p.name, remaining: l.qty, expiresOn: l.expiresOn, receivedAt: date, source: clientRef,
        });
      }
    }
    for (const id of ids) {
      tx.update(ref('products', id), { stock: snaps[id].stock, costCents: snaps[id].costCents, updatedAt: new Date() });
    }
    tx.set(purchaseRef, { supplierId, supplierName, refNo, lines: out, totalCents: total, at: date, note, ...by() });
    return { duplicate: false, total };
  });
}

/** Sold, damaged, expired or used. Batches that expire first are used first. */
export async function stockOut({ productId, reason, qty, note = '' }) {
  if (!['sale', 'damaged', 'expired', 'used'].includes(reason)) throw new AppError('Choose a reason.');
  if (!(qty > 0)) throw new AppError('Quantity must be greater than zero.');
  if (reason === 'used' && !note.trim()) throw new AppError('Please enter a reason for "Used / other".');
  const lotDocs = (await getDocs(query(col('lots'), where('productId', '==', productId))))
    .docs.map((d) => ({ id: d.id, ...d.data() }));
  return runTransaction(db, async (tx) => {
    const ps = await tx.get(ref('products', productId));
    if (!ps.exists()) throw new AppError('This product no longer exists.');
    const p = ps.data();
    if (p.active === false) throw new AppError('This product is archived.');
    const before = p.stock || 0;
    if (qty > before) throw new AppError(`Only ${before} in stock.`);
    const fresh = [];
    for (const l of lotDocs) {
      const s = await tx.get(ref('lots', l.id));
      if (s.exists()) fresh.push({ id: l.id, ...s.data() });
    }
    const now = new Date();
    tx.update(ref('products', productId), { stock: before - qty, updatedAt: now });
    for (const a of fefo(fresh, qty)) {
      const lot = fresh.find((x) => x.id === a.id);
      tx.update(ref('lots', a.id), { remaining: lot.remaining - a.take });
    }
    tx.set(ref('movements', newId('movements')), {
      productId, productName: p.name, type: reason, qty: -qty, before, after: before - qty,
      unitCostCents: p.costCents || 0, priceCents: p.priceCents || 0, note: note.trim(), at: now, ...by(),
    });
    return before - qty;
  });
}

/** Sets the stock to a counted number (a correction). */
export async function countStock({ productId, counted, note }) {
  if (!(counted >= 0)) throw new AppError('Enter the real count (0 or more).');
  if (!note || !note.trim()) throw new AppError('Please enter a reason for the correction.');
  return runTransaction(db, async (tx) => {
    const ps = await tx.get(ref('products', productId));
    if (!ps.exists()) throw new AppError('This product no longer exists.');
    const p = ps.data();
    const before = p.stock || 0;
    const diff = counted - before;
    if (diff === 0) return 0;
    const now = new Date();
    tx.update(ref('products', productId), { stock: counted, updatedAt: now });
    tx.set(ref('movements', newId('movements')), {
      productId, productName: p.name, type: diff > 0 ? 'adjust_in' : 'adjust_out', qty: diff, before, after: counted,
      unitCostCents: p.costCents || 0, priceCents: p.priceCents || 0, note: note.trim(), at: now, ...by(),
    });
    return diff;
  });
}

/** Removes what is left of an expired batch from stock. */
export async function expireLot(lot) {
  return runTransaction(db, async (tx) => {
    const ls = await tx.get(ref('lots', lot.id));
    const ps = await tx.get(ref('products', lot.productId));
    if (!ls.exists() || !ps.exists()) throw new AppError('This batch no longer exists.');
    const remaining = ls.data().remaining || 0;
    const p = ps.data();
    const before = p.stock || 0;
    const qty = Math.min(remaining, before);
    const now = new Date();
    tx.update(ref('lots', lot.id), { remaining: 0 });
    if (qty > 0) {
      tx.update(ref('products', lot.productId), { stock: before - qty, updatedAt: now });
      tx.set(ref('movements', newId('movements')), {
        productId: lot.productId, productName: p.name, type: 'expired', qty: -qty, before, after: before - qty,
        unitCostCents: p.costCents || 0, priceCents: p.priceCents || 0, note: 'Batch marked expired', at: now, ...by(),
      });
    }
    return qty;
  });
}

// ------------------------------------------------------------ sample data

/**
 * Fills an empty store with realistic demo data (suppliers, 40 products, 35 days of
 * deliveries, sales and write-offs, expiry batches). Owner or manager only.
 * The rules keep history forever, so this is meant for a demo store.
 */
export async function loadSampleStore(onProgress = () => {}) {
  const { buildSampleStore } = await import('./sample.js');
  return writeSample(buildSampleStore(newId), onProgress);
}

/**
 * Adds only the sample products that the store does not have yet (by name), with their
 * deliveries, sales and batches, so every category has some data. Existing products,
 * stock and history are not touched. Suppliers with the same name are reused.
 */
export async function loadSampleTopUp({ products = [], suppliers = [], categories = [] } = {}, onProgress = () => {}) {
  const { buildSampleStore } = await import('./sample.js');
  const s = buildSampleStore(newId);
  const have = new Set(products.map((p) => String(p.name).trim().toLowerCase()));
  const add = s.products.filter((p) => !have.has(p.name.toLowerCase()));
  if (!add.length) return { products: 0, movements: 0, purchases: 0 };
  const ids = new Set(add.map((p) => p.id));
  const sup = {};
  for (const x of s.suppliers) {
    const e = suppliers.find((y) => y.name.trim().toLowerCase() === x.name.toLowerCase());
    sup[x.id] = e ? { id: e.id, name: e.name, isNew: false } : { id: x.id, name: x.name, isNew: true };
  }
  const usedSup = new Set(add.map((p) => p.supplierId));
  const part = {
    suppliers: s.suppliers.filter((x) => sup[x.id].isNew && usedSup.has(x.id)),
    products: add.map((p) => ({ ...p, supplierId: sup[p.supplierId].id, supplierName: sup[p.supplierId].name })),
    purchases: s.purchases.map((x) => {
      const lines = x.lines.filter((l) => ids.has(l.productId));
      return lines.length ? { ...x, supplierId: sup[x.supplierId].id, supplierName: sup[x.supplierId].name, lines,
        totalCents: lines.reduce((t, l) => t + l.qty * l.unitCostCents, 0) } : null;
    }).filter(Boolean),
    movements: s.movements.filter((m) => ids.has(m.productId)),
    lots: s.lots.filter((l) => ids.has(l.productId)),
  };
  // Make sure the main and sub-categories of the new products exist.
  await addSuggestedCategories(categories, new Set(add.filter((p) => p.subcategory).map((p) => `${p.category}/${p.subcategory}`)));
  return writeSample(part, onProgress);
}

async function writeSample(s, onProgress) {
  const now = new Date();
  const writes = [];
  for (const x of s.suppliers) { const { id, key, weekday, ...f } = x; writes.push([ref('suppliers', id), { ...f, active: true }]); }
  for (const x of s.products) { const { id, rate, shelf, ending, sk, ...f } = x; writes.push([ref('products', id), { ...f, active: true, createdAt: now, updatedAt: now }]); }
  for (const x of s.purchases) { const { id, ...f } = x; writes.push([ref('purchases', id), { ...f, ...by() }]); }
  for (const m of s.movements) writes.push([ref('movements', newId('movements')), { ...m, ...by() }]);
  for (const l of s.lots) writes.push([ref('lots', newId('lots')), l]);
  for (let i = 0; i < writes.length; i += 400) {
    const b = writeBatch(db);
    for (const [r, f] of writes.slice(i, i + 400)) b.set(r, f);
    await b.commit();
    onProgress(Math.min(writes.length, i + 400), writes.length);
  }
  return { products: s.products.length, movements: s.movements.length, purchases: s.purchases.length };
}
