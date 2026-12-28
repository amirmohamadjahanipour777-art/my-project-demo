import { findClient } from './client-directory.js';
import { getSession, hasPermission } from './store.js';
const pageSession=getSession();if(!pageSession||!hasPermission(pageSession,'pageDashboard'))location.replace('index.html');
const token = sessionStorage.getItem('royalJeansToken');
if (!token||!hasPermission(pageSession,'pageDashboard')) window.location.replace('index.html');
const toggle = document.querySelector('#create-list-toggle');
const listsToggle = document.querySelector('#lists-toggle');
const listsMenu = document.querySelector('#lists-menu');
const menu = document.querySelector('#create-list-menu');
const title = document.querySelector('#workspace-title');
const pageHeading = document.querySelector('.workspace-heading');
const currentUser = document.querySelector('#current-user');
const logoutButton = document.querySelector('#logout-button');
const entryPanel = document.querySelector('#entry-panel');
const entryCategory = document.querySelector('#entry-category');
const entryForm = document.querySelector('#entry-form');
const savedRows = document.querySelector('#saved-rows');
const rowTotal = document.querySelector('#row-total');
const operatorName = document.querySelector('#operator-name');
const receiverName = document.querySelector('#receiver-name');
const driverName = document.querySelector('#driver-name');
const saveStatus = document.querySelector('#save-status');
const saveDraftButton = document.querySelector('#save-draft');
const finalizeButton = document.querySelector('#finalize-list');
const input = (id) => document.querySelector('#' + id);
const rowInputs = ['customer-code','customer-name','invoice-number','customer-address','customer-region','package-count','city-fee','goods-value'];
const entriesByCategory = new Map();
const receiverByCategory = new Map();
const driverByCategory = new Map();
const handoffTimeByCategory = new Map();
const listDateByCategory = new Map();
const draftIdByCategory = new Map();
const draftLoaded = new Set();
let activeCategory = '';
let activeUser = null;
const pendingInvoiceNumbers = [];
const invoiceStack = input('invoice-stack');
function renderInvoiceStack() { invoiceStack.textContent = pendingInvoiceNumbers.length ? 'شماره‌های افزوده‌شده: ' + pendingInvoiceNumbers.join('، ') : ''; }
function collectInvoiceNumber() {
  const field = input('invoice-number');
  const value = normalizeDigits(field.value.trim()).replace(/\D/g, '').slice(0, 5);
  if (!value) { field.focus(); return false; }
  pendingInvoiceNumbers.push(value);
  field.value = ''; renderInvoiceStack(); field.focus();
  return true;
}
function normalizeCategory(value) { return String(value||'').normalize('NFKC').replace(/[ي]/g,'ی').replace(/[ك]/g,'ک').replace(/[\u200c\u200f]/g,'').trim(); }
function categoryLabel(category) { return category.startsWith('شهرستان') ? 'شهرستان - باربری' : category; }
function localDateISO() { const d = new Date(); return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-'); }
async function loadSession() {
  try {
    const response = await fetch('/api/session', { headers: { 'x-app-token': token } });
    if (!response.ok) throw new Error('Session expired');
    const payload = await response.json();
    const user = payload?.user;
    if (!user?.username) throw new Error('اطلاعات نشست کاربر معتبر نیست.');
    if (user.isRoyalAdmin) { window.location.replace('royal-admin.html'); return; }
    if (user.isAdmin) { window.location.replace('admin.html'); return; }
    const categories = Array.isArray(user.categories) ? user.categories : [];
    activeUser = { ...user, categories };
    currentUser.textContent = user.username;
    operatorName.textContent = user.displayName || user.username;
    menu.replaceChildren();
    listsMenu.replaceChildren();
    categories.forEach((category) => {
      const item = document.createElement('button');
      item.type = 'button'; item.className = 'submenu-item'; item.textContent = categoryLabel(category);
      item.addEventListener('click', () => openCategory(category, item));
      menu.append(item);
      const archiveItem = document.createElement('button');
      archiveItem.type = 'button'; archiveItem.className = 'submenu-item'; archiveItem.textContent = categoryLabel(category);
      archiveItem.addEventListener('click', () => { window.location.href = 'lists.html?category=' + encodeURIComponent(category); });
      listsMenu.append(archiveItem);
    });
    const requested = new URLSearchParams(location.search).get('category');
    if (requested) {
      const selected = [...menu.querySelectorAll('.submenu-item')].find((item) => normalizeCategory(item.textContent) === normalizeCategory(categoryLabel(requested)));
      if (selected) openCategory(categories.find((value) => normalizeCategory(value) === normalizeCategory(requested)) || requested, selected);
    }
    if (!categories.length) {
      pageHeading.hidden = false;
      saveStatus.textContent = 'برای حساب @' + user.username + ' هنوز روش ارسالی در سامانه ثبت نشده است.';
    }
  } catch {
    sessionStorage.removeItem('royalJeansToken'); sessionStorage.removeItem('royalJeansUser');
    window.location.replace('index.html');
  }
}
async function openCategory(category, item) {
  if (activeCategory) { receiverByCategory.set(activeCategory, receiverName.value); driverByCategory.set(activeCategory, driverName.value); const savedTime=input('review-time').value; if(savedTime)handoffTimeByCategory.set(activeCategory,savedTime); }
  menu.querySelectorAll('.submenu-item').forEach((option) => option.classList.remove('active'));
  item.classList.add('active'); activeCategory = category;
  pendingInvoiceNumbers.length = 0; input('invoice-number').value = ''; renderInvoiceStack();
  title.textContent = categoryLabel(category); entryCategory.textContent = categoryLabel(category);
  pageHeading.hidden = true; entryPanel.hidden = false;
  if (!entriesByCategory.has(category)) entriesByCategory.set(category, []);
  if (!listDateByCategory.has(category)) listDateByCategory.set(category, localDateISO());
  saveStatus.textContent = '';
  if (!draftLoaded.has(category)) {
    try {
      const response = await fetch('/api/list/draft?category=' + encodeURIComponent(category), { headers: { 'x-app-token': token } });
      if (!response.ok) throw new Error((await response.json()).error || 'پیش‌نویس دریافت نشد.');
      const { draft } = await response.json();
      if (draft) {
        entriesByCategory.set(category, draft.rows || []);
        draftIdByCategory.set(category, draft.id);
        receiverByCategory.set(category, draft.receiverName || '');
        driverByCategory.set(category, draft.driverName || '');
        handoffTimeByCategory.set(category, draft.handoffTime || '');
        listDateByCategory.set(category, draft.listDate || localDateISO());
      }
      draftLoaded.add(category);
    } catch (error) { saveStatus.textContent = error.message; }
  }
  receiverName.value = receiverByCategory.get(category) || '';
  driverName.value = driverByCategory.get(category) || '';
  if (!handoffTimeByCategory.has(category)) handoffTimeByCategory.set(category, '');
  input('review-driver').value = driverName.value; input('review-time').value = handoffTimeByCategory.get(category) || '';
  renderRows();
  input('customer-code').focus();
}
function renderRows() {
  const rows = entriesByCategory.get(activeCategory) || [];
  savedRows.replaceChildren();
  rows.forEach((record, index) => {
    const tr = document.createElement('tr');
    [String(index + 1), record.code, record.name, record.invoice, record.address, record.region, record.count, record.fee, record.value].forEach((value, i) => {
      const td = document.createElement('td'); td.textContent = value || '—';
      if (i === 0) td.className = 'row-number'; tr.append(td);
    });
    savedRows.append(tr);
  });
  rowTotal.textContent = new Intl.NumberFormat('fa-IR').format(rows.length) + ' ردیف';
  input('next-row-number').textContent = new Intl.NumberFormat('fa-IR').format(rows.length + 1);
}
function normalizeDigits(value) {
  return value.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
}
input('customer-code').addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  const client = findClient(input('customer-code').value.trim());
  if (client) {
    input('customer-name').value = client.name || '';
    input('customer-address').value = client.address || '';
    input('customer-region').value = client.region || '';
    input('invoice-number').focus();
  } else input('customer-name').focus();
});
const keyboardOrder = ['customer-name','customer-address','customer-region','invoice-number','package-count','city-fee','goods-value'];
keyboardOrder.forEach((id, index) => input(id).addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  if (id === 'goods-value') { addRow(); return; }
  if (id === 'invoice-number') { input('package-count').focus(); return; }
  input(keyboardOrder[index + 1])?.focus();
}));
input('invoice-number').addEventListener('input', (event) => {
  const field = event.currentTarget;
  field.value = normalizeDigits(field.value).replace(/\D/g, '').slice(0, 5);
  if (field.value.length === 5) input('package-count').focus();
});
document.querySelector('#add-invoice-number').addEventListener('click', collectInvoiceNumber);
['package-count','city-fee','goods-value'].forEach((id) => input(id).addEventListener('input', (event) => { event.currentTarget.value = normalizeDigits(event.currentTarget.value); }));
function addRow() {
  if (!activeCategory) return;
  const record = {
    code: input('customer-code').value.trim(), name: input('customer-name').value.trim(),
    invoice: [...pendingInvoiceNumbers, input('invoice-number').value.trim()].filter(Boolean).join('، '), address: input('customer-address').value.trim(),
    region: input('customer-region').value, count: input('package-count').value.trim(),
    fee: input('city-fee').value.trim(), value: input('goods-value').value.trim(),
  };
  if (!Object.values(record).some(Boolean)) { input('customer-code').focus(); return; }
  entriesByCategory.get(activeCategory).push(record);
  rowInputs.forEach((id) => { input(id).value = ''; });
  pendingInvoiceNumbers.length = 0; renderInvoiceStack();
  renderRows(); input('customer-code').focus();
}
entryForm.addEventListener('submit', (event) => { event.preventDefault(); addRow(); });
async function saveDraft() {
  if (!activeCategory) return;
  receiverByCategory.set(activeCategory, receiverName.value.trim());
  driverByCategory.set(activeCategory, driverName.value.trim());
  handoffTimeByCategory.set(activeCategory, input('review-time').value || handoffTimeByCategory.get(activeCategory) || localTime());
  saveStatus.textContent = 'در حال ذخیره…'; saveDraftButton.disabled = true;
  try {
    const response = await fetch('/api/list/draft', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-app-token': token }, body: JSON.stringify({ id: draftIdByCategory.get(activeCategory) || null, category: activeCategory, rows: entriesByCategory.get(activeCategory) || [], receiverName: receiverName.value.trim(), driverName: driverName.value.trim(), handoffTime: handoffTimeByCategory.get(activeCategory) || '', listDate: listDateByCategory.get(activeCategory) || localDateISO() }) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'ذخیره انجام نشد.');
    draftIdByCategory.set(activeCategory, result.id); draftLoaded.add(activeCategory);
    saveStatus.textContent = 'پیش‌نویس این لیست ذخیره شد.';
  } catch (error) { saveStatus.textContent = error.message; }
  finally { saveDraftButton.disabled = false; }
}
function isSpecialPhysical(){return String(activeUser?.username||'').toLowerCase()==='a.hoseinpour'&&['تهران','کرج'].includes(String(activeCategory||'').trim())}
function countValue(value){const parsed=Number(normalizeDigits(String(value??'')).replace(/[٬,،\s]/g,'').replace(/[^0-9]/g,''));return Number.isFinite(parsed)?Math.min(100000000,Math.max(0,Math.floor(parsed))):0}
function localTime(){return new Date().toTimeString().slice(0,5)}
function makeReviewInput(label,value,onChange,opts={}){const wrap=document.createElement('label');if(opts.wide)wrap.className='wide-field';wrap.append(document.createTextNode(label));const field=document.createElement('input');field.type=opts.number?'number':'text';if(opts.number){field.min='0';field.step='1';field.inputMode='numeric'}field.value=value??'';field.addEventListener('input',()=>onChange(opts.number?countValue(field.value):field.value));wrap.append(field);return wrap}
function renderReviewTotals(){const box=input('review-totals'),special=isSpecialPhysical();box.hidden=!special;if(!special)return;const rows=entriesByCategory.get(activeCategory)||[],packages=rows.reduce((sum,row)=>sum+(Number(row.packages)||0),0),bags=rows.reduce((sum,row)=>sum+(Number(row.bags)||0),0);box.replaceChildren();[['جمع بسته‌ها',packages],['جمع کیسه‌ها',bags]].forEach(([label,value])=>{const span=document.createElement('span'),strong=document.createElement('b');span.append(document.createTextNode(label+' '));strong.textContent=new Intl.NumberFormat('fa-IR').format(value);span.append(strong);box.append(span)})}
function renderReview(){const box=input('review-rows'),rows=entriesByCategory.get(activeCategory)||[],special=isSpecialPhysical();box.replaceChildren();rows.forEach((record,index)=>{if(special){if(record.packages==null)record.packages=countValue(record.count);if(record.bags==null)record.bags=0;record.shippingFee=(Number(record.packages)||0)*3000000+(Number(record.bags)||0)*4000000;record.fee=String(record.shippingFee);record.count=String((Number(record.packages)||0)+(Number(record.bags)||0))}const card=document.createElement('article');card.className='review-card'+(special?' special-review-row':'');const head=document.createElement('div');head.className='review-card-head';const heading=document.createElement('div'),name=document.createElement('strong'),line=document.createElement('small');name.textContent=record.name||'مشتری';line.textContent='ردیف '+new Intl.NumberFormat('fa-IR').format(index+1);heading.append(name,line);const remove=document.createElement('button');remove.type='button';remove.className='review-remove';remove.textContent='حذف';remove.addEventListener('click',()=>{rows.splice(index,1);renderReview();renderRows()});head.append(heading,remove);card.append(head);const fields=document.createElement('div');fields.className='review-fields';const update=(key,value)=>{record[key]=value;if(key==='name')name.textContent=value||'مشتری';if(special&&(key==='packages'||key==='bags')){record.shippingFee=(Number(record.packages)||0)*3000000+(Number(record.bags)||0)*4000000;record.fee=String(record.shippingFee);record.count=String((Number(record.packages)||0)+(Number(record.bags)||0));const amount=card.querySelector('.fee-readout');if(amount)amount.textContent=new Intl.NumberFormat('en-US').format(record.shippingFee);renderReviewTotals()}renderRows()};if(special){fields.append(makeReviewInput('نام مشتری',record.name||'',v=>update('name',v),{wide:true}));fields.append(makeReviewInput('بسته',record.packages,v=>update('packages',v),{number:true}));fields.append(makeReviewInput('کیسه',record.bags,v=>update('bags',v),{number:true}));const feeLabel=document.createElement('label');feeLabel.textContent='مبلغ حمل (ریال)';const fee=document.createElement('div');fee.className='fee-readout';fee.textContent=new Intl.NumberFormat('en-US').format(record.shippingFee);feeLabel.append(fee);fields.append(feeLabel)}else{fields.append(makeReviewInput('کد مشتری',record.code||'',v=>update('code',v)));fields.append(makeReviewInput('نام مشتری',record.name||'',v=>update('name',v),{wide:true}));fields.append(makeReviewInput('شماره فاکتور(ها)',record.invoice||'',v=>update('invoice',v),{wide:true}));fields.append(makeReviewInput('آدرس / شهر',record.address||'',v=>update('address',v),{wide:true}));fields.append(makeReviewInput('منطقه',record.region||'',v=>update('region',v)));fields.append(makeReviewInput('تعداد بار',record.count||'',v=>update('count',v),{number:true}));fields.append(makeReviewInput('کرایه شهری (ریال)',record.fee||'',v=>update('fee',v),{number:true}));fields.append(makeReviewInput('ارزش کالا (ریال)',record.value||'',v=>update('value',v),{number:true}))}card.append(fields);box.append(card)});renderReviewTotals()}
function openReview(){if(!activeCategory)return;const rows=entriesByCategory.get(activeCategory)||[];if(!rows.length){saveStatus.textContent='برای ثبت نهایی، دست‌کم یک مشتری ثبت کنید.';return}input('review-driver').value=driverName.value.trim()||driverByCategory.get(activeCategory)||'';input('review-time').value=handoffTimeByCategory.get(activeCategory)||localTime();renderReview();input('review-message').textContent='';input('physical-review').hidden=false;input('review-driver').focus()}
function closeReview(){input('physical-review').hidden=true}
async function finalizeList() {
  if (!activeCategory) return;
  const reviewDriver=input('review-driver').value.trim(),handoffTime=input('review-time').value;
  if(!reviewDriver){input('review-message').textContent='نام راننده / تحویل‌گیرنده را وارد کنید.';input('review-driver').focus();return}
  if(!/^([01]?[0-9]|2[0-3]):[0-5][0-9]$/.test(handoffTime)){input('review-message').textContent='ساعت تحویل را وارد کنید.';input('review-time').focus();return}
  if(!(entriesByCategory.get(activeCategory)||[]).length){input('review-message').textContent='فهرست خالی است؛ دست‌کم یک مشتری لازم است.';return}
  driverName.value=reviewDriver;driverByCategory.set(activeCategory,reviewDriver);handoffTimeByCategory.set(activeCategory,handoffTime);receiverByCategory.set(activeCategory,receiverName.value.trim());
  const confirmButton=input('confirm-finalize');saveStatus.textContent='در حال ثبت نهایی…';confirmButton.disabled=true;
  try{const response=await fetch('/api/list/finalize',{method:'POST',headers:{'Content-Type':'application/json','x-app-token':token},body:JSON.stringify({id:draftIdByCategory.get(activeCategory)||null,category:activeCategory,rows:entriesByCategory.get(activeCategory)||[],receiverName:receiverName.value.trim(),driverName:reviewDriver,handoffTime:handoffTime,listDate:listDateByCategory.get(activeCategory)||localDateISO()})});const result=await response.json();if(!response.ok)throw new Error(result.error||'ثبت نهایی انجام نشد.');closeReview();window.location.assign('print.html?id='+encodeURIComponent(result.id))}catch(error){input('review-message').textContent=error.message;saveStatus.textContent=error.message;confirmButton.disabled=false}
}
saveDraftButton.addEventListener('click', saveDraft);
finalizeButton.addEventListener('click', openReview);
input('confirm-finalize').addEventListener('click', finalizeList);
input('review-close').addEventListener('click', closeReview); input('review-cancel').addEventListener('click', closeReview);
input('physical-review').addEventListener('click', event => { if (event.target.id === 'physical-review') closeReview(); });
input('review-driver').addEventListener('input', () => { driverName.value=input('review-driver').value; if(activeCategory)driverByCategory.set(activeCategory,driverName.value); });
input('review-time').addEventListener('input', () => { if(activeCategory)handoffTimeByCategory.set(activeCategory,input('review-time').value); });
receiverName.addEventListener('input', () => { if (activeCategory) receiverByCategory.set(activeCategory, receiverName.value); });
driverName.addEventListener('input', () => { if (activeCategory) driverByCategory.set(activeCategory, driverName.value); });
logoutButton.addEventListener('click', async () => {
  logoutButton.disabled = true;
  try { await fetch('/api/logout', { method: 'POST', headers: { 'x-app-token': token } }); } catch {}
  sessionStorage.removeItem('royalJeansToken'); sessionStorage.removeItem('royalJeansUser');
  window.location.replace('index.html');
});
toggle.addEventListener('click', () => {
  const expanded = toggle.getAttribute('aria-expanded') === 'true';
  toggle.setAttribute('aria-expanded', String(!expanded)); menu.hidden = expanded;
});
listsToggle.addEventListener('click', () => {
  const expanded = listsToggle.getAttribute('aria-expanded') === 'true';
  listsToggle.setAttribute('aria-expanded', String(!expanded)); listsMenu.hidden = expanded;
});
loadSession();