import { getSession, clearSession } from './store.js';

const session = getSession();
const token = sessionStorage.getItem('royalJeansToken');
const screens = {
  welcome: document.querySelector('#welcome-screen'),
  menu: document.querySelector('#menu-screen'),
  exit: document.querySelector('#exit-screen')
};
const categories = {
  tehran: 'تهران',
  chapar: 'چاپار',
  tipax: 'تیپاکس',
  karaj: 'کرج',
  suburb: 'حومه تهران',
  county: 'شهرستان‌ها'
};
const categoryGrid = document.querySelector('.category-grid');
const recordsStatus = document.querySelector('#records-status');
const recordsList = document.querySelector('#records-list');
let lists = [];
let loaded = false;
let loading = false;
let activeCategory = '';

function showScreen(name) {
  Object.entries(screens).forEach(([key, node]) => { node.hidden = key !== name; });
}
function navigate(name) {
  history.pushState({ screen: name }, '', name === 'welcome' ? 'manager-portal.html' : 'manager-portal.html#' + name);
  showScreen(name);
  if (name === 'exit') loadLists();
}
function normalize(value) {
  return String(value || '').normalize('NFKC').toLocaleLowerCase('fa')
    .replace(/[يى]/g, 'ی').replace(/ك/g, 'ک')
    .replace(/[‌‍‎‏‪-‮]/g, ' ').replace(/\s+/g, ' ').trim();
}
function routeCategory(value) {
  const text = normalize(value);
  if (text.includes('چاپار')) return 'chapar';
  if (text.includes('تیپاکس')) return 'tipax';
  if (text.includes('شهرستان') || text.includes('ترمینال') || text.includes('باربری')) return 'county';
  if (text.includes('حومه')) return 'suburb';
  if (text.includes('کرج') || text.includes('karaj')) return 'karaj';
  if (text.includes('تهران') || text.includes('tehran')) return 'tehran';
  return '';
}
function locationCategory(row) {
  const text = normalize([row.city, row.address, row.destination, row.town, row.region, row.district, row.area, row.province, row.provinceName].join(' '));
  if (/(حومه|اسلامشهر|شهریار|اندیشه|ملارد|قدس|رباط کریم|رباطکریم|بهارستان|پاکدشت|قرچک|ورامین|پردیس|دماوند|رودهن|بومهن|لواسان|فیروزکوه|پیشوا)/.test(text)) return 'suburb';
  if (text.includes('کرج') || text.includes('karaj')) return 'karaj';
  if (text.includes('تهران') || text.includes('tehran')) return 'tehran';
  return '';
}
function rowsForCategory(list, category) {
  const rows = Array.isArray(list.rows) ? list.rows : [];
  const direct = routeCategory(list.category);
  if (direct) return direct === category ? rows : null;
  const matches = rows.filter(row => locationCategory(row) === category);
  return matches.length ? matches : null;
}
function formatValue(value) {
  const digits = String(value ?? '').replace(/[۰-۹]/g, digit => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit))).replace(/[٬,،\s]/g, '').replace(/[^0-9.-]/g, '');
  const number = Number(digits);
  return Number.isFinite(number) ? new Intl.NumberFormat('fa-IR').format(number) : String(value ?? '');
}
function addMeta(parent, value) {
  if (value === null || value === undefined || String(value).trim() === '') return;
  const span = document.createElement('span');
  span.textContent = String(value);
  parent.append(span);
}
function renderRows(entries, parent) {
  if (!entries.length) {
    const empty = document.createElement('div');
    empty.className = 'shipment-empty-row';
    empty.textContent = 'ردیفی در این فهرست ثبت نشده است.';
    parent.append(empty);
    return;
  }
  entries.forEach(row => {
    const item = document.createElement('div');
    item.className = 'shipment-row';
    const title = document.createElement('strong');
    title.textContent = String(row.name || row.customer || row.code || 'ردیف فهرست');
    item.append(title);
    if (row.code) addMeta(item, 'کد: ' + row.code);
    if (row.city || row.address) addMeta(item, 'مقصد: ' + (row.city || row.address));
    if (row.invoiceCode || row.invoice) addMeta(item, 'فاکتور: ' + (row.invoiceCode || row.invoice));
    if (row.value !== undefined && row.value !== '') addMeta(item, 'مبلغ: ' + formatValue(row.value));
    parent.append(item);
  });
}
function renderCategory(category) {
  activeCategory = category;
  categoryGrid.querySelectorAll('[data-category]').forEach(button => button.classList.toggle('is-active', button.dataset.category === category));
  recordsList.replaceChildren();
  if (!loaded) return;
  const matches = lists.map(list => ({ list, rows: rowsForCategory(list, category) })).filter(item => item.rows !== null);
  recordsStatus.classList.remove('is-error');
  recordsStatus.textContent = matches.length
    ? 'فهرست‌های ثبت‌شده در دستهٔ ' + categories[category]
    : 'برای دستهٔ ' + categories[category] + ' فهرستی ثبت نشده است.';
  if (!matches.length) return;
  matches.forEach(({ list, rows }) => {
    const card = document.createElement('article');
    card.className = 'shipment-card';
    const head = document.createElement('header');
    head.className = 'shipment-head';
    const owner = document.createElement('strong');
    owner.className = 'shipment-owner';
    owner.textContent = String(list.displayName || list.username || '');
    const meta = document.createElement('div');
    meta.className = 'shipment-meta';
    addMeta(meta, list.listDate || '');
    addMeta(meta, list.category || '');
    addMeta(meta, list.status === 'final' ? 'نهایی' : list.status === 'draft' ? 'پیش‌نویس' : list.status);
    head.append(owner, meta);
    const body = document.createElement('div');
    body.className = 'shipment-rows';
    renderRows(rows, body);
    card.append(head, body);
    recordsList.append(card);
  });
}
async function loadLists() {
  if (loaded || loading) return;
  loading = true;
  recordsStatus.classList.remove('is-error');
  recordsStatus.textContent = 'در حال دریافت فهرست‌های ثبت‌شده…';
  try {
    const result = [];
    let offset = 0;
    let more = true;
    let rounds = 0;
    while (more && rounds < 100) {
      const response = await fetch('/api/manager/shipping-lists?offset=' + offset, { headers: { 'x-app-token': token } });
      const body = await response.json();
      if (!response.ok || !Array.isArray(body.lists)) throw new Error(body.error || 'دریافت اطلاعات انجام نشد.');
      result.push(...body.lists);
      more = Boolean(body.hasMore);
      if (!body.lists.length) break;
      offset += body.lists.length;
      rounds++;
    }
    if (more) throw new Error('دریافت همهٔ فهرست‌ها کامل نشد.');
    lists = result;
    loaded = true;
    recordsStatus.textContent = lists.length ? 'یک دسته را برای مشاهدهٔ فهرست‌ها انتخاب کنید.' : 'برای این دو حساب هنوز فهرست ثبت‌شده‌ای وجود ندارد.';
    if (activeCategory) renderCategory(activeCategory);
  } catch (error) {
    recordsStatus.classList.add('is-error');
    recordsStatus.textContent = error.message || 'دریافت فهرست‌ها انجام نشد.';
  } finally {
    loading = false;
  }
}
async function logoutManagerPortal() {
  const button = document.querySelector('#manager-portal-logout');
  button.disabled = true;
  try { await fetch('/api/logout', { method: 'POST', headers: { 'x-app-token': token } }); } catch {}
  finally { sessionStorage.removeItem('royalJeansToken'); clearSession(); location.replace('index.html'); }
}
async function verifyManager() {
  if (!session || String(session.username || '').toLowerCase() !== 'manager' || session.role !== 'manager' || !token) {
    clearSession();
    location.replace('index.html');
    return;
  }
  try {
    const response = await fetch('/api/session', { headers: { 'x-app-token': token } });
    const result = await response.json();
    if (!response.ok || String(result.user?.username || '').toLowerCase() !== 'manager') throw new Error('session');
  } catch {
    clearSession();
    location.replace('index.html');
    return;
  }
  showScreen('welcome');
  document.querySelector('#manager-portal-logout').addEventListener('click', logoutManagerPortal);
  document.querySelector('#enter-menu').addEventListener('click', () => navigate('menu'));
  document.querySelector('#enter-exit').addEventListener('click', () => navigate('exit'));
  categoryGrid.addEventListener('click', event => {
    const button = event.target.closest('[data-category]');
    if (button) renderCategory(button.dataset.category);
  });
  window.addEventListener('popstate', () => {
    const name = location.hash.slice(1);
    showScreen(name === 'menu' || name === 'exit' ? name : 'welcome');
    if (name === 'exit') loadLists();
  });
}
verifyManager();