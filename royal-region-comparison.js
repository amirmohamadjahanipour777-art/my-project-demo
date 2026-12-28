import { parseNumber } from './store.js';

const months = ['فروردین','اردیبهشت','خرداد','تیر','مرداد','شهریور','مهر','آبان','آذر','دی','بهمن','اسفند'];
const colors = ['#62c8ff','#e6bc66','#63d7aa','#f18aa4','#ac9aff','#ff9858','#4ed2ce','#d49ce8','#b3d76a','#ff718a','#87a9ff','#e9a75d'];
const fa = new Intl.NumberFormat('fa-IR');
const jalali = new Intl.DateTimeFormat('en-u-ca-persian-nu-latn', {year:'numeric',month:'numeric',day:'numeric',timeZone:'UTC'});
const jalaliDisplay = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {year:'numeric',month:'short',day:'numeric',timeZone:'UTC'});
let initialized = false;

function normalize(value) {
  return String(value ?? '').normalize('NFKC').toLocaleLowerCase('fa')
    .replace(/[يى]/g,'ی').replace(/ك/g,'ک')
    .replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[‌‍‎‏‪-‮]/g,' ').replace(/s+/g,' ').trim();
}
function jalaliParts(dateText) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateText || ''))) return null;
  const date = new Date(dateText + 'T12:00:00Z');
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0,10) !== dateText) return null;
  const parts = Object.fromEntries(jalali.formatToParts(date).map(item=>[item.type,item.value]));
  return {year:Number(parts.year),month:Number(parts.month),day:Number(parts.day),date:date};
}
function tehranArea(row) {
  const values = [row.city,row.address,row.destination,row.town,row.region,row.district,row.area,row.province,row.provinceName,row.state,row.province_name];
  const normalized = values.map(normalize);
  const route = [row.shippingCategory,row.category,row.shippingMethod,row.method,row.deliveryMethod,row.serviceType].map(normalize);
  const tehran = route.some(value=>value==='تهران'||value==='tehran') ||
    [row.province,row.provinceName,row.state,row.province_name].some(value=>normalize(value)==='تهران'||normalize(value)==='tehran') ||
    normalized.some(value=>/(^| )(تهران|tehran)( |$)/.test(value));
  const regionFields = [row.region,row.district,row.area];
  if (tehran) {
    for (const value of regionFields) {
      const match = normalize(value).match(/(?:منطقه|ناحیه|district|area)\s*([0-9]{1,2})/);
      if (match) { const number=Number(match[1]); if(number>=1&&number<=22)return 'منطقه '+fa.format(number); }
    }
    if (normalized.some(value=>/(^| )دولت آباد( |$)/.test(value))) return 'منطقه '+fa.format(20);
    return 'حومه';
  }
  const all = normalized.join(' ');
  const karaj = /(^| )(کرج|karaj)( |$)/.test(all);
  const alborzCities = ['فردیس','هشتگرد','نظرآباد','طالقان','اشتهارد','محمدشهر','گرمدره','کمالشهر','ماهدشت','چهارباغ','گلسار'];
  if (all.includes('البرز') || karaj || alborzCities.some(city=>all.includes(city))) return karaj ? 'کرج' : 'البرز';
  return null;
}
function svgNode(name,attrs={},text) {
  const node=document.createElementNS('http://www.w3.org/2000/svg',name);
  Object.entries(attrs).forEach(([key,value])=>node.setAttribute(key,String(value)));
  if(text!==undefined)node.textContent=text;
  return node;
}
function safeCell(value) { return String(value ?? '').trim() || '—'; }

export function initRoyalRegionComparison(token) {
  if(initialized)return;
  initialized=true;
  const view=document.querySelector('#region-comparison-view');
  const select=document.querySelector('#region-select');
  const year=document.querySelector('#region-year');
  const add=document.querySelector('#region-add');
  const selectedBox=document.querySelector('#region-selected');
  const legend=document.querySelector('#region-legend');
  const svg=document.querySelector('#region-chart');
  const chartWrap=document.querySelector('#region-chart-wrap');
  const empty=document.querySelector('#region-empty');
  const status=document.querySelector('#region-status');
  const dialog=document.querySelector('#region-detail-dialog');
  const dialogTitle=document.querySelector('#region-detail-title');
  const search=document.querySelector('#region-detail-search');
  const tbody=document.querySelector('#region-detail-body');
  const detailStatus=document.querySelector('#region-detail-status');
  const close=document.querySelector('#region-detail-close');
  const options=Array.from({length:22},(_,index)=>'منطقه '+fa.format(index+1)).concat(['حومه','البرز','کرج']);
  let reports=[];
  let regions=[];
  let loading=false;
  let loaded=false;

  function setStatus(message,error=false){status.textContent=message||'';status.classList.toggle('is-error',Boolean(error));}
  function fillYears(){
    const years=[1405,1406,1407];
    year.replaceChildren(...years.map(value=>new Option(fa.format(value),String(value))));
    year.value='1405';
  }
  function rowsForRegionMonth(region,monthIndex){
    const result=[];
    const selectedYear=Number(year.value);
    for(const list of reports){
      const dateText=String(list.date||list.listDate||'');
      const parts=jalaliParts(dateText);
      if(!parts||parts.year!==selectedYear||parts.month!==monthIndex+1)continue;
      for(const original of Array.isArray(list.rows)?list.rows:[]){
        const row={...original,date:dateText,shippingCategory:list.category||list.shippingCategory||original.category||''};
        if(tehranArea(row)===region)result.push({row,list,date:dateText});
      }
    }
    return result;
  }
  function renderSelected(){
    selectedBox.replaceChildren();
    regions.forEach((region,index)=>{
      const chip=document.createElement('div');chip.className='region-chip';
      const label=document.createElement('span');label.textContent=region;
      label.style.setProperty('--region-color',colors[index%colors.length]);
      const remove=document.createElement('button');remove.type='button';remove.className='region-remove';remove.textContent='×';remove.setAttribute('aria-label','حذف '+region);
      remove.addEventListener('click',()=>{regions=regions.filter(item=>item!==region);renderSelected();renderChart();});
      chip.append(label,remove);selectedBox.append(chip);
    });
    const selectedSet=new Set(regions);
    for(const option of select.options){if(option.value)option.disabled=selectedSet.has(option.value);}
  }
  function renderLegend(){
    legend.replaceChildren();
    regions.forEach((region,index)=>{
      const item=document.createElement('div');item.className='region-legend-item';
      const swatch=document.createElement('span');swatch.className='region-legend-swatch';swatch.style.backgroundColor=colors[index%colors.length];
      const name=document.createElement('strong');name.textContent=region;
      item.append(swatch,name);legend.append(item);
    });
  }
  function showDetails(region,monthIndex){
    const records=rowsForRegionMonth(region,monthIndex);
    dialogTitle.textContent='جزئیات خرید مشتریان '+region+' در '+months[monthIndex];
    search.value='';tbody.replaceChildren();detailStatus.textContent='';
    const customers=new Map();
    records.forEach(({row})=>{
      const code=String(row.code||'').trim();
      const name=String(row.customer||row.name||'').trim();
      const key=code?'code:'+normalize(code):'name:'+normalize(name||'بدون نام');
      if(!customers.has(key))customers.set(key,{code,name:name||'—',total:0});
      const customer=customers.get(key);
      if(!customer.name||customer.name==='—')customer.name=name||'—';
      customer.total+=parseNumber(row.value);
    });
    const sorted=[...customers.values()].sort((a,b)=>b.total-a.total||a.name.localeCompare(b.name,'fa'));
    if(!sorted.length){
      const tr=document.createElement('tr'),td=document.createElement('td');td.colSpan=3;td.className='region-detail-empty';td.textContent='برای این منطقه و ماه خریدی ثبت نشده است.';tr.append(td);tbody.append(tr);
    } else {
      sorted.forEach((customer,index)=>{
        const tr=document.createElement('tr');
        const amount=Math.round(customer.total);
        const opacity=sorted.length===1?0.28:0.42-(index/(sorted.length-1))*0.34;
        tr.style.backgroundColor='rgba(35, 145, 97, '+opacity.toFixed(3)+')';
        const amountText=fa.format(amount);
        [safeCell(customer.code),safeCell(customer.name),amountText].forEach((value,column)=>{
          const td=document.createElement('td');td.textContent=value;
          if(column===2)td.className='region-detail-amount';
          tr.append(td);
        });
        tr.dataset.search=normalize([customer.code,customer.name,amountText].join(' '));
        tbody.append(tr);
      });
    }
    if(typeof dialog.showModal==='function')dialog.showModal();else dialog.setAttribute('open','');
    search.focus();
  }
  function renderChart(){
    renderLegend();
    svg.replaceChildren();
    if(!regions.length){chartWrap.hidden=true;empty.hidden=false;empty.textContent='برای نمایش نمودار، یک یا چند منطقه اضافه کنید.';return;}
    chartWrap.hidden=false;empty.hidden=true;
    const selectedYear=Number(year.value);
    const series=regions.map(region=>{
      const values=Array(12).fill(0);let count=0;
      reports.forEach(list=>{
        const parts=jalaliParts(list.date||list.listDate);
        if(!parts||parts.year!==selectedYear||parts.month<1||parts.month>12)return;
        for(const source of Array.isArray(list.rows)?list.rows:[]){
          const row={...source,shippingCategory:list.category||list.shippingCategory||source.category||''};
          if(tehranArea(row)===region){values[parts.month-1]+=parseNumber(row.value);count++;}
        }
      });
      return {region,values,count};
    });
    const all=series.flatMap(item=>item.values),rawMax=Math.max(0,...all);
    const power=rawMax>0?Math.pow(10,Math.floor(Math.log10(rawMax))):1;
    const fraction=rawMax>0?rawMax/power:1;
    const nice=fraction<=1?1:fraction<=2?2:fraction<=5?5:10;
    const maxValue=nice*power;
    const W=1120,H=450,left=94,right=28,top=30,bottom=350,plotW=W-left-right,plotH=bottom-top;
    svg.setAttribute('viewBox','0 0 '+W+' '+H);svg.setAttribute('role','img');
    svg.setAttribute('aria-label','مقایسه فروش مناطق تهران در سال '+fa.format(selectedYear));
    svg.append(svgNode('text',{x:20,y:(top+bottom)/2,transform:'rotate(-90 20 '+((top+bottom)/2)+')',class:'region-axis-title','text-anchor':'middle'},'فروش (ریال)'));
    for(let tick=0;tick<=4;tick++){
      const value=maxValue*tick/4,y=bottom-plotH*tick/4;
      svg.append(svgNode('line',{x1:left,y1:y,x2:W-right,y2:y,class:'region-gridline'}));
      svg.append(svgNode('text',{x:left-12,y:y+4,class:'region-axis-label','text-anchor':'end'},fa.format(Math.round(value))));
    }
    const pointData=[];
    months.forEach((month,index)=>{
      const x=left+plotW*index/11;
      svg.append(svgNode('line',{x1:x,y1:bottom,x2:x,y2:bottom+6,class:'region-axis-tick'}));
      svg.append(svgNode('text',{x:x,y:bottom+29,class:'region-month-label','text-anchor':'middle'},month));
    });
    svg.append(svgNode('line',{x1:left,y1:top,x2:left,y2:bottom,class:'region-axis-line'}));
    svg.append(svgNode('line',{x1:left,y1:bottom,x2:W-right,y2:bottom,class:'region-axis-line'}));
    svg.append(svgNode('text',{x:(left+W-right)/2,y:425,class:'region-axis-title','text-anchor':'middle'},'ماه‌های سال شمسی'));
    series.forEach((item,seriesIndex)=>{
      const points=item.values.map((value,monthIndex)=>({x:left+plotW*monthIndex/11,y:bottom-plotH*value/maxValue,value,month:monthIndex}));
      const path=points.map((point,index)=>(index?'L ':'M ')+point.x.toFixed(2)+' '+point.y.toFixed(2)).join(' ');
      const color=colors[seriesIndex%colors.length];
      svg.append(svgNode('path',{d:path,fill:'none',stroke:color,'stroke-width':3.5,'stroke-linecap':'round','stroke-linejoin':'round',class:'region-line'}));
      points.forEach(point=>{
        const circle=svgNode('circle',{cx:point.x,cy:point.y,r:7,fill:color,stroke:'#101622','stroke-width':2,class:'region-point',tabindex:0,role:'button','aria-label':item.region+'، '+months[point.month]+'، '+fa.format(Math.round(point.value))+' ریال؛ نمایش جزئیات سفارش‌ها'});
        const title=svgNode('title',{},item.region+' · '+months[point.month]+' · '+fa.format(Math.round(point.value))+' ریال');circle.append(title);
        circle.addEventListener('click',()=>showDetails(item.region,point.month));
        circle.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();showDetails(item.region,point.month);}});
        svg.append(circle);
      });
    });
    const hasOrders=series.some(item=>item.count>0);
    setStatus(hasOrders?'':'برای مناطق انتخاب‌شده در سال '+fa.format(selectedYear)+' داده‌ای ثبت نشده است.');
  }
  async function loadReports(){
    if(loaded||loading)return;
    loading=true;setStatus('در حال دریافت گزارش‌های واقعی سفارش‌ها…');
    try{
      const all=[];let offset=0,more=true,rounds=0;
      while(more&&rounds<100){
        const response=await fetch('/api/manager/reports?offset='+offset,{headers:{'x-app-token':token}});
        if(!response.ok)throw new Error('reports');
        const body=await response.json();if(!Array.isArray(body.lists))throw new Error('report shape');
        all.push(...body.lists);more=Boolean(body.hasMore);if(!body.lists.length)break;offset+=body.lists.length;rounds++;
      }
      if(more)throw new Error('report limit');
      reports=all;loaded=true;fillYears();setStatus(reports.length?'':'هنوز سفارشی برای گزارش ثبت نشده است.');renderChart();
    }catch{
      setStatus('دریافت گزارش‌های سفارش انجام نشد؛ ورود مدیر و دسترسی به گزارش‌ها را بررسی کنید.',true);
      empty.hidden=false;empty.textContent='دادهٔ واقعی برای نمایش دریافت نشد.';chartWrap.hidden=true;
    }finally{loading=false;}
  }
  select.replaceChildren(new Option('انتخاب کنید',''),...options.map(value=>new Option(value,value)));
  add.addEventListener('click',()=>{
    const value=select.value;
    if(!value||regions.includes(value))return;
    regions.push(value);select.value='';renderSelected();renderChart();
  });
  year.addEventListener('change',renderChart);
  search.addEventListener('input',()=>{
    const query=normalize(search.value);let shown=0;
    for(const row of tbody.querySelectorAll('tr')){
      if(row.querySelector('.region-detail-empty'))continue;
      const match=!query||normalize(row.dataset.search).includes(query);row.hidden=!match;if(match)shown++;
    }
    detailStatus.textContent=query?(shown?fa.format(shown)+' نتیجه':'موردی پیدا نشد.'):'';
  });
  close.addEventListener('click',()=>dialog.close());
  dialog.addEventListener('click',event=>{if(event.target===dialog)dialog.close();});
  renderSelected();
  if(view&&!view.hidden)loadReports();
  else {const observer=new MutationObserver(()=>{if(!view.hidden){observer.disconnect();loadReports();}});observer.observe(view,{attributes:true,attributeFilter:['hidden']});}
}
