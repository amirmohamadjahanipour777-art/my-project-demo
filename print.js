import{getSession,hasPermission}from'./store.js';
const pageSession=getSession();if(!pageSession||!hasPermission(pageSession,'pagePrint'))location.replace('index.html');
const token = sessionStorage.getItem('royalJeansToken');
const params = new URLSearchParams(location.search);
const listId = params.get('id');
const printRows = document.querySelector('#print-rows');
const number = (value) => new Intl.NumberFormat('fa-IR').format(value);
function normalizedNumber(value) {
  const text = String(value || '').replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[٬,\s]/g, '');
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : 0;
}
function categoryLabel(category) { return String(category || '').startsWith('شهرستان') ? 'شهرستان - باربری' : category; }
function showError(message) {
  document.querySelector('.paper').innerHTML = '<p class="print-error"></p>';
  document.querySelector('.print-error').textContent = message;
}
function invoiceCount(value){return String(value||'').split(/[+،,]/).map(item=>item.trim()).filter(Boolean).length}
function physicalCounts(row){let packages=normalizedNumber(row.packages),bags=normalizedNumber(row.bags);if(packages+bags===0){const count=normalizedNumber(row.count??row.quantity);if(row.unit==='کیسه')bags=count;else packages=count}return{packages,bags}}
function physicalFee(row){if(row.freeShipping)return 0;const{packages,bags}=physicalCounts(row);return packages*3000000+bags*4000000}
async function loadPrint() {
  if (!token || !listId) { window.location.replace('index.html'); return; }
  try {
    const response = await fetch('/api/list/print?id=' + encodeURIComponent(listId), { headers: { 'x-app-token': token } });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error || 'فرم چاپی پیدا نشد.');
    const list = body.list, rows = Array.isArray(list.rows) ? list.rows : [];
    const owner=String(list.username||'').toLowerCase(),category=String(list.category||'').trim(),special=owner==='a.hoseinpour'&&['تهران','کرج'].includes(category),noFeeColumn=owner==='a.hoseinpour'&&['چاپار','تیپاکس'].includes(category),freeMarkAllowed=owner==='a.hoseinpour'&&['تهران','کرج','چاپار','تیپاکس'].includes(category);
    document.body.classList.toggle('special-shipping', special);document.body.classList.toggle('print-hoseinpour', owner==='a.hoseinpour');
    document.querySelector('#print-category').textContent = categoryLabel(list.category);
    const date = new Date((list.listDate || new Date(list.finalizedAt || list.createdAt).toISOString().slice(0, 10)) + 'T12:00:00Z');
    document.querySelector('#print-date').textContent = new Intl.DateTimeFormat('en-CA-u-ca-gregory-nu-latn', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'UTC' }).format(date);
    document.querySelector('#sign-operator').textContent = list.username || list.operatorName || '';
    document.querySelector('#sign-driver').textContent = list.receiverName || list.driverName || '—';
    document.querySelector('#sign-deliverer').textContent = list.driverName || '—';
    const invoiceTotal = rows.reduce((sum,row)=>sum+invoiceCount(row.invoice),0);
    const headers = special ? ['ردیف','نام مشتری','شماره فاکتور','آدرس / شهر','منطقه','تعداد','کرایه حمل (ریال)'] : noFeeColumn ? ['ردیف','نام مشتری','شماره فاکتور','آدرس / شهر','منطقه','تعداد بار','ارزش کالا (ریال)'] : ['ردیف','نام مشتری','آدرس / شهر','منطقه','تعداد بار','کرایه (ریال)','شماره فاکتور','ارزش کالا (ریال)'];
    const head=document.querySelector('#print-columns');head.replaceChildren();headers.forEach(label=>{const th=document.createElement('th');th.textContent=label;head.append(th)});
    const totalPackages=rows.reduce((sum,row)=>sum+normalizedNumber(row.count??row.quantity),0), totalFee=rows.reduce((sum,row)=>sum+(special?physicalFee(row):normalizedNumber(row.fee)),0), totalValue=rows.reduce((sum,row)=>sum+normalizedNumber(row.value),0);
    const bodyRows=document.querySelector('#print-rows');bodyRows.replaceChildren();
    rows.forEach((row,index)=>{
      const {packages,bags}=physicalCounts(row), fee=special?physicalFee(row):normalizedNumber(row.shippingFee??row.fee);
      const invoiceText=(row.invoiceCode?'کد '+row.invoiceCode+' · ':'')+(row.invoice||'')+(freeMarkAllowed&&row.freeShipping?' · ارسال رایگان':'');const values=special?[number(index+1),row.name||'',invoiceText,row.address||'',row.region||'',number(normalizedNumber(row.count??row.quantity)),special?(row.freeShipping?'ارسال رایگان':number(fee)):row.freeShipping?'ارسال رایگان':number(fee)]:noFeeColumn?[number(index+1),row.name||'',invoiceText,row.address||'',row.region||'',row.count||'',row.value||'']:[number(index+1),row.name||'',row.address||'',row.region||'',row.count||'',row.freeShipping?'ارسال رایگان':row.fee||'',invoiceText,row.value||''];
      const tr=document.createElement('tr');values.forEach(value=>{const td=document.createElement('td');td.textContent=value;tr.append(td)});bodyRows.append(tr);
    });
    const foot=document.querySelector('#print-totals');foot.replaceChildren();
    const addTotal=(text,span=1)=>{const th=document.createElement('th');th.textContent=text;if(span>1)th.colSpan=span;foot.append(th)};
    if(special){addTotal(number(invoiceTotal)+' فاکتور / '+number(rows.length)+' مشتری',4);addTotal(number(totalPackages));addTotal(number(totalFee));addTotal('');}
    else{addTotal(number(invoiceTotal)+' فاکتور / '+number(rows.length)+' مشتری',4);addTotal(number(totalPackages));addTotal(number(totalFee));addTotal('');addTotal(number(totalValue));}
    const summary=document.querySelector('#print-summary'),driver=list.receiverName||list.driverName||'—',time=list.handoffTime||'';
    if(String(list.username||'').toLowerCase()==='a.samadi')summary.textContent='از انبار محصول، تعداد '+number(rows.length)+' مشتری و تعداد '+number(totalPackages)+' کیسه و تعداد '+number(invoiceTotal)+' شماره فاکتور، به‌همراه بیجک، تحویل آقای '+driver+' داده شد. ساعت: '+time;
    else if(special){const packages=rows.reduce((sum,row)=>sum+normalizedNumber(row.packages??row.count),0),bags=rows.reduce((sum,row)=>sum+normalizedNumber(row.bags),0);summary.textContent='از انبار محصول، تعداد '+number(rows.length)+' مشتری و تعداد '+number(bags)+' کیسه و تعداد '+number(packages)+' بسته و تعداد '+number(invoiceTotal)+' شماره فاکتور، به‌همراه بیجک، تحویل آقای '+driver+' داده شد. ساعت: '+time;}
    else summary.textContent='';
    summary.hidden=!summary.textContent;
    const totals=document.querySelector('.totals');if(totals)totals.hidden=true;
  } catch (error) { showError(error.message); }
}
document.querySelector('#print-button').addEventListener('click', () => window.print());
loadPrint();