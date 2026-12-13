import { auth, configured, onAuthStateChanged, sendPasswordResetEmail, verifyPasswordResetCode, confirmPasswordReset } from './firebase.js';
import {
  ctx, friendly, AppError, signIn, logOut, createStore, loadContext, addMember, setMember, renameStore, listen,
  movementsBetween, saveProduct, setProductActive, saveNamed, stockIn, stockOut, countStock, expireLot, loadSampleStore, loadSampleTopUp,
  saveCategory, addSuggestedCategories, setProductCategories,
} from './db.js';
import { suggestCategory, categoryLabel, TAXONOMY, isAdultOnly } from './categories.js';
import {
  peso, esc, parseMoney, centsToInput, parseQty, toDate, when, dateOnly, isoDate, addDays, startOfDay, stockState,
  MOVEMENT_LABELS, OUT_REASONS, sold30ByProduct, soldPerDay, planRestock, summarize, toCsv, validateProduct,
  searchProducts, ROLE_LABELS, canManage, SIZE_UNITS, parseSize, sizeOf, formatSize, sizeValue, unitPrice,
} from './logic.js';

const $ = (id) => document.getElementById(id);

// ---- main and sub-categories: a category doc with parent '' is a main one,
// with parent = a main's name it is a sub-category of that main.
const mainCats = () => data.categories.filter((c) => !(c.parent || '') && c.active !== false).sort((a, b) => a.name.localeCompare(b.name));
const subCats = (main) => data.categories.filter((c) => (c.parent || '') === main && c.active !== false).sort((a, b) => a.name.localeCompare(b.name));
/** <option>s for a category filter: "Main (all)" then its subs, value "main" or "main/sub". */
function categoryOptions(selected, { products = data.products } = {}) {
  const mains = new Set([...mainCats().map((c) => c.name), ...products.map((p) => p.category).filter(Boolean)]);
  return [...mains].sort().map((m) => {
    const subs = new Set([...subCats(m).map((c) => c.name), ...products.filter((p) => p.category === m).map((p) => p.subcategory).filter(Boolean)]);
    const n = (sub) => products.filter((p) => p.active !== false && p.category === m && (sub == null || p.subcategory === sub)).length;
    return `<optgroup label="${esc(m)}"><option value="${esc(m)}" ${selected === m ? 'selected' : ''}>${esc(m)} — all (${n()})</option>
      ${[...subs].sort().map((sb) => `<option value="${esc(m + '/' + sb)}" ${selected === m + '/' + sb ? 'selected' : ''}>${esc(sb)} (${n(sb)})</option>`).join('')}</optgroup>`;
  }).join('');
}
/** Size in two lines for tables: "1.5 L" over "1,500 ml". */
function sizeCell(p) {
  const f = formatSize(sizeOf(p));
  if (!f) return '<span class="muted">—</span>';
  const [main, alt] = f.split(' (');
  return `<b class="size">${esc(main)}</b>${alt ? `<span class="sub">${esc(alt.replace(')', ''))}</span>` : ''}`;
}

/** Small "18+" tag for products only adults may buy (alcohol, tobacco). */
const adultTag = (p) => (isAdultOnly(p) ? ' <span class="tag18" title="Sell only to buyers 18 years old and above">18+</span>' : '');
/** "₱6.90 / 100 ml" to compare sizes, or ''. */
function perUnitText(p) {
  const u = unitPrice(p.priceCents, sizeOf(p));
  return u ? `${peso(u.cents)} / ${u.per}` : '';
}

function inCategory(p, value) {
  if (!value) return true;
  const i = value.indexOf('/');
  return i < 0 ? p.category === value : p.category === value.slice(0, i) && p.subcategory === value.slice(i + 1);
}
const data = { products: [], categories: [], suppliers: [], lots: [], movements: [], members: [] };
let stopListening = null;
const ui = {
  invFilter: 'all', invSearch: '', invCategory: '', showArchived: false,
  budget: '2000', histType: '', histSearch: '', histRange: null,
  reportFrom: isoDate(addDays(new Date(), -6)), reportTo: isoDate(new Date()),
  stockInDraft: null, outMode: 'out',
};

// ================================================================== basics

function toast(msg, bad = false) {
  const t = $('toast');
  t.textContent = msg;
  t.className = 'toast' + (bad ? ' bad' : '');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.add('hidden'), bad ? 6000 : 3500);
}
const fail = (e) => toast(friendly(e), true);

/** Adds a show / hide (eye) button to every password box inside [root]. */
const EYE = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M12 5c-5 0-9 4.5-10 7 1 2.5 5 7 10 7s9-4.5 10-7c-1-2.5-5-7-10-7zm0 11.5A4.5 4.5 0 1 1 12 7.5a4.5 4.5 0 0 1 0 9zm0-7a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z"/></svg>';
const EYE_OFF = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M3.3 2 2 3.3l3.2 3.2C3.6 7.8 2.5 9.5 2 12c1 2.5 5 7 10 7 1.9 0 3.6-.6 5-1.5l3.7 3.7 1.3-1.3L3.3 2zM12 16.5A4.5 4.5 0 0 1 7.6 11l1.6 1.6a2.5 2.5 0 0 0 2.9 2.9l1.6 1.6c-.5.3-1.1.4-1.7.4zM12 5c-1.2 0-2.4.3-3.5.7l1.7 1.7c.6-.2 1.2-.4 1.8-.4a4.5 4.5 0 0 1 4.5 4.5c0 .6-.1 1.2-.4 1.8l2.6 2.6c1.6-1.3 2.8-3 3.3-4.4-1-2.5-5-7-10-7z"/></svg>';
function addEyes(root = document) {
  root.querySelectorAll('input[type=password]:not([data-eye])').forEach((input) => {
    input.dataset.eye = '1';
    const wrap = document.createElement('div');
    wrap.className = 'pw';
    input.parentNode.insertBefore(wrap, input);
    wrap.appendChild(input);
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'eye';
    b.innerHTML = EYE;
    b.title = 'Show password';
    b.setAttribute('aria-label', 'Show password');
    b.onclick = () => {
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      b.innerHTML = show ? EYE_OFF : EYE;
      b.title = show ? 'Hide password' : 'Show password';
      b.setAttribute('aria-label', b.title);
      input.focus();
    };
    wrap.appendChild(b);
  });
}
addEyes();

function openModal(html) {
  $('modalBody').innerHTML = html;
  addEyes($('modalBody'));
  $('modal').classList.remove('hidden');
  const first = $('modalBody').querySelector('input, select, textarea');
  if (first) first.focus();
}
const closeModal = () => $('modal').classList.add('hidden');
$('modalClose').onclick = closeModal;
$('modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });

function download(name, rows) {
  const blob = new Blob(['﻿' + toCsv(rows)], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

async function busy(btn, fn) {
  if (btn.disabled) return;
  const label = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Saving…';
  notes.selfUntil = Date.now() + 60000;
  try { await fn(); } catch (e) { fail(e); } finally { btn.disabled = false; btn.textContent = label; notes.selfUntil = Date.now() + 8000; }
}

const active = () => data.products.filter((p) => p.active !== false);
const productById = (id) => data.products.find((p) => p.id === id);
const sold30 = () => sold30ByProduct(data.movements);
const manager = () => canManage(ctx.role);
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));

/** Reusable product search box. Typing a barcode (or a USB barcode scanner) + Enter picks it. */
function picker(box, onPick, { placeholder = 'Search product name or scan / type barcode' } = {}) {
  box.classList.add('picker');
  box.innerHTML = `<input type="search" placeholder="${esc(placeholder)}" autocomplete="off"><div class="results hidden"></div>`;
  const input = box.querySelector('input'), res = box.querySelector('.results');
  let list = [], hi = 0;
  const draw = () => {
    list = searchProducts(active(), input.value);
    res.classList.toggle('hidden', !list.length);
    res.innerHTML = list.map((p, i) => `<div data-i="${i}" class="${i === hi ? 'hi' : ''}"><span>${esc(p.name)}<span class="sub">${esc(p.barcode || 'no barcode')}</span></span>
      <span class="stock ${stockState(p)}">${p.stock}</span></div>`).join('');
  };
  const pick = (p) => { if (!p) return; input.value = ''; res.classList.add('hidden'); onPick(p); };
  input.addEventListener('input', () => { hi = 0; draw(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { hi = Math.min(hi + 1, list.length - 1); draw(); e.preventDefault(); }
    if (e.key === 'ArrowUp') { hi = Math.max(hi - 1, 0); draw(); e.preventDefault(); }
    if (e.key === 'Enter') {
      e.preventDefault();
      const code = input.value.trim();
      const exact = active().find((p) => p.barcode && p.barcode === code);
      if (exact) return pick(exact);
      if (list[hi]) return pick(list[hi]);
      if (/^\d{6,14}$/.test(code)) toast(`Barcode ${code} is not in the inventory. Add it in Products.`, true);
    }
  });
  res.addEventListener('mousedown', (e) => {
    const d = e.target.closest('[data-i]');
    if (d) { e.preventDefault(); pick(list[Number(d.dataset.i)]); }
  });
  input.addEventListener('blur', () => setTimeout(() => res.classList.add('hidden'), 150));
  return input;
}

// ==================================================================== auth

document.querySelectorAll('#authTabs button').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('#authTabs button').forEach((x) => x.classList.toggle('active', x === b));
  $('signinForm').classList.toggle('hidden', b.dataset.a !== 'signin');
  $('createForm').classList.toggle('hidden', b.dataset.a !== 'create');
  $('authError').classList.add('hidden');
}));

function authError(e) {
  $('authError').textContent = friendly(e);
  $('authError').classList.remove('hidden');
}

$('signinForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('authError').classList.add('hidden');
  try { await signIn($('siEmail').value, $('siPassword').value); } catch (err) { authError(err); }
});

$('createForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('authError').classList.add('hidden');
  creatingStore = true;
  try {
    await createStore({ storeName: $('crStore').value, fullName: $('crName').value, email: $('crEmail').value, password: $('crPassword').value });
    creatingStore = false;
    await start(auth.currentUser);
  } catch (err) {
    authError(err);
  } finally {
    creatingStore = false;
  }
});

// ------------------------------------------------------------ password reset
// The emailed link opens this page (?mode=resetPassword&oobCode=…) when the Firebase
// template's action URL points here; the code is used only when the user saves.
const linkParams = new URLSearchParams(location.search);
let resetCode = linkParams.get('mode') === 'resetPassword' ? linkParams.get('oobCode') : null;
const RESET_WAIT = 60;

function showAuthInfo(html) { $('authInfo').innerHTML = html; $('authInfo').classList.remove('hidden'); }

async function sendResetLink(email, btn) {
  if (!email) throw new AppError('Type your email first.');
  await sendPasswordResetEmail(auth, email, { url: location.origin + location.pathname });
  showAuthInfo(`<b>Check your email: ${esc(email)}</b><ul><li>Open the <b>newest</b> email from TindaLens AI (look in Spam too).</li><li>The link works <b>once</b> and for about <b>1 hour</b>.</li><li>Asking again cancels this link, so wait for the email first.</li></ul>`);
  let left = RESET_WAIT;
  const label = btn.textContent;
  btn.disabled = true;
  const t = setInterval(() => {
    btn.textContent = `Send again in ${--left}s`;
    if (left <= 0) { clearInterval(t); btn.disabled = false; btn.textContent = label; }
  }, 1000);
  btn.textContent = `Send again in ${left}s`;
}

$('forgotBtn').addEventListener('click', async () => {
  $('authError').classList.add('hidden');
  try { await sendResetLink($('siEmail').value.trim(), $('forgotBtn')); }
  catch (err) { authError(err.code ? err : new AppError('Type your email first, then tap "Forgot password?".')); }
});

function leaveReset(email = '') {
  resetCode = null;
  history.replaceState(null, '', location.pathname + location.hash);
  $('resetForm').classList.add('hidden');
  $('authTabs').classList.remove('hidden');
  document.querySelector('#authTabs [data-a=signin]').click();
  if (email) $('siEmail').value = email;
  $('authInfo').classList.add('hidden');
  (email ? $('siPassword') : $('siEmail')).focus();
}

async function openReset(code) {
  $('authTabs').classList.add('hidden');
  $('signinForm').classList.add('hidden');
  $('createForm').classList.add('hidden');
  $('authError').classList.add('hidden');
  $('authInfo').classList.add('hidden');
  $('resetForm').classList.remove('hidden');
  ['rsFields', 'rsBad', 'rsDone'].forEach((id) => $(id).classList.add('hidden'));
  $('rsTitle').textContent = 'Set a new password';
  $('rsFor').textContent = 'Checking your link…';
  try {
    const email = await verifyPasswordResetCode(auth, code);
    $('rsFor').innerHTML = `For <b>${esc(email)}</b>`;
    $('rsFields').classList.remove('hidden');
    $('rsEmail').value = email;
    $('rsPass').focus();
  } catch (err) {
    $('rsTitle').textContent = 'Try again with a new link';
    $('rsFor').textContent = '';
    $('rsBad').classList.remove('hidden');
  }
}

$('resetForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('authError').classList.add('hidden');
  const p1 = $('rsPass').value, p2 = $('rsPass2').value;
  if (p1.length < 6) return authError(new AppError('The password must have at least 6 characters.'));
  if (p1 !== p2) return authError(new AppError('The two passwords are not the same.'));
  const btn = $('rsSave');
  btn.disabled = true; btn.textContent = 'Saving…';
  try {
    await confirmPasswordReset(auth, resetCode, p1);
    $('rsFields').classList.add('hidden');
    $('rsFor').textContent = '';
    $('rsTitle').textContent = 'All set';
    $('rsDone').classList.remove('hidden');
  } catch (err) {
    authError(err);
    if (String(err.code).includes('action-code')) { $('rsFields').classList.add('hidden'); $('rsBad').classList.remove('hidden'); }
  } finally { btn.disabled = false; btn.textContent = 'Save new password'; }
});
$('rsResend').addEventListener('click', async () => {
  $('authError').classList.add('hidden');
  try { await sendResetLink($('rsEmail').value.trim(), $('rsResend')); } catch (err) { authError(err); }
});
$('rsSignin').addEventListener('click', () => leaveReset($('rsEmail').value.trim()));
$('rsBack').addEventListener('click', () => leaveReset());

$('logoutBtn').addEventListener('click', () => logOut());
$('menuBtn').addEventListener('click', () => document.querySelector('.side').classList.toggle('open'));

let starting = false;
let creatingStore = false; // the new account signs in before its store exists
async function start(user) {
  if (starting) return;
  starting = true;
  try {
    await loadContext(user);
    $('auth').classList.add('hidden');
    $('app').classList.remove('hidden');
    $('storeName').textContent = ctx.storeName;
    $('whoami').textContent = `${ctx.name} · ${ROLE_LABELS[ctx.role] || ctx.role}`;
    stopListening?.();
    resetNotes();
    const loaded = new Set();
    organized = false;
    stopListening = listen((key, rows) => {
      data[key] = rows;
      loaded.add(key);
      if (loaded.has('products') && loaded.has('categories')) autoOrganize();
      if (key === 'products') rows.sort((a, b) => String(a.name).localeCompare(String(b.name)));
      if (key === 'movements') rows.sort((a, b) => (toDate(b.at) ?? 0) - (toDate(a.at) ?? 0));
      if (key === 'movements') watchMovements(rows);
      if (key === 'products') watchProducts(rows);
      refresh();
    }, fail);
    route();
  } catch (e) {
    await logOut();
    authError(e);
  } finally {
    starting = false;
  }
}

// Once per sign-in (owner or manager): add the suggested main and sub-categories the store
// does not have yet, and put products that have no sub-category into the suggested one.
let organized = false;
async function autoOrganize() {
  if (organized || !manager()) return;
  organized = true;
  try {
    const added = await addSuggestedCategories(data.categories);
    const list = data.products.filter((p) => !p.subcategory).map((p) => ({ p, g: suggestCategory(p.name) })).filter((x) => x.g);
    if (list.length) await setProductCategories(list.map(({ p, g }) => ({ id: p.id, category: g.main, subcategory: g.sub })));
    if (added || list.length) toast(`Categories updated: ${list.length} product(s) sorted${added ? `, ${added} categories added` : ''}.`);
  } catch (e) {
    console.warn('Could not organize categories', e);
  }
}

if (!configured) {
  $('boot').innerHTML = '<div class="card" style="max-width:520px"><h2>Set up Firebase first</h2><p>Open <b>config.js</b> and paste the apiKey, authDomain and projectId of your Firebase project. See <b>README.md</b>, steps 1–5.</p></div>';
} else {
  onAuthStateChanged(auth, async (user) => {
    $('boot').classList.add('hidden');
    if (user && resetCode) { await logOut(); return; } // a reset link opens the reset page signed out
    if (!user) {
      stopListening?.();
      stopListening = null;
      ctx.uid = null;
      document.querySelector('#authTabs [data-a=signin]').click();
      $('siPassword').value = '';
      document.querySelectorAll('.pw input').forEach((i) => { if (i.type === 'text') i.nextSibling.click(); });
      $('app').classList.add('hidden');
      $('auth').classList.remove('hidden');
      if (resetCode) openReset(resetCode);
      return;
    }
    if (creatingStore) return;
    if (!ctx.uid || ctx.uid !== user.uid) await start(user);
  });
}

// ================================================================== router

const PAGES = {
  dashboard: { title: 'Dashboard', render: renderDashboard },
  products: { title: 'Products', render: renderProducts },
  'stock-in': { title: 'Stock in', render: renderStockIn },
  'stock-out': { title: 'Stock out & count', render: renderStockOut },
  restock: { title: 'Smart Restock', render: renderRestock },
  expiring: { title: 'Expiring soon', render: renderExpiring },
  history: { title: 'Stock history', render: renderHistory },
  reports: { title: 'Reports', render: renderReports, manager: true },
  suppliers: { title: 'Suppliers', render: renderSuppliers, manager: true },
  categories: { title: 'Categories', render: renderCategories, manager: true },
  users: { title: 'Users', render: renderUsers, owner: true },
  settings: { title: 'Store settings', render: renderSettings, owner: true },
};

function allowed(key) {
  const p = PAGES[key];
  if (!p) return false;
  if (p.owner) return ctx.role === 'owner';
  if (p.manager) return manager();
  return true;
}

function drawNav(current) {
  const exp = data.lots.filter((l) => (toDate(l.expiresOn) ?? 0) <= addDays(new Date(), 7)).length;
  const low = active().filter((p) => stockState(p) !== 'ok').length;
  const link = (k, extra = '') => allowed(k)
    ? `<a href="#/${k}" class="${k === current ? 'active' : ''}"><span>${PAGES[k].title}</span>${extra}</a>` : '';
  const badge = (n) => (n ? `<span class="count">${n}</span>` : '');
  $('nav').innerHTML = [
    link('dashboard'), link('products', badge(low)), link('stock-in'), link('stock-out'), link('restock'),
    link('expiring', badge(exp)), link('history'),
    manager() ? '<div class="sep">Manage</div>' : '', link('reports'), link('suppliers'), link('categories'),
    ctx.role === 'owner' ? '<div class="sep">Owner</div>' : '', link('users'), link('settings'),
  ].join('');
}

function currentPage() {
  const k = (location.hash.replace(/^#\/?/, '').split('?')[0]) || 'dashboard';
  return allowed(k) ? k : 'dashboard';
}

function route() {
  const k = currentPage();
  document.querySelector('.side').classList.remove('open');
  $('pageTitle').textContent = PAGES[k].title;
  $('pageActions').innerHTML = '';
  drawNav(k);
  PAGES[k].render($('view'));
}
window.addEventListener('hashchange', () => { if (ctx.uid) route(); });

/** Opens a page; redraws it when it is already open. */
function go(page) {
  if (location.hash === '#/' + page) route();
  else location.hash = '#/' + page;
}

// Live data arrived: redraw the page unless the user is typing in a form.
let refreshTimer;
function refresh() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => {
    const k = currentPage();
    drawNav(k);
    if (['stock-in', 'stock-out', 'settings'].includes(k)) return; // keep what is being typed
    if (!$('modal').classList.contains('hidden') && document.activeElement?.closest('#modal')) return;
    PAGES[k].render($('view'));
  }, 120);
}

// =========================================================== notifications
// Notifications. The bell keeps a HISTORY of this month's stock changes and the
// low / out-of-stock alerts they caused. It is built from the store's movements in
// Firestore, so it is the same on every computer and survives sign-out and refresh.
// On the 1st of each month the list starts empty again (last month's notes drop off).
// New changes made by others (for example the phone scanner) also pop up in the corner.
const notes = { ready: false, seen: new Set(), prev: null, selfUntil: 0, lastSeen: 0, show: 50, hist: [] };
const NOTE_ICON = {
  in: '<path d="M12 5v14M5 12h14"/>', out: '<path d="M5 12h14"/>',
  out_alert: '<circle cx="12" cy="12" r="9"/><path d="M8 8l8 8M16 8l-8 8"/>', low_alert: '<path d="M12 3l10 18H2L12 3zM12 10v5M12 18h.01"/>',
  many: '<path d="M4 6h16M4 12h16M4 18h10"/>',
};
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthStart = (d = new Date()) => new Date(d.getFullYear(), d.getMonth(), 1);
const seenKey = () => `tl_seen_${ctx.storeId}_${ctx.uid}`;

function resetNotes() {
  Object.assign(notes, { ready: false, seen: new Set(), prev: null, show: 50, hist: [] });
  try { localStorage.removeItem(`tl_notes_${ctx.storeId}`); } catch { /* old list, no longer used */ }
  let v = null;
  try { v = Number(localStorage.getItem(seenKey())) || null; } catch { /* storage off */ }
  notes.lastSeen = v ?? Date.now(); // first time on this browser: start with nothing unread
  if (v == null) saveSeen();
  drawBell();
}
function saveSeen() { try { localStorage.setItem(seenKey(), String(notes.lastSeen)); } catch { /* storage off */ } }

/** One note per movement this month, plus an alert when it made the product low or out. */
function buildHistory() {
  const from = monthStart().getTime(), list = [];
  for (const m of data.movements) {
    const at = toDate(m.at)?.getTime(); if (!at || at < from) continue;
    const q = Math.abs(m.qty || 0), who = m.byUid === ctx.uid ? 'you' : (m.by || 'someone');
    const label = MOVEMENT_LABELS[m.type] || m.type;
    const title = m.qty > 0 ? `+${q} ${m.productName}` : `${m.type === 'sale' ? 'Sold' : label} ${q} × ${m.productName}`;
    const base = { at, productId: m.productId, mine: m.byUid === ctx.uid };
    const min = productById(m.productId)?.minStock ?? 0, before = m.before ?? null, after = m.after ?? null;
    if (before != null && after != null && after < before) {
      if (after <= 0 && before > 0) list.push({ ...base, id: m.id + ':a', kind: 'out_alert', title: `${m.productName} is out of stock`, text: `After ${label.toLowerCase()} by ${who}` });
      else if (after <= min && before > min) list.push({ ...base, id: m.id + ':a', kind: 'low_alert', title: `${m.productName} is running low`, text: `${after} left · minimum ${min}` });
    }
    list.push({ ...base, id: m.id, kind: m.qty > 0 ? 'in' : 'out', title, text: `${label} · by ${who} · ${after ?? '?'} left` });
  }
  return list; // movements are already newest first
}
const unreadCount = () => notes.hist.filter((n) => !n.mine && n.at > notes.lastSeen).length;

function watchMovements(rows) {
  notes.hist = buildHistory();
  if (!notes.ready) { rows.forEach((m) => notes.seen.add(m.id)); notes.ready = true; drawBell(); return; }
  const fresh = rows.filter((m) => !notes.seen.has(m.id));
  fresh.forEach((m) => notes.seen.add(m.id));
  const others = fresh.filter((m) => !(m.byUid === ctx.uid && Date.now() < notes.selfUntil));
  drawBell();
  if (!others.length) return;
  if (others.length > 4) {
    const who = [...new Set(others.map((m) => m.by || 'Someone'))].join(', ');
    popNote({ kind: 'many', title: `${others.length} stock changes`, text: `by ${who}` });
    return;
  }
  const ids = new Set(others.map((m) => m.id));
  notes.hist.filter((n) => ids.has(n.id.replace(':a', ''))).slice(0, 4).reverse().forEach(popNote);
}

function watchProducts(rows) {
  // Alerts that come from a stock change are in the history already; this pops up the
  // ones that come from editing a product (for example raising its minimum stock).
  const now = Object.fromEntries(rows.filter((p) => p.active !== false).map((p) => [p.id, stockState(p)]));
  if (notes.prev && Date.now() > notes.selfUntil) {
    for (const p of rows) {
      const before = notes.prev[p.id], after = now[p.id];
      if (!before || before === after) continue;
      const fromStock = data.movements.some((m) => m.productId === p.id && Date.now() - (toDate(m.at)?.getTime() ?? 0) < 15000);
      if (fromStock) continue;
      if (after === 'out') popNote({ kind: 'out_alert', title: `${p.name} is out of stock`, text: 'Customers cannot buy it until you restock.', productId: p.id });
      else if (after === 'low' && before === 'ok') popNote({ kind: 'low_alert', title: `${p.name} is running low`, text: `${p.stock} left · minimum ${p.minStock}`, productId: p.id });
    }
  }
  notes.prev = now;
  if (notes.ready) { notes.hist = buildHistory(); drawBell(); }
}

function noteHtml(n, pop = false) {
  const cls = n.kind.replace('_alert', '') + (n.kind.endsWith('alert') ? ' alert' : '');
  return `<span class="n-ico ${cls}"><svg viewBox="0 0 24 24" aria-hidden="true">${NOTE_ICON[n.kind] || NOTE_ICON.many}</svg></span>
    <span class="n-txt"><b>${esc(n.title)}</b><span>${esc(n.text || '')}</span></span>${pop ? '<button class="n-x" aria-label="Dismiss">×</button>' : `<span class="n-time">${clock(n.at)}</span>`}`;
}
function clock(t) { const d = new Date(t); return Date.now() - t < 3600000 ? ago(d) : d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); }
function dayLabel(t) {
  const d = startOfDay(new Date(t)), today = startOfDay(new Date());
  const diff = Math.round((today - d) / 86400000);
  if (diff === 0) return 'Today'; if (diff === 1) return 'Yesterday';
  return d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
}

function popNote(n) {
  if (!$('bellPanel').classList.contains('hidden')) return; // the open list already shows it
  const box = $('notes');
  while (box.children.length >= 3) box.lastElementChild.remove();
  const el = document.createElement('div');
  el.className = 'note'; el.innerHTML = noteHtml(n, true);
  el.onclick = (e) => { if (!e.target.closest('.n-x') && n.productId && productById(n.productId)) productDetail(n.productId); el.remove(); };
  box.prepend(el);
  setTimeout(() => { el.classList.add('leave'); setTimeout(() => el.remove(), 300); }, 7000);
}

function drawBell() {
  if (notes.hist.length && notes.hist[notes.hist.length - 1].at < monthStart().getTime()) notes.hist = buildHistory(); // a new month began
  const unread = unreadCount(), c = $('bellCount');
  c.textContent = unread > 9 ? '9+' : String(unread);
  c.classList.toggle('hidden', !unread);
  document.title = (unread ? `(${unread}) ` : '') + 'TindaLens AI — Inventory';
  const panel = $('bellPanel');
  if (panel.classList.contains('hidden')) return;
  const now = new Date(), next = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const shown = notes.hist.slice(0, notes.show);
  let day = '', rows = '';
  for (const n of shown) {
    const d = dayLabel(n.at);
    if (d !== day) { rows += `<div class="bp-day">${d}</div>`; day = d; }
    rows += `<div class="bp-item ${n.productId ? 'clickable' : ''} ${!n.mine && n.at > notes.panelSeen ? 'new' : ''}" data-n="${n.id}">${noteHtml(n)}</div>`;
  }
  panel.innerHTML = `<div class="bp-head"><div><b>Notifications</b><small>${MONTHS[now.getMonth()]} ${now.getFullYear()} · ${notes.hist.length} this month · clears on ${MONTHS[next.getMonth()].slice(0, 3)} 1</small></div></div>
    ${shown.length ? rows + (notes.hist.length > notes.show ? `<button class="bp-more" id="bpMore">Show older (${notes.hist.length - notes.show} more)</button>` : '')
      : '<p class="bp-empty">No notifications this month yet.<br><span class="muted">Stock changes from the phone or other users will show here.</span></p>'}`;
  $('bpMore')?.addEventListener('click', (e) => { e.stopPropagation(); notes.show += 50; drawBell(); });
  panel.querySelectorAll('[data-n]').forEach((el) => el.addEventListener('click', () => {
    const n = notes.hist.find((x) => x.id === el.dataset.n);
    if (n?.productId && productById(n.productId)) { toggleBell(false); productDetail(n.productId); }
  }));
}

function toggleBell(open = $('bellPanel').classList.contains('hidden')) {
  $('bellPanel').classList.toggle('hidden', !open);
  $('bellBtn').setAttribute('aria-expanded', String(open));
  if (open) { notes.panelSeen = notes.lastSeen; notes.show = 50; notes.lastSeen = Date.now(); saveSeen(); } // read now; the blue marks stay while it is open
  drawBell();
}
$('bellBtn').addEventListener('click', (e) => { e.stopPropagation(); toggleBell(); });
document.addEventListener('click', (e) => { if (!e.target.closest('.bellwrap')) $('bellPanel').classList.add('hidden'); });

// =============================================================== dashboard

const ICON = {
  box: '<path d="M21 8l-9-5-9 5 9 5 9-5zM3 8v8l9 5 9-5V8M12 13v8"/>',
  alert: '<path d="M12 3l10 18H2L12 3zM12 10v5M12 18h.01"/>',
  empty: '<circle cx="12" cy="12" r="9"/><path d="M8 8l8 8M16 8l-8 8"/>',
  coins: '<ellipse cx="9" cy="7" rx="6" ry="3"/><path d="M3 7v5c0 1.7 2.7 3 6 3s6-1.3 6-3V7M15 11c3.3 0 6 1.3 6 3v4c0 1.7-2.7 3-6 3s-6-1.3-6-3"/>',
  cart: '<path d="M3 4h2l2.4 11h11L21 8H6.2M9 20h.01M18 20h.01"/>',
  trend: '<path d="M3 17l6-6 4 4 8-8M15 7h6v6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', in: '<path d="M12 4v12M6 10l6 6 6-6M4 20h16"/>', out: '<path d="M12 20V8M6 14l6-6 6 6M4 4h16"/>',
  check: '<path d="M5 12l5 5L20 7"/>', clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M6 18l2.5-2.5M15.5 8.5L18 6"/>',
};
const icon = (k, cls = '') => `<svg class="ico ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg>`;

function renderDashboard(v) {
  const firstPaint = !v.querySelector('.hero');
  const list = active();
  const low = list.filter((p) => stockState(p) === 'low'), out = list.filter((p) => stockState(p) === 'out');
  const value = list.reduce((s, p) => s + (p.stock || 0) * (p.costCents || 0), 0);
  const retail = list.reduce((s, p) => s + (p.stock || 0) * (p.priceCents || 0), 0);
  const days = soldPerDay(data.movements, 14);
  const today = days[days.length - 1];
  const sum = (a) => a.reduce((s, d) => ({ u: s.u + d.units, c: s.c + d.cents }), { u: 0, c: 0 });
  const week = sum(days.slice(-7)), prev = sum(days.slice(0, 7));
  const trend = prev.c ? Math.round(((week.c - prev.c) / prev.c) * 100) : null;
  const s30 = sold30();
  const plan = planRestock(list, s30);
  const soon = addDays(new Date(), 7);
  const expiring = data.lots.filter((l) => (toDate(l.expiresOn) ?? 0) <= soon)
    .sort((a, b) => (toDate(a.expiresOn) ?? 0) - (toDate(b.expiresOn) ?? 0));
  const hour = new Date().getHours();
  const hello = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const first = String(ctx.name || '').split(' ')[0];

  // Best sellers (30 days) by sales value.
  const rev = {};
  for (const m of data.movements) {
    if (m.type !== 'sale' || (toDate(m.at) ?? 0) < addDays(new Date(), -30)) continue;
    rev[m.productId] = (rev[m.productId] || 0) + Math.abs(m.qty) * (m.priceCents || 0);
  }
  const best = Object.entries(rev).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id, c]) => ({ p: productById(id), c, u: s30[id] || 0 })).filter((x) => x.p);
  const bestMax = Math.max(1, ...best.map((x) => x.c));
  const attention = [...out, ...low].slice(0, 6);
  const recent = data.movements.slice(0, 7);

  // Sales chart: area line of sales value per day.
  const W = 720, H = 250, L = 52, R = 14, T = 18, B = 34;
  const maxC = Math.max(days.some((d) => d.cents) ? 1 : 300000, ...days.map((d) => d.cents));
  const step = niceStep(maxC / 3);
  const top = Math.max(step, Math.ceil(maxC / step) * step);
  const X = (i) => L + (i * (W - L - R)) / (days.length - 1), Y = (c) => T + (H - T - B) * (1 - c / top);
  const pts = days.map((d, i) => [X(i), Y(d.cents)]);
  const line = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
  const area = `${line} L${X(days.length - 1)} ${H - B} L${L} ${H - B} Z`;
  const grid = [0, 1, 2, 3].map((k) => { const c = (top / 3) * k, y = Y(c); return `<line class="grid" x1="${L}" x2="${W - R}" y1="${y}" y2="${y}"/><text class="yl" x="${L - 8}" y="${y + 4}" text-anchor="end">${c >= 100000 ? '₱' + Math.round(c / 100000) + 'k' : '₱' + Math.round(c / 100)}</text>`; }).join('');
  const xl = days.map((d, i) => (i % 2 === (days.length - 1) % 2) ? `<text x="${X(i)}" y="${H - 12}" text-anchor="middle">${i === days.length - 1 ? 'Today' : d.day.toLocaleDateString('en-PH', { month: 'short', day: 'numeric' })}</text>` : '').join('');
  const dots = days.map((d, i) => `<circle class="dot ${i === days.length - 1 ? 'now' : ''}" cx="${pts[i][0]}" cy="${pts[i][1]}" r="${i === days.length - 1 ? 5 : 3.5}"><title>${d.day.toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric' })}: ${peso(d.cents)} · ${d.units} units</title></circle>`).join('');
  const hasSales = days.some((d) => d.units);
  const bestDay = days.slice(0, -1).reduce((a, d) => (d.cents > a.cents ? d : a), days[0]);
  const profit7 = data.movements.filter((m) => m.type === 'sale' && (toDate(m.at) ?? 0) >= startOfDay(addDays(new Date(), -6)))
    .reduce((t, m) => t + Math.abs(m.qty) * ((m.priceCents || 0) - (m.unitCostCents || 0)), 0);

  const kpi = (href, ico, tone, label, val, sub) =>
    `<a class="kpi ${tone}" href="${href}"><span class="kpi-ico">${icon(ico)}</span><span class="kpi-txt"><span class="muted">${label}</span><b>${val}</b>${sub ? `<span class="sub">${sub}</span>` : ''}</span></a>`;
  const trendTxt = trend == null ? 'vs. previous 7 days' : `<span class="${trend >= 0 ? 'up' : 'down'}">${trend >= 0 ? '▲' : '▼'} ${Math.abs(trend)}%</span> vs. previous 7 days`;

  v.innerHTML = `
    <section class="hero">
      <div><p class="hello">${hello}, ${esc(first)} 👋</p>
        <p class="muted">${new Date().toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })} · ${esc(ctx.storeName)}</p></div>
      <div class="quick">
        <button class="qbtn" id="qAdd">${icon('plus')}Add product</button>
        <a class="qbtn" href="#/stock-in">${icon('in')}Stock in</a>
        <a class="qbtn primary" href="#/stock-out">${icon('out')}Stock out</a>
      </div>
    </section>
    ${list.length ? '' : `
    <section class="card start">
      <div class="start-head">${icon('spark', 'big')}<div><h2>Let's set up ${esc(ctx.storeName)}</h2><p class="muted">Three steps and the dashboard fills itself.</p></div></div>
      <ol class="steps">
        <li><b>Add your products</b><span>Name, barcode, cost, price and minimum stock.</span><a href="#/products">Products →</a></li>
        <li><b>Record deliveries</b><span>Each delivery from a supplier goes in Stock in.</span><a href="#/stock-in">Stock in →</a></li>
        <li><b>Record sales</b><span>Sold, damaged or used items go in Stock out — or scan with the phone.</span><a href="#/stock-out">Stock out →</a></li>
      </ol>
      ${manager() ? `<div class="demo"><div><b>Preparing a demo?</b><span class="sub">Fill this store with 82 products in every category, 7 suppliers and 35 days of deliveries and sales. Sample records stay in the history and cannot be deleted, so use a demo store.</span></div><button class="btn primary" id="loadSample">Load sample data</button></div>` : ''}
    </section>`}
    <div class="kpis ${firstPaint ? 'anim' : ''}">
      ${kpi('#/products', 'box', 'navy', 'Products', list.length, `${mainCats().length} categories`)}
      ${kpi('#/products', 'alert', low.length ? 'warn' : 'calm', 'Low stock', low.length, low.length ? 'at or below minimum' : 'all above minimum')}
      ${kpi('#/products', 'empty', out.length ? 'danger' : 'calm', 'Out of stock', out.length, out.length ? 'cannot be sold now' : 'nothing is out')}
      ${kpi('#/products', 'coins', 'navy', 'Stock value', peso(value), `${peso(retail)} at selling price`)}
      ${kpi('#/history', 'cart', 'good', 'Sold today', peso(today.cents), `${today.units} units`)}
      ${kpi('#/reports', 'trend', 'good', 'Sales, last 7 days', peso(week.c), trendTxt)}
    </div>
    <div class="dash-grid">
      <section class="card chart-card">
        <div class="card-head"><div><h2>Sales, last 14 days</h2><p class="muted">${hasSales ? `${sum(days).u} units · ${peso(sum(days).c)}` : 'No sales recorded yet'}</p></div><a class="more" href="#/reports">Reports →</a></div>
        <div class="chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Sales value per day, last 14 days">
          <defs><linearGradient id="fillG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0b7b7b" stop-opacity=".28"/><stop offset="1" stop-color="#0b7b7b" stop-opacity="0"/></linearGradient></defs>
          ${grid}<path class="area" d="${area}"/><path class="line" d="${line}"/>${dots}${xl}</svg>
          ${hasSales ? '' : '<div class="chart-empty">Sales you record in <a href="#/stock-out">Stock out</a> (or scan with the phone) will appear here.</div>'}</div>
        ${hasSales ? `<div class="mini">
          <div><span class="muted">Daily average</span><b>${peso(Math.round(sum(days.slice(0, -1)).c / 13))}</b></div>
          <div><span class="muted">Best day</span><b>${peso(bestDay.cents)}</b><span class="sub">${bestDay.day.toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric' })}</span></div>
          <div><span class="muted">Gross profit, 7 days</span><b>${peso(profit7)}</b><span class="sub">${week.c ? Math.round((profit7 / week.c) * 100) : 0}% margin</span></div>
          <div><span class="muted">Units per day</span><b>${Math.round(sum(days.slice(0, -1)).u / 13)}</b></div>
        </div>` : ''}
      </section>
      <section class="card restock-card ${plan.needed ? 'need' : 'fine'}">
        <div class="card-head"><h2>Do I need to restock?</h2></div>
        ${plan.needed
          ? `<div class="verdict yes">${icon('alert')}<div><b>Yes — ${plan.needed} product${plan.needed > 1 ? 's' : ''}</b><span>About ${peso(plan.total)} to buy</span></div></div>
             <div class="rlist">${plan.items.slice(0, 4).map((it) => `<div class="ritem" data-p="${it.p.id}"><span><b>${esc(it.p.name)}</b><span class="sub">${esc(it.why)}</span></span><span class="buy">Buy ${it.buy}</span></div>`).join('')}</div>
             <a class="btn primary wide" href="#/restock">Open Smart Restock</a>`
          : `<div class="verdict no">${icon('check')}<div><b>Not yet</b><span>${list.length ? 'Every product has enough stock for the next 7 days.' : 'Add products to get a restock plan.'}</span></div></div>`}
      </section>
      <section class="card">
        <div class="card-head"><h2>Best sellers</h2><span class="muted">last 30 days</span></div>
        ${best.length ? best.map((x, i) => `<div class="best" data-p="${x.p.id}"><span class="rank">${i + 1}</span><span class="bname"><b>${esc(x.p.name)}</b><span class="track"><span style="width:${Math.max(6, (x.c / bestMax) * 100)}%"></span></span></span><span class="bval"><b>${peso(x.c)}</b><span class="sub">${x.u} sold</span></span></div>`).join('') : '<p class="empty-s">No sales in the last 30 days.</p>'}
      </section>
      <section class="card">
        <div class="card-head"><h2>Needs attention</h2><a class="more" href="#/products">All products →</a></div>
        ${attention.length || expiring.length ? `
          ${attention.map((p) => `<div class="att" data-p="${p.id}"><span class="pill ${stockState(p) === 'out' ? 'bad' : 'warn'}">${stockState(p) === 'out' ? 'Out' : 'Low'}</span><span class="aname">${esc(p.name)}</span><span class="muted">${p.stock} / min ${p.minStock}</span></div>`).join('')}
          ${expiring.slice(0, 3).map((l) => { const d = Math.ceil(((toDate(l.expiresOn) ?? new Date()) - startOfDay(new Date())) / 86400000); return `<a class="att" href="#/expiring"><span class="pill ${d <= 0 ? 'bad' : 'warn'}">${icon('clock')}${d <= 0 ? 'Expired' : d + 'd'}</span><span class="aname">${esc(l.productName)}</span><span class="muted">${l.remaining} pcs</span></a>`; }).join('')}`
          : `<div class="verdict no small">${icon('check')}<div><b>All good</b><span>No low, out-of-stock or expiring items.</span></div></div>`}
      </section>
      <section class="card">
        <div class="card-head"><h2>Recent activity</h2><a class="more" href="#/history">Stock history →</a></div>
        ${recent.length ? recent.map((m) => `<div class="act"><span class="adot ${m.qty > 0 ? 'in' : 'out'}">${m.qty > 0 ? '+' : '−'}</span><span class="aname"><b>${esc(m.productName)}</b><span class="sub">${esc(MOVEMENT_LABELS[m.type] || m.type)} · ${esc(m.by || '')}</span></span><span class="aq ${m.qty > 0 ? 'plus' : 'minus'}">${m.qty > 0 ? '+' : '−'}${Math.abs(m.qty)}</span><span class="atime muted">${ago(m.at)}</span></div>`).join('') : '<p class="empty-s">Nothing recorded yet.</p>'}
      </section>
    </div>`;
  v.querySelectorAll('[data-p]').forEach((el) => el.addEventListener('click', () => productDetail(el.dataset.p)));
  $('qAdd')?.addEventListener('click', () => productForm());
  const k = v.querySelectorAll('.kpi');
  ['all', 'low', 'out', 'all'].forEach((f, i) => k[i]?.addEventListener('click', () => { ui.invFilter = f; }));
  $('loadSample')?.addEventListener('click', async (e) => {
    if (!confirm('Load sample data into this store?\n\n82 products (every category), 7 suppliers and 35 days of deliveries and sales will be added. The history cannot be deleted later, so use a demo store.')) return;
    const btn = e.currentTarget;
    await busy(btn, async () => {
      const r = await loadSampleStore((n, t) => { btn.textContent = `Saving ${Math.round((n / t) * 100)}%…`; });
      toast(`Sample data loaded: ${r.products} products, ${r.purchases} deliveries, ${r.movements} stock records.`);
    });
  });
}

function niceStep(x) {
  const p = 10 ** Math.floor(Math.log10(Math.max(1, x)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= x) return m * p;
  return 10 * p;
}

function ago(v) {
  const d = toDate(v); if (!d) return '';
  const s = (Date.now() - d) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return Math.floor(s / 60) + 'm ago';
  if (s < 86400) return Math.floor(s / 3600) + 'h ago';
  if (s < 86400 * 7) return Math.floor(s / 86400) + 'd ago';
  return dateOnly(d);
}

// ================================================================ products

function productRows() {
  const q = ui.invSearch.trim().toLowerCase();
  return data.products.filter((p) =>
    (ui.showArchived ? p.active === false : p.active !== false) &&
    (!q || String(p.name).toLowerCase().includes(q) || String(p.barcode || '').includes(q)) &&
    inCategory(p, ui.invCategory) &&
    (ui.invFilter === 'all' || stockState(p) === ui.invFilter));
}

function renderProducts(v) {
  $('pageActions').innerHTML = `<button class="btn" id="exportProducts">Export CSV</button>${'<button class="btn primary" id="addProduct">+ Add product</button>'}`;
  $('addProduct').onclick = () => productForm();
  $('exportProducts').onclick = () => download('tindalens_products.csv', [
    ['Product', 'Size', 'Barcode', 'Category', 'Sub-category', 'Supplier', 'Stock', 'Minimum', 'Target', 'Selling price', 'Unit cost', 'Sold 30 days'],
    ...productRows().map((p) => [p.name, formatSize(sizeOf(p)), p.barcode, p.category, p.subcategory || '', p.supplierName, p.stock, p.minStock, p.targetStock,
      (p.priceCents / 100).toFixed(2), (p.costCents / 100).toFixed(2), sold30()[p.id] || 0]),
  ]);
  const counts = { all: 0, low: 0, out: 0 };
  active().forEach((p) => { counts.all++; const s = stockState(p); if (s !== 'ok') counts[s]++; });
  const rows = productRows(), s30 = sold30();
  v.innerHTML = `
    <div class="toolbar">
      <input type="search" id="invSearch" placeholder="Search name or barcode" value="${esc(ui.invSearch)}">
      <select id="invCategory"><option value="">All categories</option>${categoryOptions(ui.invCategory)}</select>
      <div class="chips">${['all', 'low', 'out'].map((f) => `<button class="chip ${ui.invFilter === f ? 'active' : ''}" data-f="${f}">${{ all: 'All', low: 'Low', out: 'Out' }[f]} (${counts[f]})</button>`).join('')}</div>
      <label class="small" style="margin:0;display:flex;gap:6px;align-items:center;font-weight:600"><input type="checkbox" id="showArchived" style="width:auto" ${ui.showArchived ? 'checked' : ''}> Archived</label>
    </div>
    <div class="card flush">
      ${rows.length ? `<table class="table"><thead><tr><th>Product</th><th>Size</th><th>Category</th><th class="num">Stock</th><th class="num">Min / target</th><th class="num">Price</th><th class="num">Unit cost</th><th class="num">Sold 30d</th></tr></thead><tbody>
      ${rows.map((p) => `<tr class="click" data-p="${p.id}"><td><b>${esc(p.name)}</b>${adultTag(p)}<span class="sub">${esc(p.barcode || 'no barcode')}${p.supplierName ? ' · ' + esc(p.supplierName) : ''}</span></td>
        <td>${sizeCell(p)}</td>
        <td>${p.category ? `${esc(p.category)}${p.subcategory ? `<span class="sub">${esc(p.subcategory)}</span>` : ''}` : '<span class="muted">—</span>'}</td><td class="num"><span class="stock ${stockState(p)}">${p.stock}</span></td>
        <td class="num">${p.minStock} / ${p.targetStock}</td><td class="num">${peso(p.priceCents)}</td><td class="num">${peso(p.costCents)}</td>
        <td class="num">${s30[p.id] || 0}</td></tr>`).join('')}</tbody></table>`
        : `<div class="empty">${data.products.length ? 'No products match.' : 'No products yet. Tap <b>+ Add product</b>.'}</div>`}
    </div>`;
  const s = $('invSearch');
  s.oninput = () => { ui.invSearch = s.value; renderProducts(v); const n = $('invSearch'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); };
  $('invCategory').onchange = (e) => { ui.invCategory = e.target.value; renderProducts(v); };
  $('showArchived').onchange = (e) => { ui.showArchived = e.target.checked; renderProducts(v); };
  v.querySelectorAll('[data-f]').forEach((b) => (b.onclick = () => { ui.invFilter = b.dataset.f; renderProducts(v); }));
  v.querySelectorAll('[data-p]').forEach((r) => (r.onclick = () => productDetail(r.dataset.p)));
}

function productForm(p = null) {
  const edit = !!p;
  if (edit && !manager()) return toast('Only the owner or a manager can edit products.', true);
  const sups = data.suppliers.filter((s) => s.active !== false).sort((a, b) => a.name.localeCompare(b.name));
  openModal(`
    <h2>${edit ? 'Edit product' : 'Add product'}</h2>
    <form id="pForm">
      <label>Product name<span class="star">*</span><input id="pName" maxlength="80" value="${esc(p?.name || '')}" placeholder="e.g. Coca-Cola 1.5L"></label>
      <div class="grid2">
        <label>Barcode<input id="pBarcode" inputmode="numeric" value="${esc(p?.barcode || '')}" placeholder="Scan or type (optional)"></label>
        <label>Supplier<select id="pSupplier"><option value="">—</option>${sups.map((s) => `<option value="${s.id}" ${s.id === p?.supplierId ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>
      </div>
      <div class="grid2">
        <label>Category<select id="pCategory"></select></label>
        <label>Sub-category<select id="pSub"></select></label>
      </div>
      <p class="hint hidden" id="pCatHint"></p>
      <div class="grid3">
        <label>Size<input id="pSize" inputmode="decimal" placeholder="e.g. 1.5" value="${p?.size > 0 ? p.size : ''}"></label>
        <label>Unit<select id="pUnit">${SIZE_UNITS.map((u) => `<option ${u === (p?.unit || 'ml') ? 'selected' : ''}>${u}</option>`).join('')}</select></label>
        <label>Pieces per pack <span class="muted">(optional)</span><input id="pPack" inputmode="numeric" placeholder="e.g. 10" value="${p?.packOf > 1 ? p.packOf : ''}"></label>
      </div>
      <p class="hint" id="pSizeHint"></p>
      <div class="grid2">
        <label>Unit cost ₱<span class="star">*</span><input id="pCost" inputmode="decimal" value="${centsToInput(p?.costCents)}" placeholder="0.00"></label>
        <label>Selling price ₱<span class="star">*</span><input id="pPrice" inputmode="decimal" value="${centsToInput(p?.priceCents)}" placeholder="0.00"></label>
      </div>
      <div class="grid${edit ? '2' : '3'}">
        ${edit ? '' : '<label>Opening stock<input id="pStock" inputmode="numeric" value="0"></label>'}
        <label>Minimum (reorder point)<span class="star">*</span><input id="pMin" inputmode="numeric" value="${p?.minStock ?? 5}"></label>
        <label>Target stock<span class="star">*</span><input id="pTarget" inputmode="numeric" value="${p?.targetStock ?? 20}"></label>
      </div>
      ${edit ? '' : '<label>Expiry date of the opening stock <span class="muted">(optional)</span><input id="pExpiry" type="date"></label>'}
      <p id="pError" class="error hidden"></p>
      <div class="form-actions">
        ${edit ? `<button type="button" class="btn danger" id="pArchive">${p.active === false ? 'Restore' : 'Archive'}</button>` : ''}
        <button type="button" class="btn" id="pCancel">Cancel</button>
        <button type="submit" class="btn primary" id="pSave">${edit ? 'Save changes' : 'Add product'}</button>
      </div>
    </form>`);
  $('pCancel').onclick = closeModal;
  // Category pickers: the sub-category list follows the main one. While the person has not
  // picked one, the product name suggests it ("Coke 1.5L" → Beverages › Softdrinks).
  const fillMain = (main) => {
    const mains = [...new Set([...mainCats().map((c) => c.name), main].filter(Boolean))].sort();
    $('pCategory').innerHTML = `<option value="">—</option>${mains.map((m) => `<option ${m === main ? 'selected' : ''}>${esc(m)}</option>`).join('')}`;
  };
  const fillSub = (main, sub) => {
    const subs = [...new Set([...subCats(main).map((c) => c.name), sub].filter(Boolean))].sort();
    $('pSub').innerHTML = `<option value="">${main ? '— (none)' : 'Choose a category first'}</option>${subs.map((x) => `<option ${x === sub ? 'selected' : ''}>${esc(x)}</option>`).join('')}`;
    $('pSub').disabled = !main;
  };
  fillMain(p?.category || ''); fillSub(p?.category || '', p?.subcategory || '');
  let catTouched = !!p?.category;
  $('pCategory').onchange = () => { catTouched = true; fillSub($('pCategory').value, ''); $('pCatHint').classList.add('hidden'); };
  $('pSub').onchange = () => { catTouched = true; };
  $('pName').addEventListener('input', () => {
    if (catTouched) return;
    const g = suggestCategory($('pName').value);
    fillMain(g?.main || ''); fillSub(g?.main || '', g?.sub || '');
    $('pCatHint').textContent = g ? `Suggested from the name: ${g.main} › ${g.sub}. Change it if it is wrong.` : '';
    $('pCatHint').classList.toggle('hidden', !g);
  });
  // Size: read from the name ("Coke 1.5L" → 1.5 L) until the person types one.
  let sizeTouched = p?.size > 0;
  const showSize = () => {
    const sz = parseFloat($('pSize').value);
    const f = sz > 0 ? formatSize({ size: sz, unit: $('pUnit').value, packOf: parseInt($('pPack').value, 10) || 0 }) : '';
    $('pSizeHint').textContent = f ? `Shown as: ${f}` : 'Type the size so staff and customers know exactly how many ml, L, g or kg.';
  };
  const sizeFromName = () => {
    if (sizeTouched) return;
    const g = parseSize($('pName').value);
    $('pSize').value = g ? g.size : '';
    if (g) $('pUnit').value = g.unit;
    $('pPack').value = g?.packOf > 1 ? g.packOf : '';
    showSize();
  };
  if (!p?.size) { const g = parseSize(p?.name || ''); if (g) { $('pSize').value = g.size; $('pUnit').value = g.unit; $('pPack').value = g.packOf > 1 ? g.packOf : ''; } }
  ['pSize', 'pUnit', 'pPack'].forEach((k) => $(k).addEventListener('input', () => { sizeTouched = true; showSize(); }));
  $('pName').addEventListener('input', sizeFromName);
  showSize();
  // Show a suggested selling price (cost + 20%) as a hint; never type into the field.
  $('pCost').addEventListener('input', () => {
    const c = parseMoney($('pCost').value);
    $('pPrice').placeholder = c != null ? `Suggested ${centsToInput(Math.round(c * 1.2))}` : '0.00';
  });
  if (edit) {
    $('pArchive').onclick = () => busy($('pArchive'), async () => {
      await setProductActive(p.id, p.active === false);
      toast(p.active === false ? 'Product restored.' : 'Product archived. It stays in the history and reports.');
      closeModal();
    });
  }
  $('pForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const sup = data.suppliers.find((s) => s.id === $('pSupplier').value);
    const item = {
      id: p?.id, name: $('pName').value, barcode: $('pBarcode').value.trim(), category: $('pCategory').value,
      subcategory: $('pCategory').value ? $('pSub').value : '',
      size: parseFloat($('pSize').value) > 0 ? parseFloat($('pSize').value) : 0,
      unit: $('pUnit').value, packOf: parseInt($('pPack').value, 10) > 1 ? parseInt($('pPack').value, 10) : 0,
      supplierId: sup?.id || '', supplierName: sup?.name || '',
      costCents: parseMoney($('pCost').value), priceCents: parseMoney($('pPrice').value),
      minStock: parseQty($('pMin').value, { allowZero: true }), targetStock: parseQty($('pTarget').value, { allowZero: true }),
    };
    let opening = 0;
    if (!edit) {
      opening = parseQty($('pStock').value || '0', { allowZero: true });
      if (opening == null) return showErr('pError', 'Opening stock must be a whole number.');
    }
    const err = validateProduct(item, data.products);
    if (err) return showErr('pError', err);
    if (item.priceCents < item.costCents && !confirm('The selling price is lower than the cost. Save anyway?')) return;
    busy($('pSave'), async () => {
      const expiry = !edit && $('pExpiry').value ? new Date($('pExpiry').value + 'T00:00:00') : null;
      await saveProduct(item, { openingStock: opening, expiresOn: expiry });
      toast(edit ? 'Product saved.' : `${item.name.trim()} added.`);
      closeModal();
    });
  });
}

function showErr(id, msg) {
  $(id).textContent = msg;
  $(id).classList.remove('hidden');
}

function productDetail(id) {
  const p = productById(id);
  if (!p) return;
  const moves = data.movements.filter((m) => m.productId === id).slice(0, 12);
  const lots = data.lots.filter((l) => l.productId === id).sort((a, b) => toDate(a.expiresOn) - toDate(b.expiresOn));
  const margin = p.priceCents ? Math.round(((p.priceCents - p.costCents) / p.priceCents) * 100) : 0;
  openModal(`
    <h2>${esc(p.name)}${adultTag(p)} ${p.active === false ? '<span class="pill">Archived</span>' : ''}</h2>
    ${isAdultOnly(p) ? '<div class="banner warn small">Sell only to buyers <b>18 years old and above</b>. Ask for an ID when unsure.</div>' : ''}
    <p class="muted">${esc([p.barcode || 'no barcode', categoryLabel(p), p.supplierName].filter(Boolean).join(' · '))}</p>
    <div class="kpis">
      <div class="kpi"><span class="muted">Size</span><b>${esc(formatSize(sizeOf(p)).split(' (')[0] || '—')}</b>${formatSize(sizeOf(p)).includes('(') ? `<span class="sub">${esc(formatSize(sizeOf(p)).split(' (')[1].replace(')', ''))}</span>` : ''}</div>
      <div class="kpi"><span class="muted">Stock</span><b class="stock ${stockState(p)}">${p.stock}</b></div>
      <div class="kpi"><span class="muted">Min / target</span><b>${p.minStock} / ${p.targetStock}</b></div>
      <div class="kpi"><span class="muted">Price · margin</span><b>${peso(p.priceCents)}</b><span class="sub">cost ${peso(p.costCents)} · ${margin}%${perUnitText(p) ? `<br>${perUnitText(p)}` : ''}</span></div>
      <div class="kpi"><span class="muted">Sold 30 days</span><b>${sold30()[id] || 0}</b></div>
    </div>
    ${lots.length ? `<h3>Batches with expiry</h3>${lots.map((l) => `<div class="list-item"><span>${dateOnly(l.expiresOn)}</span><b>${l.remaining} left</b></div>`).join('')}` : ''}
    <h3>Recent changes</h3>
    ${moves.length ? `<table class="table"><tbody>${moves.map((m) => `<tr><td>${when(m.at)}<span class="sub">${esc(m.by || '')}</span></td><td>${esc(MOVEMENT_LABELS[m.type] || m.type)}</td>
      <td class="num ${m.qty >= 0 ? 'plus' : 'minus'}">${m.qty > 0 ? '+' : ''}${m.qty}</td><td class="num">${m.before} → ${m.after}</td></tr>`).join('')}</tbody></table>`
      : '<p class="muted">No stock changes in the last 60 days.</p>'}
    <div class="form-actions">
      ${manager() ? '<button class="btn" id="dEdit">Edit</button>' : ''}
      ${p.active !== false ? `<button class="btn" id="dIn">Stock in</button><button class="btn" id="dCount">Count</button><button class="btn primary" id="dOut">Stock out</button>` : ''}
    </div>`);
  if ($('dEdit')) $('dEdit').onclick = () => productForm(p);
  if ($('dIn')) {
    $('dIn').onclick = () => { closeModal(); ui.stockInDraft = { lines: [{ productId: id, qty: '', cost: centsToInput(p.costCents), expiry: '' }] }; go('stock-in'); };
    $('dOut').onclick = () => { closeModal(); ui.outMode = 'out'; ui.outProduct = id; go('stock-out'); };
    $('dCount').onclick = () => { closeModal(); ui.outMode = 'count'; ui.outProduct = id; go('stock-out'); };
  }
}

// ================================================================ stock in

function renderStockIn(v) {
  const draft = ui.stockInDraft ?? { lines: [] };
  ui.stockInDraft = null;
  const state = { ref: uid(), lines: draft.lines.map((l) => ({ ...l })) };
  const sups = data.suppliers.filter((s) => s.active !== false).sort((a, b) => a.name.localeCompare(b.name));
  v.innerHTML = `
    <div class="card">
      <div class="grid3">
        <label>Supplier<select id="siSupplier"><option value="">— None —</option>${sups.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></label>
        <label>Receipt / invoice no.<input id="siRef" maxlength="40" placeholder="optional"></label>
        <label>Date received<span class="star">*</span><input id="siDate" type="date" value="${isoDate(new Date())}" max="${isoDate(new Date())}"></label>
      </div>
      <h3>Add items</h3>
      <div id="siPicker"></div>
      <p class="muted small">Tip: a USB barcode scanner works here — scan, and the item is added.</p>
    </div>
    <div class="card flush" style="margin-top:14px">
      <table class="table lines"><thead><tr><th>#</th><th>Product</th><th class="num">Qty</th><th class="num">Unit cost ₱</th><th>Expiry (optional)</th><th class="num">Line total</th><th></th></tr></thead>
      <tbody id="siLines"></tbody><tfoot><tr><td colspan="5">Total</td><td class="num" id="siTotal">₱0.00</td><td></td></tr></tfoot></table>
    </div>
    <div id="siMissing" class="banner bad hidden" style="margin-top:14px"></div>
    <div class="form-actions">
      <button class="btn" id="siClear">Clear</button>
      <button class="btn primary" id="siSave">Save stock in</button>
    </div>`;

  const draw = () => {
    $('siLines').innerHTML = state.lines.length
      ? state.lines.map((l, i) => {
        const p = productById(l.productId);
        const q = parseQty(l.qty), c = parseMoney(l.cost);
        return `<tr data-i="${i}"><td>${i + 1}</td><td class="w-name"><b>${esc(p?.name || '?')}</b><span class="sub">Stock now ${p?.stock ?? '?'}</span></td>
          <td class="num"><input class="qty ${l.qty !== '' && q == null ? 'bad' : ''}" inputmode="numeric" value="${esc(l.qty)}" style="width:80px" placeholder="0"></td>
          <td class="num"><input class="cost ${l.cost !== '' && c == null ? 'bad' : ''}" inputmode="decimal" value="${esc(l.cost)}" style="width:110px"></td>
          <td><input class="exp" type="date" value="${esc(l.expiry)}" min="${isoDate(new Date())}"></td>
          <td class="num">${q != null && c != null ? peso(q * c) : '—'}</td>
          <td><button class="btn sm danger rm" title="Remove">✕</button></td></tr>`;
      }).join('')
      : '<tr><td colspan="7" class="empty">No items yet. Search or scan a product above.</td></tr>';
    const total = state.lines.reduce((s, l) => s + ((parseQty(l.qty) ?? 0) * (parseMoney(l.cost) ?? 0)), 0);
    $('siTotal').textContent = peso(total);
    $('siLines').querySelectorAll('tr[data-i]').forEach((tr) => {
      const l = state.lines[Number(tr.dataset.i)];
      tr.querySelector('.qty').oninput = (e) => { l.qty = e.target.value; updateTotals(); };
      tr.querySelector('.cost').oninput = (e) => { l.cost = e.target.value; updateTotals(); };
      tr.querySelector('.exp').onchange = (e) => { l.expiry = e.target.value; };
      tr.querySelector('.rm').onclick = () => { state.lines.splice(Number(tr.dataset.i), 1); draw(); };
    });
  };
  const updateTotals = () => {
    const total = state.lines.reduce((s, l) => s + ((parseQty(l.qty) ?? 0) * (parseMoney(l.cost) ?? 0)), 0);
    $('siTotal').textContent = peso(total);
    $('siLines').querySelectorAll('tr[data-i]').forEach((tr) => {
      const l = state.lines[Number(tr.dataset.i)];
      const q = parseQty(l.qty), c = parseMoney(l.cost);
      tr.querySelector('.qty').classList.toggle('bad', l.qty !== '' && q == null);
      tr.querySelector('.cost').classList.toggle('bad', l.cost !== '' && c == null);
      tr.children[5].textContent = q != null && c != null ? peso(q * c) : '—';
    });
  };
  const input = picker($('siPicker'), (p) => {
    const same = state.lines.find((l) => l.productId === p.id && !l.expiry);
    if (same) same.qty = String((parseQty(same.qty) ?? 0) + 1);
    else state.lines.push({ productId: p.id, qty: '1', cost: centsToInput(p.costCents), expiry: '' });
    draw();
    input.focus();
  });
  draw();
  $('siClear').onclick = () => { state.lines = []; state.ref = uid(); draw(); };
  $('siSave').onclick = () => {
    const missing = [];
    const lines = state.lines.map((l, i) => {
      const q = parseQty(l.qty), c = parseMoney(l.cost), need = [];
      if (q == null) need.push('quantity');
      if (c == null) need.push('unit cost');
      if (need.length) missing.push(`Item ${i + 1}: ${need.join(', ')}`);
      return { productId: l.productId, qty: q, unitCostCents: c, expiresOn: l.expiry ? new Date(l.expiry + 'T00:00:00') : null };
    });
    const box = $('siMissing');
    if (!lines.length) { box.textContent = 'Add at least one item.'; box.classList.remove('hidden'); return; }
    if (missing.length) { box.innerHTML = '<b>Still to fill in:</b><br>' + missing.map(esc).join('<br>'); box.classList.remove('hidden'); return; }
    box.classList.add('hidden');
    const sup = data.suppliers.find((s) => s.id === $('siSupplier').value);
    const day = $('siDate').value ? new Date($('siDate').value + 'T' + new Date().toTimeString().slice(0, 8)) : new Date();
    busy($('siSave'), async () => {
      const r = await stockIn({ clientRef: state.ref, supplierId: sup?.id || '', supplierName: sup?.name || '', refNo: $('siRef').value.trim(), date: day, lines });
      toast(r.duplicate ? 'This stock in was already saved.' : `Stock in saved: ${lines.length} item(s), ${peso(r.total)}.`);
      state.lines = [];
      state.ref = uid();
      $('siRef').value = '';
      draw();
    });
  };
}

// =============================================================== stock out

function renderStockOut(v) {
  let chosen = ui.outProduct ? productById(ui.outProduct) : null;
  ui.outProduct = null;
  let reason = 'sale';
  v.innerHTML = `
    <div class="seg" style="margin-bottom:14px">
      <button data-m="out" class="${ui.outMode === 'out' ? 'active' : ''}">Stock out</button>
      <button data-m="count" class="${ui.outMode === 'count' ? 'active' : ''}">Count correction</button>
    </div>
    <div class="card" style="max-width:640px">
      <label>Product<span class="star">*</span></label><div id="soPicker"></div><div id="soChosen"></div>
      <div id="outFields" class="${ui.outMode === 'out' ? '' : 'hidden'}">
        <label>What happened?<span class="star">*</span></label>
        <div class="seg" id="soReason" style="margin-top:6px">${Object.entries(OUT_REASONS).map(([k, l]) => `<button type="button" data-r="${k}" class="${k === reason ? 'active' : ''}">${l}</button>`).join('')}</div>
        <label>Quantity<span class="star">*</span><input id="soQty" inputmode="numeric" placeholder="0"></label>
      </div>
      <div id="countFields" class="${ui.outMode === 'count' ? '' : 'hidden'}">
        <label>Real count on the shelf and storeroom<span class="star">*</span><input id="soCount" inputmode="numeric" placeholder="0"></label>
        <p class="muted small">Moving items from the storeroom to the display does not change the stock — no need to record it.</p>
      </div>
      <label id="noteLabel">Note <span class="muted" id="noteHint">(optional)</span><input id="soNote" maxlength="120"></label>
      <p id="soError" class="error hidden"></p>
      <div class="form-actions"><button class="btn primary" id="soSave">${ui.outMode === 'out' ? 'Record stock out' : 'Save count'}</button></div>
    </div>`;
  const hint = () => {
    const required = ui.outMode === 'count' || reason === 'used';
    $('noteHint').textContent = required ? '(required: reason)' : '(optional)';
  };
  const showChosen = () => {
    $('soChosen').innerHTML = chosen
      ? `<div class="chosen"><span><b>${esc(chosen.name)}</b><span class="sub">${esc(chosen.barcode || 'no barcode')}</span></span><span>Stock <b class="stock ${stockState(chosen)}">${chosen.stock}</b></span></div>` : '';
  };
  picker($('soPicker'), (p) => { chosen = p; showChosen(); ($('soQty').offsetParent ? $('soQty') : $('soCount')).focus(); });
  showChosen();
  hint();
  v.querySelectorAll('[data-m]').forEach((b) => (b.onclick = () => { ui.outMode = b.dataset.m; ui.outProduct = chosen?.id; renderStockOut(v); }));
  v.querySelectorAll('[data-r]').forEach((b) => (b.onclick = () => {
    reason = b.dataset.r;
    v.querySelectorAll('[data-r]').forEach((x) => x.classList.toggle('active', x === b));
    hint();
  }));
  $('soSave').onclick = () => {
    $('soError').classList.add('hidden');
    if (!chosen) return showErr('soError', 'Choose a product first.');
    const note = $('soNote').value;
    busy($('soSave'), async () => {
      if (ui.outMode === 'out') {
        const qty = parseQty($('soQty').value);
        if (qty == null) throw new AppError('Enter a quantity greater than zero.');
        const now = await stockOut({ productId: chosen.id, reason, qty, note });
        toast(`${OUT_REASONS[reason]}: ${qty} × ${chosen.name}. Stock now ${now}.`);
        $('soQty').value = '';
      } else {
        const counted = parseQty($('soCount').value, { allowZero: true });
        if (counted == null) throw new AppError('Enter the real count (0 or more).');
        const diff = await countStock({ productId: chosen.id, counted, note });
        toast(diff === 0 ? 'The count matches the stock. Nothing changed.' : `Count saved: ${chosen.stock} → ${counted}.`);
        $('soCount').value = '';
      }
      $('soNote').value = '';
      chosen = productById(chosen.id) || chosen;
      setTimeout(() => { chosen = productById(chosen.id) || chosen; showChosen(); }, 400);
    }).catch(fail);
  };
}

// ================================================================= restock

function renderRestock(v) {
  const budget = parseMoney(ui.budget);
  const plan = planRestock(active(), sold30(), budget && budget > 0 ? budget : Infinity);
  $('pageActions').innerHTML = '<button class="btn" id="rsCsv">Export CSV</button><button class="btn" onclick="window.print()">Print</button>' +
    (plan.items.length ? '<button class="btn primary" id="rsBuy">I bought these → Stock in</button>' : '');
  v.innerHTML = `
    <div class="toolbar"><label style="margin:0;display:flex;align-items:center;gap:8px">Budget ₱ <input id="rsBudget" inputmode="decimal" style="width:140px" value="${esc(ui.budget)}" placeholder="no limit"></label></div>
    <div class="banner ${plan.needed ? '' : 'ok'}">${plan.needed
      ? `<b>Yes, restock now:</b> ${plan.items.length} product(s) for <b>${peso(plan.total)}</b>${plan.short ? ` · ${plan.short} product(s) not fully covered by the budget` : ''}.`
      : '<b>Not yet.</b> Every product has enough stock for the next 7 days.'}</div>
    ${plan.items.length ? `<div class="card flush"><table class="table"><thead><tr><th class="num">Buy</th><th>Product</th><th class="num">Stock</th><th class="num">Sells / day</th><th class="num">Unit cost</th><th class="num">Cost</th><th>Why</th></tr></thead><tbody>
      ${plan.items.map((it) => `<tr class="click" data-p="${it.p.id}"><td class="num"><b>${it.buy}</b></td><td>${esc(it.p.name)}<span class="sub">${esc(it.p.supplierName || '')}</span></td>
        <td class="num"><span class="stock ${stockState(it.p)}">${it.stock}</span></td><td class="num">${it.speed.toFixed(1)}</td>
        <td class="num">${peso(it.unit)}</td><td class="num">${peso(it.buy * it.unit)}</td><td>${esc(it.why)}</td></tr>`).join('')}
      </tbody><tfoot><tr><td colspan="5">Total</td><td class="num">${peso(plan.total)}</td><td></td></tr></tfoot></table></div>` : ''}
    <p class="muted small" style="margin-top:12px">How it is calculated: sales speed = units sold in the last 30 days ÷ 30. A product needs restocking when its stock is at or below the minimum, or it runs out within 7 days. Buy quantity = the larger of (target − stock) and (14 days of sales − stock). Within the budget, the app first buys what each product needs for 7 days, then tops up: out of stock first, then fewest days left, then best sellers.</p>`;
  const b = $('rsBudget');
  b.onchange = () => { ui.budget = b.value; renderRestock(v); };
  v.querySelectorAll('[data-p]').forEach((r) => (r.onclick = () => productDetail(r.dataset.p)));
  $('rsCsv').onclick = () => download('tindalens_restock.csv', [
    ['Buy', 'Product', 'Supplier', 'Stock', 'Sells per day', 'Unit cost', 'Cost', 'Why'],
    ...plan.items.map((it) => [it.buy, it.p.name, it.p.supplierName || '', it.stock, it.speed.toFixed(1), (it.unit / 100).toFixed(2), (it.buy * it.unit / 100).toFixed(2), it.why]),
    ['', 'TOTAL', '', '', '', '', (plan.total / 100).toFixed(2), ''],
  ]);
  if ($('rsBuy')) {
    $('rsBuy').onclick = () => {
      ui.stockInDraft = { lines: plan.items.map((it) => ({ productId: it.p.id, qty: String(it.buy), cost: centsToInput(it.unit), expiry: '' })) };
      go('stock-in');
    };
  }
}

// ================================================================ expiring

function renderExpiring(v) {
  const now = startOfDay(new Date());
  const lots = [...data.lots].sort((a, b) => toDate(a.expiresOn) - toDate(b.expiresOn));
  const days = (l) => Math.round((startOfDay(toDate(l.expiresOn)) - now) / 86400000);
  v.innerHTML = lots.length ? `
    <p class="muted">Batches saved with an expiry date. Sell the ones that expire first; when a batch has expired, remove it from stock.</p>
    <div class="card flush"><table class="table"><thead><tr><th>Product</th><th>Expires</th><th class="num">Left</th><th>Status</th><th></th></tr></thead><tbody>
    ${lots.map((l) => {
      const d = days(l);
      const pill = d < 0 ? `<span class="pill bad">Expired ${-d} day(s) ago</span>` : d === 0 ? '<span class="pill bad">Expires today</span>'
        : d <= 7 ? `<span class="pill warn">${d} day(s) left</span>` : `<span class="pill good">${d} days left</span>`;
      return `<tr><td><b>${esc(l.productName)}</b></td><td>${dateOnly(l.expiresOn)}</td><td class="num">${l.remaining}</td><td>${pill}</td>
        <td class="num">${d <= 0 ? `<button class="btn sm danger" data-x="${l.id}">Remove from stock</button>` : ''}</td></tr>`;
    }).join('')}</tbody></table></div>`
    : '<div class="card empty">No batches with an expiry date. Add an expiry date when you record a stock in.</div>';
  v.querySelectorAll('[data-x]').forEach((b) => (b.onclick = () => {
    const lot = data.lots.find((l) => l.id === b.dataset.x);
    if (!lot || !confirm(`Remove ${lot.remaining} × ${lot.productName} from stock as expired?`)) return;
    busy(b, async () => { const q = await expireLot(lot); toast(`${q} × ${lot.productName} removed as expired.`); });
  }));
}

// ================================================================= history

function renderHistory(v) {
  const range = ui.histRange;
  const source = range?.rows ?? data.movements;
  const q = ui.histSearch.trim().toLowerCase();
  const types = ui.histType ? ui.histType.split(',') : null;
  const rows = source.filter((m) => (!types || types.includes(m.type)) && (!q || String(m.productName).toLowerCase().includes(q)));
  $('pageActions').innerHTML = '<button class="btn" id="hCsv">Export CSV</button>';
  v.innerHTML = `
    <div class="toolbar">
      <input type="search" id="hSearch" placeholder="Search product" value="${esc(ui.histSearch)}">
      <select id="hType"><option value="">All changes</option>
        ${[['sale', 'Sold'], ['purchase', 'Stock in'], ['damaged,expired', 'Damaged & expired'], ['used', 'Used / other'], ['adjust_in,adjust_out', 'Count corrections'], ['opening', 'Opening stock']]
          .map(([k, l]) => `<option value="${k}" ${k === ui.histType ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <input type="date" id="hFrom" value="${range ? range.from : ''}" title="From"> <input type="date" id="hTo" value="${range ? range.to : ''}" title="To">
      <button class="btn" id="hLoad">Show dates</button>${range ? '<button class="btn" id="hReset">Last 60 days</button>' : ''}
    </div>
    <p class="muted small">${range ? `${dateOnly(range.from)} to ${dateOnly(range.to)}` : 'Last 60 days'} · ${rows.length} change(s)</p>
    <div class="card flush">${rows.length ? `<table class="table"><thead><tr><th>When</th><th>Product</th><th>Change</th><th class="num">Qty</th><th class="num">Stock</th><th>By</th><th>Note</th></tr></thead><tbody>
      ${rows.slice(0, 500).map((m) => `<tr><td>${when(m.at)}</td><td>${esc(m.productName)}</td><td>${esc(MOVEMENT_LABELS[m.type] || m.type)}</td>
        <td class="num ${m.qty >= 0 ? 'plus' : 'minus'}">${m.qty > 0 ? '+' : ''}${m.qty}</td><td class="num">${m.before} → ${m.after}</td>
        <td>${esc(m.by || '')}</td><td>${esc(m.note || '')}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">No stock changes found.</div>'}</div>`;
  const s = $('hSearch');
  s.oninput = () => { ui.histSearch = s.value; renderHistory(v); const n = $('hSearch'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); };
  $('hType').onchange = (e) => { ui.histType = e.target.value; renderHistory(v); };
  $('hLoad').onclick = () => busy($('hLoad'), async () => {
    const from = $('hFrom').value, to = $('hTo').value;
    if (!from || !to || to < from) throw new AppError('Choose a From date and a To date.');
    const rows2 = await movementsBetween(new Date(from + 'T00:00:00'), addDays(new Date(to + 'T00:00:00'), 1));
    ui.histRange = { from, to, rows: rows2 };
    renderHistory(v);
  });
  if ($('hReset')) $('hReset').onclick = () => { ui.histRange = null; renderHistory(v); };
  $('hCsv').onclick = () => download('tindalens_stock_history.csv', [
    ['When', 'Product', 'Change', 'Qty', 'Before', 'After', 'Unit cost', 'Price', 'By', 'Note'],
    ...rows.map((m) => [toDate(m.at)?.toLocaleString('en-PH') ?? '', m.productName, MOVEMENT_LABELS[m.type] || m.type, m.qty, m.before, m.after,
      ((m.unitCostCents || 0) / 100).toFixed(2), ((m.priceCents || 0) / 100).toFixed(2), m.by || '', m.note || '']),
  ]);
}

// ================================================================= reports

async function renderReports(v) {
  $('pageActions').innerHTML = '<button class="btn" onclick="window.print()">Print</button><button class="btn" id="rCsv">Export CSV</button>';
  v.innerHTML = `
    <div class="toolbar">
      <div class="seg">${[['today', 'Today'], ['week', 'Last 7 days'], ['month', 'This month'], ['30', 'Last 30 days']].map(([k, l]) => `<button data-q="${k}">${l}</button>`).join('')}</div>
      <input type="date" id="rFrom" value="${ui.reportFrom}"> to <input type="date" id="rTo" value="${ui.reportTo}">
      <button class="btn primary" id="rRun">Show</button>
    </div>
    <div id="rBody"><div class="empty">Loading…</div></div>`;
  const today = new Date();
  const presets = {
    today: [today, today], week: [addDays(today, -6), today],
    month: [new Date(today.getFullYear(), today.getMonth(), 1), today], 30: [addDays(today, -29), today],
  };
  v.querySelectorAll('[data-q]').forEach((b) => (b.onclick = () => {
    const [f, t] = presets[b.dataset.q];
    ui.reportFrom = isoDate(f); ui.reportTo = isoDate(t);
    $('rFrom').value = ui.reportFrom; $('rTo').value = ui.reportTo;
    run();
  }));
  $('rRun').onclick = () => { ui.reportFrom = $('rFrom').value; ui.reportTo = $('rTo').value; run(); };
  let last = null;
  $('rCsv').onclick = () => {
    if (!last) return;
    download(`tindalens_report_${ui.reportFrom}_${ui.reportTo}.csv`, [
      ['Report', `${ui.reportFrom} to ${ui.reportTo}`], [],
      ['Units sold', last.salesUnits], ['Sales', (last.revenue / 100).toFixed(2)], ['Cost of goods sold', (last.cogs / 100).toFixed(2)],
      ['Gross profit', (last.profit / 100).toFixed(2)], ['Stock in (purchases)', (last.purchaseCost / 100).toFixed(2)],
      ['Damaged & expired (cost)', (last.writeOffCost / 100).toFixed(2)], [],
      ['Product', 'Units sold', 'Sales', 'Profit'],
      ...last.top.map((t) => [t.name, t.units, (t.revenue / 100).toFixed(2), (t.profit / 100).toFixed(2)]),
      [], ['Category', 'Sub-category', 'Units sold', 'Sales', 'Profit'],
      ...salesByCategory(last.top).flatMap((c) => [[c.name, '', c.units, (c.revenue / 100).toFixed(2), (c.profit / 100).toFixed(2)],
        ...c.subs.map((x) => [c.name, x.name, x.units, (x.revenue / 100).toFixed(2), (x.profit / 100).toFixed(2)])]),
    ]);
  };
  async function run() {
    const body = $('rBody');
    if (!ui.reportFrom || !ui.reportTo || ui.reportTo < ui.reportFrom) { body.innerHTML = '<div class="banner bad">Choose a valid date range.</div>'; return; }
    body.innerHTML = '<div class="empty">Loading…</div>';
    try {
      const rows = await movementsBetween(new Date(ui.reportFrom + 'T00:00:00'), addDays(new Date(ui.reportTo + 'T00:00:00'), 1));
      const r = (last = summarize(rows));
      const soldIds = new Set(r.top.map((t) => t.id));
      const slow = active().filter((p) => !soldIds.has(p.id) && p.stock > 0).sort((a, b) => b.stock * b.costCents - a.stock * a.costCents).slice(0, 10);
      const margin = r.revenue ? Math.round((r.profit / r.revenue) * 100) : 0;
      body.innerHTML = `
        <div class="kpis">
          <div class="kpi"><span class="muted">Units sold</span><b>${r.salesUnits}</b></div>
          <div class="kpi good"><span class="muted">Sales</span><b>${peso(r.revenue)}</b></div>
          <div class="kpi"><span class="muted">Gross profit</span><b>${peso(r.profit)}</b><span class="sub">${margin}% margin</span></div>
          <div class="kpi"><span class="muted">Stock in (purchases)</span><b>${peso(r.purchaseCost)}</b><span class="sub">${r.purchaseUnits} units</span></div>
          <div class="kpi ${r.writeOffUnits ? 'warn' : ''}"><span class="muted">Damaged & expired</span><b>${peso(r.writeOffCost)}</b><span class="sub">${r.writeOffUnits} units</span></div>
        </div>
        ${categorySalesCard(r.top)}
        <div class="cols">
          <div class="card flush"><h2 style="padding:16px 16px 0">Best sellers</h2>${r.top.length ? `<table class="table"><thead><tr><th>Product</th><th class="num">Units</th><th class="num">Sales</th><th class="num">Profit</th></tr></thead><tbody>
            ${r.top.slice(0, 15).map((t) => `<tr><td>${esc(t.name)}</td><td class="num">${t.units}</td><td class="num">${peso(t.revenue)}</td><td class="num">${peso(t.profit)}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">No sales in this period.</div>'}</div>
          <div class="card"><h2>Not sold in this period</h2>${slow.length ? slow.map((p) => `<div class="list-item"><span>${esc(p.name)}</span><span class="muted">${p.stock} in stock · ${peso(p.stock * p.costCents)}</span></div>`).join('') : '<p class="muted">Every product in stock sold at least once.</p>'}</div>
        </div>`;
    } catch (e) {
      body.innerHTML = `<div class="banner bad">${esc(friendly(e))}</div>`;
    }
  }
  run();
}

/** Sales of a period per main category and sub-category, biggest first. */
function salesByCategory(top) {
  const mains = {};
  for (const t of top) {
    const p = productById(t.id);
    const m = p?.category || 'No category', sb = p?.subcategory || 'No sub-category';
    const c = (mains[m] ||= { name: m, units: 0, revenue: 0, profit: 0, subs: {} });
    const x = (c.subs[sb] ||= { name: sb, units: 0, revenue: 0, profit: 0 });
    for (const o of [c, x]) { o.units += t.units; o.revenue += t.revenue; o.profit += t.profit; }
  }
  return Object.values(mains).map((c) => ({ ...c, subs: Object.values(c.subs).sort((a, b) => b.revenue - a.revenue) }))
    .sort((a, b) => b.revenue - a.revenue);
}

function categorySalesCard(top) {
  const cats = salesByCategory(top);
  if (!cats.length) return '';
  const total = cats.reduce((n, c) => n + c.revenue, 0) || 1, max = cats[0].revenue || 1;
  const bar = (o, cls = '') => `<div class="cbar ${cls}"><span style="width:${Math.max(2, (o.revenue / max) * 100)}%"></span></div>`;
  return `<div class="card csales"><h2>Sales by category</h2><p class="muted small">Tap a category to see its sub-categories.</p>
    ${cats.map((c, i) => `<details class="crow" ${i === 0 ? 'open' : ''}><summary>
        <span class="cname">${esc(c.name)}</span>${bar(c)}<span class="num"><b>${peso(c.revenue)}</b><span class="sub">${Math.round((c.revenue / total) * 100)}% · ${c.units} sold</span></span></summary>
        ${c.subs.map((x) => `<div class="csub"><span class="cname">${esc(x.name)}</span>${bar(x, 'light')}<span class="num">${peso(x.revenue)}<span class="sub">${x.units} sold · profit ${peso(x.profit)}</span></span></div>`).join('')}
      </details>`).join('')}</div>`;
}

// ====================================================== suppliers, categories

function namedList(v, kind, title, fields) {
  const rows = [...data[kind]].sort((a, b) => a.name.localeCompare(b.name));
  $('pageActions').innerHTML = `<button class="btn primary" id="nAdd">+ Add ${title.toLowerCase()}</button>`;
  v.innerHTML = `<div class="card flush">${rows.length ? `<table class="table"><thead><tr><th>Name</th>${fields.map((f) => `<th>${f[1]}</th>`).join('')}<th>Products</th><th>Status</th></tr></thead><tbody>
    ${rows.map((r) => `<tr class="click" data-id="${r.id}"><td><b>${esc(r.name)}</b></td>${fields.map((f) => `<td>${esc(r[f[0]] || '')}</td>`).join('')}
      <td>${data.products.filter((p) => (kind === 'suppliers' ? p.supplierId === r.id : p.category === r.name) && p.active !== false).length}</td>
      <td>${r.active === false ? '<span class="pill">Hidden</span>' : '<span class="pill good">Active</span>'}</td></tr>`).join('')}</tbody></table>`
    : `<div class="empty">No ${kind} yet.</div>`}</div>`;
  const form = (item = {}) => {
    openModal(`<h2>${item.id ? 'Edit' : 'Add'} ${title.toLowerCase()}</h2><form id="nForm">
      <label>Name<span class="star">*</span><input id="nName" maxlength="60" value="${esc(item.name || '')}"></label>
      ${fields.map((f) => `<label>${f[1]}<input id="n_${f[0]}" maxlength="80" value="${esc(item[f[0]] || '')}"></label>`).join('')}
      ${item.id ? `<label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="nActive" style="width:auto" ${item.active !== false ? 'checked' : ''}> Active (shown in lists)</label>` : ''}
      <p id="nError" class="error hidden"></p>
      <div class="form-actions"><button type="button" class="btn" id="nCancel">Cancel</button><button class="btn primary" id="nSave">Save</button></div></form>`);
    $('nCancel').onclick = closeModal;
    $('nForm').onsubmit = (e) => {
      e.preventDefault();
      const name = $('nName').value.trim();
      const dup = data[kind].find((x) => x.id !== item.id && x.name.trim().toLowerCase() === name.toLowerCase());
      if (dup) return showErr('nError', `"${dup.name}" already exists.`);
      const out = { id: item.id, name };
      fields.forEach((f) => (out[f[0]] = $('n_' + f[0]).value.trim()));
      if (item.id) out.active = $('nActive').checked;
      busy($('nSave'), async () => { await saveNamed(kind, out); toast('Saved.'); closeModal(); });
    };
  };
  $('nAdd').onclick = () => form();
  v.querySelectorAll('[data-id]').forEach((r) => (r.onclick = () => form(data[kind].find((x) => x.id === r.dataset.id))));
}

function renderSuppliers(v) { namedList(v, 'suppliers', 'Supplier', [['contact', 'Contact person'], ['phone', 'Phone'], ['notes', 'Notes']]); }
function renderCategories(v) {
  const prods = data.products.filter((p) => p.active !== false);
  const count = (m, sub) => prods.filter((p) => p.category === m && (sub === undefined || (p.subcategory || '') === sub)).length;
  const mains = [...new Set([...mainCats().map((c) => c.name), ...prods.map((p) => p.category).filter(Boolean)])].sort();
  const missing = (() => {
    const have = new Set(data.categories.map((c) => `${c.parent || ''}/${c.name}`.toLowerCase()));
    return suggestedTaxonomyCount((k) => have.has(k.toLowerCase()));
  })();
  const unsorted = prods.filter((p) => !p.subcategory || !p.category);
  const emptySubs = TAXONOMY.flatMap((t) => t.subs.map(([sb]) => [t.main, sb])).filter(([m, sb]) => !count(m, sb));
  $('pageActions').innerHTML = `<button class="btn" id="cSub">+ Sub-category</button><button class="btn primary" id="cMain">+ Main category</button>`;
  v.innerHTML = `
    ${missing ? `<div class="banner row"><div><b>${missing} suggested categories are not in your store yet.</b><br><span class="muted">Ready-made main and sub-categories for sari-sari stores, 7-Eleven and OSAVE. Nothing you made is changed.</span></div><button class="btn primary" id="cPreset">Add them</button></div>` : ''}
    ${emptySubs.length && manager() ? `<div class="banner row"><div><b>${emptySubs.length} sub-categor${emptySubs.length === 1 ? 'y has' : 'ies have'} no products yet.</b><br><span class="muted">For a demo, add sample products with 35 days of deliveries and sales so every category has data. Your own products are not changed. Sample records stay in the history.</span></div><button class="btn primary" id="cDemo">Add sample products</button></div>` : ''}
    ${unsorted.length ? `<div class="banner row warn"><div><b>${unsorted.length} product(s) have no sub-category.</b><br><span class="muted">TindaLens can suggest one from each product's name. You check the list before anything is saved.</span></div><button class="btn primary" id="cSort">Sort them</button></div>` : ''}
    <div class="cat-grid">
      ${mains.map((m) => {
        const doc = data.categories.find((c) => !(c.parent || '') && c.name === m);
        const subs = [...new Set([...subCats(m).map((c) => c.name), ...prods.filter((p) => p.category === m).map((p) => p.subcategory).filter(Boolean)])].sort();
        const none = count(m, '');
        return `<div class="card cat-card">
          <div class="cat-head"><button class="cat-title" data-open="${esc(m)}"><b>${esc(m)}</b><span class="muted">${count(m)} product(s) ›</span></button>
            ${doc ? `<button class="btn small" data-edit="${doc.id}">Edit</button>` : '<span class="pill">not saved</span>'}</div>
          <div class="cat-subs">
            ${subs.map((sb) => `<button class="cat-chip" data-open="${esc(m + '/' + sb)}" title="See the ${esc(sb)} products">${esc(sb)} <span>${count(m, sb)}</span></button>`).join('')}
            <button class="cat-chip add" data-newsub="${esc(m)}">+ Add</button>
          </div>
          ${none ? `<button class="link small" data-open="${esc(m)}/">${none} product(s) with no sub-category ›</button>` : ''}
        </div>`;
      }).join('') || '<div class="empty">No categories yet. Tap <b>Add them</b> above or <b>+ Main category</b>.</div>'}
    </div>
    ${data.categories.some((c) => c.active === false) ? `<p class="muted small">Hidden: ${data.categories.filter((c) => c.active === false).map((c) => `<a href="#" data-edit="${c.id}">${esc(c.parent ? c.parent + ' › ' : '')}${esc(c.name)}</a>`).join(', ')}</p>` : ''}`;
  const form = (item = {}) => {
    const isSub = item.parent !== undefined ? !!item.parent : false;
    const mainsList = mainCats().map((c) => c.name);
    openModal(`<h2>${item.id ? 'Edit' : 'Add'} ${isSub ? 'sub-category' : 'main category'}</h2><form id="cForm">
      ${isSub ? `<label>Main category<span class="star">*</span><select id="cParent">${mainsList.map((m) => `<option ${m === item.parent ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select></label>` : ''}
      <label>Name<span class="star">*</span><input id="cName" maxlength="40" value="${esc(item.name || '')}" placeholder="${isSub ? 'e.g. Softdrinks' : 'e.g. Beverages'}"></label>
      ${item.id ? `<label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="cActive" style="width:auto" ${item.active !== false ? 'checked' : ''}> Active (shown in lists)</label>
        <p class="muted small">${isSub ? count(item.parent, item.name) : count(item.name)} product(s) use it. A new name is copied to them.</p>` : ''}
      <p id="cError" class="error hidden"></p>
      <div class="form-actions"><button type="button" class="btn" id="cCancel">Cancel</button><button class="btn primary" id="cSave">Save</button></div></form>`);
    $('cCancel').onclick = closeModal;
    $('cForm').onsubmit = (e) => {
      e.preventDefault();
      const name = $('cName').value.trim(), parent = isSub ? $('cParent').value : '';
      if (!name) return showErr('cError', 'Enter a name.');
      if (isSub && !parent) return showErr('cError', 'Add a main category first.');
      const dup = data.categories.find((x) => x.id !== item.id && (x.parent || '') === parent && x.name.trim().toLowerCase() === name.toLowerCase());
      if (dup) return showErr('cError', `"${dup.name}" already exists${parent ? ' in ' + parent : ''}.`);
      const out = { id: item.id, name, parent };
      if (item.id) out.active = $('cActive').checked;
      busy($('cSave'), async () => { await saveCategory(out, { products: data.products, all: data.categories }); toast('Saved.'); closeModal(); });
    };
  };
  $('cMain').onclick = () => form({ parent: '' });
  $('cSub').onclick = () => (mainCats().length ? form({ parent: mainCats()[0].name }) : toast('Add a main category first.', true));
  v.querySelectorAll('[data-edit]').forEach((b) => (b.onclick = (e) => { e.preventDefault(); const c = data.categories.find((x) => x.id === b.dataset.edit); form({ ...c, parent: c.parent || '' }); }));
  v.querySelectorAll('[data-newsub]').forEach((b) => (b.onclick = () => form({ parent: b.dataset.newsub, name: b.dataset.name || '' })));
  v.querySelectorAll('[data-open]').forEach((b) => (b.onclick = () => {
    const val = b.dataset.open, i = val.indexOf('/');
    categoryProducts(i < 0 ? val : val.slice(0, i), i < 0 ? null : val.slice(i + 1), form);
  }));
  if ($('cPreset')) $('cPreset').onclick = () => busy($('cPreset'), async () => { const n = await addSuggestedCategories(data.categories); toast(`${n} categories added.`); });
  if ($('cSort')) $('cSort').onclick = () => sortProductsDialog(unsorted);
  if ($('cDemo')) $('cDemo').onclick = (e) => {
    if (!confirm('Add sample products to the empty categories?\n\nOnly products that this store does not have yet are added, with 35 days of deliveries and sales. Sample records stay in the history and cannot be deleted.')) return;
    const btn = e.currentTarget;
    busy(btn, async () => {
      const r = await loadSampleTopUp({ products: data.products, suppliers: data.suppliers, categories: data.categories },
        (n, t) => { btn.textContent = `Saving ${Math.round((n / t) * 100)}%…`; });
      toast(r.products ? `${r.products} sample products added, with ${r.movements} stock records.` : 'Every sample product is already in this store.');
    });
  };
}

/**
 * The products of a main category (sub = null), of one sub-category, or of a main
 * with no sub-category (sub = ''), sorted from the smallest size to the biggest.
 */
function categoryProducts(main, sub, editForm) {
  const s30 = sold30();
  const list = data.products
    .filter((p) => p.active !== false && p.category === main && (sub == null || (p.subcategory || '') === sub))
    .sort((a, b) => (a.subcategory || '').localeCompare(b.subcategory || '') || sizeValue(sizeOf(a)) - sizeValue(sizeOf(b)) || a.name.localeCompare(b.name));
  const title = sub == null ? main : sub === '' ? `${main} — no sub-category` : `${main} › ${sub}`;
  const doc = sub ? data.categories.find((c) => (c.parent || '') === main && c.name === sub) : sub == null ? data.categories.find((c) => !(c.parent || '') && c.name === main) : null;
  const units = list.reduce((n, p) => n + p.stock, 0);
  // The lowest price per 100 ml / 100 g / piece in each sub-category, to point out the best value.
  const cheapest = {}, peers = {};
  for (const p of list) {
    const u = unitPrice(p.priceCents, sizeOf(p));
    if (!u) continue;
    const k = `${p.subcategory || ''}|${u.per}`;
    peers[k] = (peers[k] || 0) + 1;
    if (cheapest[k] == null || u.cents < cheapest[k]) cheapest[k] = u.cents;
  }
  let group = null;
  const rows = list.map((p) => {
    const head = sub == null && (p.subcategory || '') !== group ? `<tr class="group"><td colspan="6">${esc((group = p.subcategory || '') || 'No sub-category')}</td></tr>` : '';
    const u = unitPrice(p.priceCents, sizeOf(p));
    const best = u && cheapest[`${p.subcategory || ''}|${u.per}`] === u.cents && peers[`${p.subcategory || ''}|${u.per}`] > 1;
    return `${head}<tr class="click" data-p="${p.id}"><td><b>${esc(p.name)}</b>${adultTag(p)}<span class="sub">${esc(p.barcode || 'no barcode')}</span></td>
      <td>${sizeCell(p)}</td><td class="num"><span class="stock ${stockState(p)}">${p.stock}</span></td><td class="num">${peso(p.priceCents)}</td>
      <td class="num">${u ? `${peso(u.cents)}<span class="sub">per ${u.per}</span>${best ? '<span class="best">lowest price</span>' : ''}` : '<span class="muted">—</span>'}</td>
      <td class="num">${s30[p.id] || 0}</td></tr>`;
  }).join('');
  openModal(`<div class="modal-wide">
    <h2>${esc(title)}</h2>
    <p class="muted">${list.length} product(s) · ${units} item(s) in stock · smallest size first</p>
    ${list.some(isAdultOnly) ? '<div class="banner warn small">18+ only: sell these only to buyers 18 years old and above.</div>' : ''}
    ${list.length ? `<div class="drill"><table class="table"><thead><tr><th>Product</th><th>Size</th><th class="num">Stock</th><th class="num">Price</th><th class="num">Price per size</th><th class="num">Sold 30d</th></tr></thead><tbody>${rows}</tbody></table></div>`
      : '<div class="empty">No products here yet. Add one in <b>Products</b> and choose this category.</div>'}
    <div class="form-actions">
      ${manager() && doc ? `<button class="btn" id="kEdit">Edit ${sub ? 'sub-category' : 'category'}</button>` : ''}
      <button class="btn" id="kClose">Close</button>
      ${list.length ? '<button class="btn primary" id="kGo">Open in Products</button>' : ''}
    </div></div>`);
  $('kClose').onclick = closeModal;
  if ($('kEdit')) $('kEdit').onclick = () => editForm({ ...doc, parent: doc.parent || '' });
  if ($('kGo')) $('kGo').onclick = () => { closeModal(); ui.invCategory = sub ? `${main}/${sub}` : main; ui.invFilter = 'all'; go('products'); };
  document.querySelectorAll('.drill [data-p]').forEach((r) => (r.onclick = () => productDetail(r.dataset.p)));
}

function suggestedTaxonomyCount(has) {
  let n = 0;
  for (const t of TAXONOMY) {
    if (!has(`/${t.main}`)) n++;
    for (const [sub] of t.subs) if (!has(`${t.main}/${sub}`)) n++;
  }
  return n;
}

/** Shows the suggested category for each product; saves the ticked ones in one go. */
function sortProductsDialog(list) {
  const rows = list.map((p) => ({ p, g: suggestCategory(p.name) }));
  const found = rows.filter((r) => r.g), none = rows.filter((r) => !r.g);
  openModal(`<h2>Sort products into categories</h2>
    <p class="muted">${found.length} suggestion(s) from the product names. Untick any that are wrong, then save. ${none.length ? `${none.length} product(s) had no match: set those in <b>Edit product</b>.` : ''}</p>
    ${found.length ? `<div class="sort-list"><table class="table"><thead><tr><th></th><th>Product</th><th>Now</th><th>Suggested</th></tr></thead><tbody>
      ${found.map((r, i) => `<tr><td><input type="checkbox" data-i="${i}" checked style="width:auto"></td><td><b>${esc(r.p.name)}</b></td>
        <td class="muted">${esc(categoryLabel(r.p) || '—')}</td><td>${esc(r.g.main)} › <b>${esc(r.g.sub)}</b></td></tr>`).join('')}</tbody></table></div>` : ''}
    ${none.length ? `<p class="muted small">No match: ${none.slice(0, 12).map((r) => esc(r.p.name)).join(', ')}${none.length > 12 ? '…' : ''}</p>` : ''}
    <div class="form-actions"><button class="btn" id="sCancel">Cancel</button>${found.length ? `<button class="btn primary" id="sSave">Save ${found.length}</button>` : ''}</div>`);
  $('sCancel').onclick = closeModal;
  const boxes = () => [...document.querySelectorAll('.sort-list [data-i]')];
  boxes().forEach((b) => (b.onchange = () => { $('sSave').textContent = `Save ${boxes().filter((x) => x.checked).length}`; }));
  if ($('sSave')) $('sSave').onclick = () => busy($('sSave'), async () => {
    const pick = boxes().filter((b) => b.checked).map((b) => found[+b.dataset.i]);
    if (!pick.length) return closeModal();
    // Make sure each suggested main and sub-category exists in the store too.
    await addSuggestedCategories(data.categories, new Set(pick.map((r) => `${r.g.main}/${r.g.sub}`)));
    await setProductCategories(pick.map((r) => ({ id: r.p.id, category: r.g.main, subcategory: r.g.sub })));
    toast(`${pick.length} product(s) sorted.`);
    closeModal();
  });
}

// =================================================================== users

function renderUsers(v) {
  $('pageActions').innerHTML = '<button class="btn primary" id="uAdd">+ Add user</button>';
  const rows = [...data.members].sort((a, b) => (a.role === 'owner' ? -1 : b.role === 'owner' ? 1 : a.name.localeCompare(b.name)));
  v.innerHTML = `
    <div class="banner"><b>Owner</b>: everything. <b>Manager</b>: everything except users and store settings. <b>Staff</b>: view, add products, stock in, stock out and counts — cannot change prices, see reports or manage suppliers.</div>
    <div class="card flush"><table class="table"><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th></th></tr></thead><tbody>
    ${rows.map((m) => `<tr><td><b>${esc(m.name)}</b></td><td>${esc(m.email)}</td><td>${ROLE_LABELS[m.role] || m.role}</td>
      <td>${m.active === false ? '<span class="pill bad">Deactivated</span>' : '<span class="pill good">Active</span>'}</td>
      <td class="num">${m.role === 'owner' ? '' : `<select data-role="${m.id}" style="width:auto"><option value="manager" ${m.role === 'manager' ? 'selected' : ''}>Manager</option><option value="staff" ${m.role === 'staff' ? 'selected' : ''}>Staff</option></select>
        <button class="btn sm ${m.active === false ? '' : 'danger'}" data-act="${m.id}">${m.active === false ? 'Activate' : 'Deactivate'}</button>`}</td></tr>`).join('')}
    </tbody></table></div>`;
  v.querySelectorAll('[data-role]').forEach((s) => (s.onchange = async () => {
    try { await setMember(s.dataset.role, { role: s.value }); toast('Role changed.'); } catch (e) { fail(e); }
  }));
  v.querySelectorAll('[data-act]').forEach((b) => (b.onclick = () => {
    const m = data.members.find((x) => x.id === b.dataset.act);
    busy(b, async () => { await setMember(m.id, { active: m.active === false }); toast(m.active === false ? 'User activated.' : 'User deactivated. They can no longer open the store.'); });
  }));
  $('uAdd').onclick = () => {
    openModal(`<h2>Add user</h2><form id="uForm">
      <label>Full name<span class="star">*</span><input id="uName" maxlength="60"></label>
      <label>Email<span class="star">*</span><input id="uEmail" type="email"></label>
      <label>Temporary password <span class="star">*</span><span class="muted">(at least 6 characters; they can change it with "Forgot password?")</span><input id="uPass" type="password" minlength="6" autocomplete="new-password"></label>
      <label>Role<span class="star">*</span><select id="uRole"><option value="staff">Staff</option><option value="manager">Manager</option></select></label>
      <p id="uError" class="error hidden"></p>
      <div class="form-actions"><button type="button" class="btn" id="uCancel">Cancel</button><button class="btn primary" id="uSave">Add user</button></div></form>`);
    $('uCancel').onclick = closeModal;
    $('uForm').onsubmit = (e) => {
      e.preventDefault();
      busy($('uSave'), async () => {
        await addMember({ name: $('uName').value, email: $('uEmail').value, password: $('uPass').value, role: $('uRole').value });
        toast('User added. Give them the email and temporary password.');
        closeModal();
      }).catch((err) => showErr('uError', friendly(err)));
    };
  };
}

// ================================================================ settings

function renderSettings(v) {
  v.innerHTML = `
    <div class="card" style="max-width:560px">
      <h2>Store</h2>
      <label>Store name<span class="star">*</span><input id="stName" maxlength="60" value="${esc(ctx.storeName)}"></label>
      <div class="form-actions"><button class="btn primary" id="stSave">Save</button></div>
    </div>
    <div class="card" style="max-width:560px;margin-top:14px">
      <h2>Your account</h2>
      <p>${esc(ctx.name)} · ${esc(ctx.email)} · ${ROLE_LABELS[ctx.role]}</p>
      <button class="btn" id="stReset">Send me a password reset email</button>
    </div>
    <div class="card" style="max-width:560px;margin-top:14px">
      <h2>About</h2>
      <p class="muted">TindaLens AI web inventory. Data is stored in Google Cloud Firestore and is private to this store. The TindaLens phone app is the scanner: barcode, receipt and shelf photos (AI).</p>
    </div>`;
  $('stSave').onclick = () => busy($('stSave'), async () => {
    await renameStore($('stName').value);
    $('storeName').textContent = ctx.storeName;
    toast('Store name saved.');
  });
  $('stReset').onclick = async () => {
    try { await sendPasswordResetEmail(auth, ctx.email, { url: location.origin + location.pathname }); toast('Reset link sent to ' + ctx.email); } catch (e) { fail(e); }
  };
}
