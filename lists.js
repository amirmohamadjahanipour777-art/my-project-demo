import{getSession,hasPermission}from'./store.js';
const pageSession=getSession();if(!pageSession||!hasPermission(pageSession,'pageLists'))location.replace('index.html');
const token = sessionStorage.getItem('royalJeansToken');if(!hasPermission(pageSession,'pageLists'))location.replace('index.html');
const params = new URLSearchParams(location.search);
let category = params.get('category') || '';
const currentUser = document.querySelector('#current-user');
const createToggle = document.querySelector('#create-list-toggle');
const createMenu = document.querySelector('#create-list-menu');
const listsToggle = document.querySelector('#lists-toggle');
const listsMenu = document.querySelector('#lists-menu');
const logoutButton = document.querySelector('#logout-button');
const archiveHeading = document.querySelector('#archive-heading');
const archiveType = document.querySelector('#archive-type');
const monthTitle = document.querySelector('#calendar-month');
const weekdays = document.querySelector('#calendar-weekdays');
const calendarGrid = document.querySelector('#calendar-grid');
const selectedDateTitle = document.querySelector('#selected-date');
const dayTotal = document.querySelector('#day-total');
const resultBox = document.querySelector('#list-results');
const persianPartsFormatter = new Intl.DateTimeFormat('en-US-u-ca-persian-nu-latn', { year: 'numeric', month: 'numeric', day: 'numeric', timeZone: 'UTC' });
const persianLongFormatter = new Intl.DateTimeFormat('fa-IR-u-ca-persian', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
const dayMs = 86400000;
let monthYear, monthNumber, selectedIso, listsInMonth = [];
function normalizeCategory(value) { return String(value || '').normalize('NFKC').replace(/[\u200c\u200f\u202a-\u202e]/g, '').replace(/\s+/g, ' ').trim(); }
function categoryLabel(value) { return String(value || '').startsWith('شهرستان') ? 'شهرستان - باربری' : value; }
function partsOf(date) { const parts=Object.fromEntries(persianPartsFormatter.formatToParts(date).map(part=>[part.type,part.value]));return{year:Number(parts.year),month:Number(parts.month),day:Number(parts.day)} }
function keyOf(p) { return p.year*10000+p.month*100+p.day }
function gregorianDate(jy,jm,jd) { const target=jy*10000+jm*100+jd;let low=Math.floor(Date.UTC(jy+621,0,1)/dayMs),high=Math.floor(Date.UTC(jy+623,0,1)/dayMs);while(low<=high){const mid=Math.floor((low+high)/2),date=new Date(mid*dayMs),key=keyOf(partsOf(date));if(key===target)return date;if(key<target)low=mid+1;else high=mid-1}return null }
function iso(date) { return date.toISOString().slice(0, 10); }
function shiftMonth(delta) {
  monthNumber += delta;
  if (monthNumber < 1) { monthNumber = 12; monthYear--; }
  if (monthNumber > 12) { monthNumber = 1; monthYear++; }
  const first = gregorianDate(monthYear, monthNumber, 1);
  selectedIso = iso(first);
  loadMonth();
}
async function loadSession() {
  if (!token || !category) { window.location.replace('dashboard.html'); return; }
  try {
    const response = await fetch('/api/session', { headers: { 'x-app-token': token } });
    if (!response.ok) throw new Error('Session expired');
    const { user } = await response.json();
    if (user.isAdmin) { window.location.replace('admin.html'); return; }
    currentUser.textContent = user.username;
    if (!user.categories.some((item) => normalizeCategory(item) === normalizeCategory(category))) { window.location.replace('dashboard.html'); return; }
    category = user.categories.find((item) => normalizeCategory(item) === normalizeCategory(category)) || category;
    archiveType.textContent = categoryLabel(category);
    archiveHeading.textContent = 'لیست‌ها';
    createMenu.replaceChildren(); listsMenu.replaceChildren();
    user.categories.forEach((itemCategory) => {
      const createItem = document.createElement('button');
      createItem.type = 'button'; createItem.className = 'submenu-item'; createItem.textContent = categoryLabel(itemCategory);
      createItem.addEventListener('click', () => { window.location.href = 'dashboard.html?category=' + encodeURIComponent(itemCategory); });
      createMenu.append(createItem);
      const archiveItem = document.createElement('button');
      archiveItem.type = 'button'; archiveItem.className = 'submenu-item'; archiveItem.textContent = categoryLabel(itemCategory);
      if (normalizeCategory(itemCategory) === normalizeCategory(category)) archiveItem.classList.add('active');
      archiveItem.addEventListener('click', () => { window.location.href = 'lists.html?category=' + encodeURIComponent(itemCategory); });
      listsMenu.append(archiveItem);
    });
    const today = new Date();
    const todayUtc = new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()));
    const p = partsOf(todayUtc);
    monthYear = p.year; monthNumber = p.month; selectedIso = iso(todayUtc);
    renderWeekdays();
    await loadMonth();
  } catch {
    sessionStorage.removeItem('royalJeansToken'); sessionStorage.removeItem('royalJeansUser');
    window.location.replace('index.html');
  }
}
function renderWeekdays() {
  weekdays.replaceChildren();
  ['شنبه','یکشنبه','دوشنبه','سه‌شنبه','چهارشنبه','پنجشنبه','جمعه'].forEach((day) => {
    const span = document.createElement('span'); span.textContent = day; weekdays.append(span);
  });
}
async function loadMonth() {
  const first = gregorianDate(monthYear, monthNumber, 1);
  const nextYear = monthNumber === 12 ? monthYear + 1 : monthYear;
  const nextMonth = monthNumber === 12 ? 1 : monthNumber + 1;
  const next = gregorianDate(nextYear, nextMonth, 1);
  if (!first || !next) return;
  monthTitle.textContent = new Intl.DateTimeFormat('fa-IR-u-ca-persian', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(first);
  try {
    const url = '/api/lists/range?category=' + encodeURIComponent(category) + '&from=' + iso(first) + '&to=' + iso(next);
    const response = await fetch(url, { headers: { 'x-app-token': token } });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error || 'دریافت لیست‌ها انجام نشد.');
    listsInMonth = body.lists || [];
    renderCalendar(first);
    renderDayLists();
  } catch (error) {
    listsInMonth = [];
    renderCalendar(first);
    resultBox.replaceChildren();
    const notice = document.createElement('div'); notice.className = 'calendar-error'; notice.textContent = error.message; resultBox.append(notice);
  }
}
function renderCalendar(first) {
  calendarGrid.replaceChildren();
  const firstOffset = (first.getUTCDay() + 1) % 7;
  const gridStart = new Date(first.getTime() - firstOffset * dayMs);
  const today = new Date();
  const todayIso = iso(new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())));
  const datesWithLists = new Set(listsInMonth.map((list) => list.listDate));
  for (let index = 0; index < 42; index++) {
    const date = new Date(gridStart.getTime() + index * dayMs);
    const dateParts = partsOf(date);
    const dateIso = iso(date);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'calendar-day';
    if (dateParts.month !== monthNumber || dateParts.year !== monthYear) button.classList.add('outside');
    if (dateIso === selectedIso) button.classList.add('selected');
    if (dateIso === todayIso) button.classList.add('today');
    const dayNumber = document.createElement('span'); dayNumber.textContent = new Intl.NumberFormat('fa-IR').format(dateParts.day); button.append(dayNumber);
    if (datesWithLists.has(dateIso)) { const dot = document.createElement('i'); dot.className = 'day-dot'; button.append(dot); }
    button.addEventListener('click', () => {
      selectedIso = dateIso;
      if (dateParts.month !== monthNumber || dateParts.year !== monthYear) { monthYear = dateParts.year; monthNumber = dateParts.month; loadMonth(); }
      else { renderCalendar(first); renderDayLists(); }
    });
    calendarGrid.append(button);
  }
}
function renderDayLists() {
  const selected = new Date(selectedIso + 'T00:00:00Z');
  selectedDateTitle.textContent = persianLongFormatter.format(selected);
  const matches = listsInMonth.filter((list) => list.listDate === selectedIso);
  dayTotal.textContent = new Intl.NumberFormat('fa-IR').format(matches.length) + ' لیست';
  resultBox.replaceChildren();
  if (!matches.length) {
    const empty = document.createElement('div'); empty.className = 'empty-day'; empty.textContent = 'برای این تاریخ لیستی ثبت نشده است.'; resultBox.append(empty); return;
  }
  matches.forEach((list, index) => {
    const card = document.createElement('article'); card.className = 'list-result-card';
    const info = document.createElement('div');
    const title = document.createElement('strong'); title.textContent = 'لیست ' + new Intl.NumberFormat('fa-IR').format(index + 1) + ' · ' + categoryLabel(list.category);
    const details = document.createElement('small');
    details.textContent = new Intl.NumberFormat('fa-IR').format(list.rowCount) + ' فاکتور · متصدی: ' + (list.operatorName || '—') + ' · راننده: ' + (list.receiverName || list.driverName || '—');
    info.append(title, details);
    const button = document.createElement('button'); button.type = 'button'; button.className = 'open-print'; button.textContent = 'مشاهده فرم';
    button.addEventListener('click', () => { window.location.href = 'print.html?id=' + encodeURIComponent(list.id); });
    card.append(info, button); resultBox.append(card);
  });
}
document.querySelector('#prev-month').addEventListener('click', () => shiftMonth(-1));
document.querySelector('#next-month').addEventListener('click', () => shiftMonth(1));
createToggle.addEventListener('click', () => { const open = createToggle.getAttribute('aria-expanded') === 'true'; createToggle.setAttribute('aria-expanded', String(!open)); createMenu.hidden = open; });
listsToggle.addEventListener('click', () => { const open = listsToggle.getAttribute('aria-expanded') === 'true'; listsToggle.setAttribute('aria-expanded', String(!open)); listsMenu.hidden = open; });
logoutButton.addEventListener('click', async () => {
  logoutButton.disabled = true;
  try { await fetch('/api/logout', { method: 'POST', headers: { 'x-app-token': token } }); } catch {}
  sessionStorage.removeItem('royalJeansToken'); sessionStorage.removeItem('royalJeansUser');
  window.location.replace('index.html');
});
loadSession();