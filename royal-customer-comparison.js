import { parseNumber } from './store.js';

const months = ['فروردین','اردیبهشت','خرداد','تیر','مرداد','شهریور','مهر','آبان','آذر','دی','بهمن','اسفند'];
const colors = ['#5dc8ff','#e4bd67','#67d7ae','#f08ca3','#ad9aff','#ff9b58','#49d4d3','#cf9ee8','#a9cf5e','#ff7590','#86aaff','#e8a95d'];
const fa = new Intl.NumberFormat('fa-IR');
const jalali = new Intl.DateTimeFormat('en-u-ca-persian-nu-latn', {year:'numeric',month:'numeric',day:'numeric',timeZone:'UTC'});
let started = false;

function parts(dateText) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateText || ''))) return null;
  const date = new Date(dateText + 'T12:00:00Z');
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0,10) !== dateText) return null;
  const values = Object.fromEntries(jalali.formatToParts(date).map(part => [part.type, part.value]));
  return {year:Number(values.year), month:Number(values.month)};
}
function normalize(value) {
  return String(value || '').trim().toLocaleLowerCase('fa').replace(/[يى]/g,'ی').replace(/ك/g,'ک')
    .replace(/[۰-۹]/g, digit => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
    .replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit))).replace(/\s+/g,' ');
}
function svgNode(name, attrs, text) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', name);
  Object.entries(attrs || {}).forEach(([key,value]) => node.setAttribute(key, String(value)));
  if (text !== undefined) node.textContent = text;
  return node;
}

export function initRoyalCustomerComparison(token) {
  if (started) return;
  started = true;
  const view = document.querySelector('#comparison-view');
  const list = document.querySelector('#compare-customer-list');
  const addButton = document.querySelector('#compare-add-customer');
  const yearSelect = document.querySelector('#compare-year');
  const status = document.querySelector('#compare-status');
  const empty = document.querySelector('#compare-empty');
  const chartWrap = document.querySelector('#compare-chart-wrap');
  const svg = document.querySelector('#compare-chart');
  const legend = document.querySelector('#compare-legend');
  const tooltip = document.querySelector('#compare-tooltip');
  let reports = [];
  let excelDirectory = [];
  let directory = [];
  let rows = [];
  let nextId = 0;

  function setStatus(message, error) {
    status.textContent = message || '';
    status.classList.toggle('is-error', Boolean(error));
  }
  function buildDirectory() {
    const byKey = new Map();
    for (const report of reports) {
      for (const item of Array.isArray(report.rows) ? report.rows : []) {
        const name = String(item.customer || item.name || '').trim();
        const code = String(item.code || '').trim();
        if (!name && !code) continue;
        const key = code ? 'c:' + normalize(code) : 'n:' + normalize(name);
        const current = byKey.get(key);
        if (!current) byKey.set(key, {name:name || code, code:code, key:key});
        else if (!current.name && name) current.name = name;
      }
    }
    for (const item of excelDirectory) {
      const name = String(item.name || '').trim();
      const code = String(item.code || '').trim();
      if (!name && !code) continue;
      const key = code ? 'c:' + normalize(code) : 'n:' + normalize(name);
      if (!byKey.has(key)) byKey.set(key, {name:name || code, code:code, key:key});
    }
    directory = Array.from(byKey.values()).sort((a,b) => a.name.localeCompare(b.name, 'fa'));
  }
  function populateYears() {
    const current = Number(new Intl.DateTimeFormat('en-u-ca-persian-nu-latn', {year:'numeric'}).format(new Date()));
    const years = new Set([1405,1406,1407,current,current-1,current-2,current-3]);
    reports.forEach(report => { const p = parts(report.date || report.listDate); if (p) years.add(p.year); });
    yearSelect.replaceChildren(...Array.from(years).filter(Number.isFinite).sort((a,b) => b-a).map(year => new Option(fa.format(year), String(year))));
    yearSelect.value = String(current);
  }
  function suggestionRow(row, matches) {
    row.results.replaceChildren();
    matches.forEach(customer => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'compare-suggestion';
      const name = document.createElement('strong');
      name.textContent = customer.name;
      const code = document.createElement('small');
      code.textContent = customer.code ? 'کد ' + customer.code : 'بدون کد';
      button.append(name, code);
      button.addEventListener('click', () => choose(row, customer));
      row.results.append(button);
    });
    row.results.hidden = matches.length === 0;
  }
  function choose(row, customer) {
    row.customer = {name:String(customer.name || customer.code || '').trim(), code:String(customer.code || '').trim(), key:customer.key || (customer.code ? 'c:' + normalize(customer.code) : 'n:' + normalize(customer.name))};
    row.selected.hidden = false;
    row.selected.classList.add('has-customer');
    row.selectedName.textContent = row.customer.name;
    row.selectedCode.textContent = row.customer.code ? 'کد ' + row.customer.code : 'ثبت دستی';
    row.results.hidden = true;
    row.manual.hidden = true;
    renderChart();
  }
  function clearRow(row) {
    row.customer = null;
    row.search.value = '';
    row.searchBox.hidden = false;
    row.selected.hidden = false;
    row.selected.classList.remove('has-customer');
    row.selectedName.textContent = 'نام مشتری انتخاب نشده';
    row.selectedCode.textContent = 'جست‌وجو کنید یا نام را دستی ثبت کنید';
    row.results.hidden = true;
    row.manual.hidden = true;
    row.search.focus();
    renderChart();
  }
  function makeRow() {
    const row = {id:++nextId, customer:null};
    const card = document.createElement('article');
    card.className = 'compare-customer-row';
    const top = document.createElement('div');
    top.className = 'compare-row-top';
    const label = document.createElement('label');
    label.className = 'compare-row-label';
    label.textContent = 'مشتری ' + fa.format(row.id);
    const searchBox = document.createElement('div');
    searchBox.className = 'compare-search-box';
    const search = document.createElement('input');
    search.type = 'search';
    search.className = 'compare-search';
    search.placeholder = 'نام یا کد مشتری';
    search.autocomplete = 'off';
    search.setAttribute('aria-label', 'جست‌وجوی مشتری ' + fa.format(row.id) + ' با نام یا کد');
    searchBox.append(search);
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'compare-remove';
    remove.textContent = 'حذف';
    remove.setAttribute('aria-label', 'حذف مشتری ' + fa.format(row.id));
    top.append(label, remove);
    const fields = document.createElement('div');
    fields.className = 'compare-customer-fields';
    const selected = document.createElement('div');
    selected.className = 'compare-selected';
    const selectedCopy = document.createElement('div');
    selectedCopy.className = 'compare-selected-copy';
    const selectedName = document.createElement('strong');
    const selectedCode = document.createElement('small');
    selectedName.textContent = 'نام مشتری انتخاب نشده';
    selectedCode.textContent = 'جست‌وجو کنید یا نام را دستی ثبت کنید';
    selectedCopy.append(selectedName, selectedCode);
    const change = document.createElement('button');
    change.type = 'button';
    change.className = 'compare-change';
    change.textContent = 'تغییر';
    selected.append(selectedCopy, change);
    fields.append(searchBox, selected);
    const results = document.createElement('div');
    results.className = 'compare-suggestions';
    results.hidden = true;
    const manual = document.createElement('div');
    manual.className = 'compare-manual';
    manual.hidden = true;
    const manualMessage = document.createElement('span');
    manualMessage.textContent = 'مشتری پیدا نشد.';
    const manualButton = document.createElement('button');
    manualButton.type = 'button';
    manualButton.textContent = 'ثبت نام دستی';
    manual.append(manualMessage, manualButton);
    card.append(top, fields, results, manual);
    row.card = card;
    row.search = search;
    row.searchBox = searchBox;
    row.selected = selected;
    row.selectedName = selectedName;
    row.selectedCode = selectedCode;
    row.results = results;
    row.manual = manual;
    row.remove = remove;
    rows.push(row);
    list.append(card);

    search.addEventListener('input', () => {
      const query = normalize(search.value);
      row.manual.hidden = true;
      if (row.customer && query !== normalize(row.customer.name) && query !== normalize(row.customer.code)) {
        row.customer = null;
        row.selected.classList.remove('has-customer');
        row.selectedName.textContent = 'نام مشتری انتخاب نشده';
        row.selectedCode.textContent = 'جست‌وجو کنید یا نام را دستی ثبت کنید';
        renderChart();
      }
      if (!query) { results.hidden = true; return; }
      const exactCode = directory.find(customer => customer.code && normalize(customer.code) === query);
      if (exactCode) { choose(row, exactCode); return; }
      const matches = directory.filter(customer => normalize(customer.name).includes(query) || (customer.code && normalize(customer.code).includes(query)))
        .sort((a,b) => {
          const score = customer => normalize(customer.name).startsWith(query) ? 0 : (customer.code && normalize(customer.code).startsWith(query) ? 1 : 2);
          return score(a) - score(b) || a.name.localeCompare(b.name, 'fa');
        }).slice(0,8);
      suggestionRow(row, matches);
      row.manual.hidden = matches.length > 0;
      if (matches.length === 0) row.manual.firstElementChild.textContent = 'مشتری پیدا نشد؛ نام را دستی ثبت کنید.';
    });
    manualButton.addEventListener('click', () => {
      const name = search.value.trim();
      if (name) choose(row, {name:name, code:'', key:'n:' + normalize(name)});
    });
    change.addEventListener('click', () => clearRow(row));
    remove.addEventListener('click', () => {
      rows = rows.filter(item => item !== row);
      card.remove();
      renderChart();
    });
    return row;
  }
  function totalsFor(customer, selectedYear) {
    const totals = Array(12).fill(0);
    const codeKey = normalize(customer.code);
    const nameKey = normalize(customer.name);
    for (const report of reports) {
      const date = parts(report.date || report.listDate);
      if (!date || date.year !== selectedYear || date.month < 1 || date.month > 12) continue;
      for (const item of Array.isArray(report.rows) ? report.rows : []) {
        const rowCode = normalize(item.code || '');
        const rowName = normalize(item.customer || item.name || '');
        const matched = codeKey ? rowCode === codeKey : rowName === nameKey;
        if (matched) totals[date.month - 1] += parseNumber(item.value);
      }
    }
    return totals;
  }
  function renderLegend(customers) {
    legend.replaceChildren();
    customers.forEach((customer,index) => {
      const item = document.createElement('div');
      item.className = 'compare-legend-item';
      const swatch = document.createElement('span');
      swatch.className = 'compare-legend-swatch';
      swatch.style.backgroundColor = colors[index % colors.length];
      const name = document.createElement('strong');
      name.textContent = customer.name;
      const code = document.createElement('small');
      code.textContent = customer.code ? 'کد ' + customer.code : 'دستی';
      item.append(swatch, name, code);
      legend.append(item);
    });
  }
  function showTooltip(event, customer, month, amount) {
    tooltip.textContent = customer.name + ' · ' + months[month] + ' · ' + fa.format(amount) + ' ریال';
    tooltip.hidden = false;
    const box = chartWrap.getBoundingClientRect();
    const pointBox = event.currentTarget.getBoundingClientRect();
    const clientX = Number.isFinite(event.clientX) ? event.clientX : pointBox.left + pointBox.width / 2;
    const clientY = Number.isFinite(event.clientY) ? event.clientY : pointBox.top + pointBox.height / 2;
    const left = Math.max(8, Math.min(clientX - box.left + 12, box.width - Math.min(280, box.width - 16)));
    const top = Math.max(8, clientY - box.top - 46);
    tooltip.style.left = left + 'px';
    tooltip.style.top = top + 'px';
  }
  function renderChart() {
    const customers = rows.map(row => row.customer).filter(Boolean);
    renderLegend(customers);
    if (!customers.length) {
      chartWrap.hidden = true;
      empty.hidden = false;
      empty.textContent = 'مشتری‌ها را انتخاب کنید تا نمودار نمایش داده شود.';
      svg.replaceChildren();
      return;
    }
    empty.hidden = true;
    chartWrap.hidden = false;
    tooltip.hidden = true;
    const selectedYear = Number(yearSelect.value);
    const series = customers.map(customer => ({customer:customer, values:totalsFor(customer, selectedYear)}));
    const allValues = series.flatMap(item => item.values);
    const rawMax = Math.max(0, ...allValues);
    const power = rawMax > 0 ? Math.pow(10, Math.floor(Math.log10(rawMax))) : 1;
    const fraction = rawMax > 0 ? rawMax / power : 1;
    const niceFactor = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10;
    const maxValue = niceFactor * power;
    const W = 1000, H = 430, left = 110, right = 970, top = 28, bottom = 337;
    const plotW = right - left, plotH = bottom - top;
    svg.replaceChildren();
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.setAttribute('aria-label', 'مقایسه مجموع مبلغ خرید مشتریان در سال ' + fa.format(selectedYear));
    svg.append(svgNode('text',{x:23,y:(top+bottom)/2,transform:'rotate(-90 23 '+((top+bottom)/2)+')',class:'compare-axis-title','text-anchor':'middle'},'مجموع خرید (ریال)'));
    for (let tick=0; tick<=4; tick++) {
      const value = maxValue * tick / 4;
      const y = bottom - plotH * tick / 4;
      svg.append(svgNode('line',{x1:left,y1:y,x2:right,y2:y,class:'compare-gridline'}));
      svg.append(svgNode('text',{x:left-12,y:y+4,class:'compare-axis-label','text-anchor':'end'},fa.format(Math.round(value))));
    }
    months.forEach((month,index) => {
      const x = right - plotW * index / 11;
      svg.append(svgNode('line',{x1:x,y1:bottom,x2:x,y2:bottom+5,class:'compare-axis-tick'}));
      svg.append(svgNode('text',{x:x,y:bottom+24,class:'compare-month-label','text-anchor':'middle'},month));
    });
    svg.append(svgNode('line',{x1:left,y1:top,x2:left,y2:bottom,class:'compare-axis-line'}));
    svg.append(svgNode('line',{x1:left,y1:bottom,x2:right,y2:bottom,class:'compare-axis-line'}));
    svg.append(svgNode('text',{x:(left+right)/2,y:408,class:'compare-axis-title','text-anchor':'middle'},'ماه‌های سال شمسی'));
    series.forEach((item,seriesIndex) => {
      const points = item.values.map((value,monthIndex) => ({x:right-plotW*monthIndex/11,y:bottom-plotH*value/maxValue,value:value,month:monthIndex}));
      const path = points.map((point,index) => (index ? 'L ' : 'M ') + point.x.toFixed(2) + ' ' + point.y.toFixed(2)).join(' ');
      const color = colors[seriesIndex % colors.length];
      svg.append(svgNode('path',{d:path,fill:'none',stroke:color,'stroke-width':3,'stroke-linecap':'round','stroke-linejoin':'round',class:'compare-series-line'}));
      points.forEach(point => {
        const circle = svgNode('circle',{cx:point.x,cy:point.y,r:5,fill:color,stroke:'#0d1220','stroke-width':2,class:'compare-point',tabindex:0,role:'img','aria-label':item.customer.name+'، '+months[point.month]+'، '+fa.format(point.value)+' ریال'});
        const title = svgNode('title',{},item.customer.name+' · '+months[point.month]+' · '+fa.format(point.value)+' ریال');
        circle.append(title);
        circle.addEventListener('pointerenter',event => showTooltip(event,item.customer,point.month,point.value));
        circle.addEventListener('pointermove',event => showTooltip(event,item.customer,point.month,point.value));
        circle.addEventListener('pointerleave',() => {tooltip.hidden=true});
        circle.addEventListener('focus',event => showTooltip(event,item.customer,point.month,point.value));
        circle.addEventListener('blur',() => {tooltip.hidden=true});
        svg.append(circle);
      });
    });
  }
  async function loadReports() {
    setStatus('در حال دریافت فهرست مشتریان و گزارش‌ها…');
    const excelPromise = fetch('royal-customer-directory.json')
      .then(response => response.ok ? response.json() : {customers:[]})
      .then(body => { excelDirectory = Array.isArray(body.customers) ? body.customers : []; buildDirectory(); return excelDirectory; })
      .catch(() => { excelDirectory = []; buildDirectory(); return excelDirectory; });
    let failed = false;
    try {
      const loaded = [];
      let offset = 0, more = true, rounds = 0;
      while (more && rounds < 100) {
        const response = await fetch('/api/manager/reports?offset=' + offset, {headers:{'x-app-token':token}});
        if (!response.ok) throw new Error('گزارش‌ها دریافت نشدند.');
        const body = await response.json();
        if (!Array.isArray(body.lists)) throw new Error('ساختار گزارش معتبر نیست.');
        loaded.push(...body.lists);
        more = Boolean(body.hasMore);
        if (!body.lists.length) break;
        offset += body.lists.length;
        rounds++;
      }
      if (more) throw new Error('تعداد گزارش‌ها بیش از حد مجاز است.');
      reports = loaded;
    } catch (error) {
      reports = [];
      failed = true;
    }
    excelDirectory = await excelPromise;
    buildDirectory();
    populateYears();
    setStatus(failed ? 'داده‌های فروش دریافت نشد؛ مقادیر نمودار صفر نمایش داده می‌شوند.' : '', failed);
    renderChart();
  }
  addButton.addEventListener('click', () => makeRow());
  yearSelect.addEventListener('change', renderChart);
  makeRow();
  if (view && !view.hidden) loadReports();
  else {
    const observer = new MutationObserver(() => {
      if (!view.hidden) { observer.disconnect(); loadReports(); }
    });
    observer.observe(view, {attributes:true,attributeFilter:['hidden']});
  }
}
