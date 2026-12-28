import { parseNumber } from './store.js';
import { provinceForRow } from './royal-dashboard-charts.js';

const provinces = ['آذربایجان شرقی','آذربایجان غربی','اردبیل','اصفهان','البرز','ایلام','بوشهر','چهارمحال و بختیاری','خراسان جنوبی','خراسان رضوی','خراسان شمالی','خوزستان','زنجان','سمنان','سیستان و بلوچستان','فارس','قزوین','قم','کردستان','کرمان','کرمانشاه','کهگیلویه و بویراحمد','گلستان','گیلان','لرستان','مازندران','مرکزی','هرمزگان','همدان','یزد'];
const months = ['فروردین','اردیبهشت','خرداد','تیر','مرداد','شهریور','مهر','آبان','آذر','دی','بهمن','اسفند'];
const fa = new Intl.NumberFormat('fa-IR');
const jalali = new Intl.DateTimeFormat('en-u-ca-persian-nu-latn',{year:'numeric',month:'numeric',timeZone:'UTC'});
let initialized = false;

function normalize(value) {
  return String(value ?? '').normalize('NFKC').toLocaleLowerCase('fa')
    .replace(/[يى]/g,'ی').replace(/ك/g,'ک')
    .replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[\u200c\u200d\u200e\u200f\u202a-\u202e]/g,' ').replace(/\s+/g,' ').trim();
}
function jalaliParts(dateText) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateText || ''))) return null;
  const date = new Date(dateText + 'T12:00:00Z');
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0,10) !== dateText) return null;
  const parts = Object.fromEntries(jalali.formatToParts(date).map(item=>[item.type,item.value]));
  return {year:Number(parts.year),month:Number(parts.month)};
}
function svgNode(name,attrs={},text) {
  const node=document.createElementNS('http://www.w3.org/2000/svg',name);
  Object.entries(attrs).forEach(([key,value])=>node.setAttribute(key,String(value)));
  if(text!==undefined)node.textContent=text;
  return node;
}

export function initRoyalCountyComparison(token) {
  if(initialized)return;
  initialized=true;
  const view=document.querySelector('#county-comparison-view');
  const fields=document.querySelector('#county-province-selects');
  const addProvince=document.querySelector('#county-add-province');
  const year=document.querySelector('#county-year');
  const locationInput=document.querySelector('#county-location-input');
  const addLocation=document.querySelector('#county-add-location');
  const selectedBox=document.querySelector('#county-selected');
  const legend=document.querySelector('#county-legend');
  const svg=document.querySelector('#county-chart');
  const chartWrap=document.querySelector('#county-chart-wrap');
  const tooltip=document.querySelector('#county-tooltip');
  const empty=document.querySelector('#county-empty');
  const status=document.querySelector('#county-status');
  const chartYear=document.querySelector('#county-chart-year');
  let reports=[];
  let locationTerms=[];
  let loaded=false;
  let loading=false;
  let loadError='';
  let provinceDataAvailable=false;

  function setStatus(text,isError=false){status.textContent=text||'';status.classList.toggle('is-error',Boolean(isError));}
  function selectedProvinces(){return [...new Set([...fields.querySelectorAll('select')].map(item=>item.value).filter(Boolean))];}
  function refreshSelects(){
    const selects=[...fields.querySelectorAll('select')];
    const chosen=selects.map(item=>item.value).filter(Boolean);
    selects.forEach(select=>{
      for(const option of select.options) option.disabled=Boolean(option.value&&chosen.includes(option.value)&&option.value!==select.value);
    });
    addProvince.disabled=selects.length>=provinces.length;
  }
  function makeProvinceSelect(){
    const select=document.createElement('select');
    select.className='county-province-select';
    select.setAttribute('aria-label','انتخاب استان برای مقایسه');
    select.append(new Option('استان را انتخاب کنید',''));
    provinces.forEach(name=>select.append(new Option(name,name)));
    select.addEventListener('change',()=>{refreshSelects();renderSelected();renderChart();});
    fields.append(select);
    refreshSelects();
  }
  function addChip(name,kind,index,color){
    const chip=document.createElement('div');chip.className='county-chip';
    const mark=document.createElement('span');mark.className='county-chip-mark';mark.style.setProperty('--county-color',color);
    const label=document.createElement('span');label.textContent=name+(kind==='province'?' · استان':' · شهر/منطقه');
    const remove=document.createElement('button');remove.type='button';remove.className='county-chip-remove';remove.textContent='×';remove.setAttribute('aria-label','حذف '+name+' از مقایسه');
    remove.addEventListener('click',()=>{
      if(kind==='province'){
        const select=[...fields.querySelectorAll('select')].find(item=>item.value===name);
        if(select)select.remove();refreshSelects();
      } else locationTerms.splice(index,1);
      renderSelected();renderChart();
    });
    chip.append(mark,label,remove);selectedBox.append(chip);
  }
  function seriesColor(index){return 'hsl('+Math.round((index*137.508)%360)+' 78% 68%)';}
  function renderSelected(){
    selectedBox.replaceChildren();
    let index=0;
    selectedProvinces().forEach(name=>{addChip(name,'province',0,seriesColor(index));index++;});
    locationTerms.forEach((name,i)=>{addChip(name,'location',i,seriesColor(index));index++;});
  }
  function currentYear(){
    const parts=Object.fromEntries(jalali.formatToParts(new Date()).map(item=>[item.type,item.value]));
    return Number(parts.year);
  }
  function fillYears(){
    const years=[1405,1406,1407];
    year.replaceChildren(...years.map(value=>new Option(fa.format(value),String(value))));
    year.value='1405';
    chartYear.textContent=fa.format(1405);
  }
  function rowsForSeries(item,selectedYear){
    const values=Array(12).fill(0);let count=0;
    for(const list of reports){
      const parts=jalaliParts(list.date||list.listDate);
      if(!parts||parts.year!==selectedYear||parts.month<1||parts.month>12)continue;
      for(const row of Array.isArray(list.rows)?list.rows:[]){
        let matches=false;
        if(item.kind==='province') matches=normalize(provinceForRow({...row,shippingCategory:list.category||list.shippingCategory||row.category||''})||'')===normalize(item.name);
        else matches=[row.city,row.region,row.address].some(value=>normalize(value)===normalize(item.name));
        if(!matches)continue;
        values[parts.month-1]+=parseNumber(row.value);
        count++;
      }
    }
    return {name:item.name,kind:item.kind,values,count};
  }
  function showTooltip(event,item,month,value,point){
    tooltip.textContent=item.name+' · '+months[month]+' · '+fa.format(Math.round(value))+' ریال';
    tooltip.hidden=false;
    const rect=chartWrap.getBoundingClientRect();
    let x,y;
    if(event&&Number.isFinite(event.clientX)){x=event.clientX-rect.left+chartWrap.scrollLeft;y=event.clientY-rect.top+chartWrap.scrollTop;}
    else{x=point.x/1200*svg.clientWidth;y=point.y/500*svg.clientHeight;}
    tooltip.style.left=Math.max(8,Math.min(x+12,Math.max(8,svg.clientWidth-tooltip.offsetWidth-8)))+'px';
    tooltip.style.top=Math.max(8,Math.min(y-38,Math.max(8,svg.clientHeight-tooltip.offsetHeight-8)))+'px';
  }
  function renderLegend(series){
    legend.replaceChildren();
    legend.hidden=!series.length;
    series.forEach((item,index)=>{
      const entry=document.createElement('div');entry.className='county-legend-item';
      const swatch=document.createElement('span');swatch.className='county-legend-swatch';swatch.style.backgroundColor=seriesColor(index);
      const label=document.createElement('strong');label.textContent=item.name;
      entry.append(swatch,label);legend.append(entry);
    });
  }
  function renderChart(){
    svg.replaceChildren();tooltip.hidden=true;
    const selectedYear=Number(year.value)||currentYear();
    chartYear.textContent=fa.format(selectedYear);
    const candidates=selectedProvinces().map(name=>({name,kind:'province'})).concat(locationTerms.map(name=>({name,kind:'location'})));
    const series=candidates.map(item=>rowsForSeries(item,selectedYear)).filter(item=>item.count>0);
    renderLegend(series);
    if(!series.length){
      chartWrap.hidden=true;
      let emptyMessage='';
      if(loadError)emptyMessage='دریافت گزارش‌های واقعی انجام نشد؛ دسترسی حساب مدیریت را بررسی کنید.';
      else if(!loaded)emptyMessage='در حال دریافت فروش‌های ثبت‌شده…';
      else if(candidates.some(item=>item.kind==='province')&&!provinceDataAvailable)emptyMessage='از مقصدهای ثبت‌شده، استانی قابل‌شناسایی نیست؛ برای جلوگیری از حدس، نمودار استانی نمایش داده نمی‌شود.';
      else if(locationTerms.length)emptyMessage='برای «'+locationTerms.join('، ')+'» در اطلاعات واقعی کاربران فاکتوری ثبت نشده است.';
      else if(!reports.length)emptyMessage='فاکتور نهایی ثبت‌شده‌ای از A.SAMADI یا A.HOSEINPOUR در داده‌های فعلی وجود ندارد.';
      empty.textContent=emptyMessage;empty.hidden=!emptyMessage;
      return;
    }
    chartWrap.hidden=false;empty.hidden=true;
    const allValues=series.flatMap(item=>item.values);
    const rawMax=Math.max(0,...allValues);
    const power=rawMax>0?Math.pow(10,Math.floor(Math.log10(rawMax))):1;
    const fraction=rawMax>0?rawMax/power:1;
    const nice=fraction<=1?1:fraction<=2?2:fraction<=5?5:10;
    const maxValue=nice*power;
    const W=1200,H=500,left=110,right=34,top=38,bottom=390,plotW=W-left-right,plotH=bottom-top;
    svg.setAttribute('viewBox','0 0 '+W+' '+H);
    svg.setAttribute('role','img');
    svg.setAttribute('aria-label','مقایسه مبلغ فروش ماهانه در سال '+fa.format(selectedYear));
    svg.append(svgNode('text',{x:22,y:(top+bottom)/2,transform:'rotate(-90 22 '+((top+bottom)/2)+')',class:'county-axis-title','text-anchor':'middle'},'فروش (ریال)'));
    for(let tick=0;tick<=4;tick++){
      const value=maxValue*tick/4,y=bottom-plotH*tick/4;
      svg.append(svgNode('line',{x1:left,y1:y,x2:W-right,y2:y,class:'county-gridline'}));
      svg.append(svgNode('text',{x:left-12,y:y+4,class:'county-axis-label','text-anchor':'end'},fa.format(Math.round(value))));
    }
    months.forEach((month,index)=>{
      const x=left+plotW*index/11;
      svg.append(svgNode('line',{x1:x,y1:bottom,x2:x,y2:bottom+6,class:'county-axis-tick'}));
      svg.append(svgNode('text',{x,y:bottom+29,class:'county-month-label','text-anchor':'middle'},month));
    });
    svg.append(svgNode('line',{x1:left,y1:top,x2:left,y2:bottom,class:'county-axis-line'}));
    svg.append(svgNode('line',{x1:left,y1:bottom,x2:W-right,y2:bottom,class:'county-axis-line'}));
    svg.append(svgNode('text',{x:(left+W-right)/2,y:466,class:'county-axis-title','text-anchor':'middle'},'ماه‌های سال شمسی'));
    series.forEach((item,seriesIndex)=>{
      const color=seriesColor(seriesIndex);
      const points=item.values.map((value,month)=>({x:left+plotW*month/11,y:bottom-plotH*value/maxValue,value,month}));
      const path=points.map((point,index)=>(index?'L ':'M ')+point.x.toFixed(2)+' '+point.y.toFixed(2)).join(' ');
      svg.append(svgNode('path',{d:path,class:'county-line',stroke:color}));
      points.forEach(point=>{
        const circle=svgNode('circle',{cx:point.x,cy:point.y,r:6.5,fill:color,stroke:'#101622','stroke-width':2,class:'county-point',tabindex:0,role:'img','aria-label':item.name+'، '+months[point.month]+'، '+fa.format(Math.round(point.value))+' ریال'});
        const title=svgNode('title',{},item.name+' · '+months[point.month]+' · '+fa.format(Math.round(point.value))+' ریال');circle.append(title);
        circle.addEventListener('pointerenter',event=>showTooltip(event,item,point.month,point.value,point));
        circle.addEventListener('pointermove',event=>showTooltip(event,item,point.month,point.value,point));
        circle.addEventListener('pointerleave',()=>{tooltip.hidden=true;});
        circle.addEventListener('focus',()=>showTooltip(null,item,point.month,point.value,point));
        circle.addEventListener('blur',()=>{tooltip.hidden=true;});
        svg.append(circle);
      });
    });
  }
  async function loadReports(){
    if(loaded||loading)return;
    loading=true;loadError='';setStatus('در حال دریافت فاکتورهای نهایی کاربران A.SAMADI و A.HOSEINPOUR…');renderChart();
    try{
      const all=[];let offset=0,more=true,rounds=0;
      while(more&&rounds<100){
        const response=await fetch('/api/manager/reports?offset='+offset,{headers:{'x-app-token':token}});
        if(!response.ok)throw new Error('گزارش در دسترس نیست');
        const body=await response.json();
        if(!Array.isArray(body.lists))throw new Error('ساختار گزارش نامعتبر است');
        all.push(...body.lists);more=Boolean(body.hasMore);
        if(!body.lists.length)break;
        offset+=body.lists.length;rounds++;
      }
      if(more)throw new Error('دریافت گزارش کامل نشد');
      reports=all.filter(list=>['a.samadi','a.hoseinpour'].includes(String(list.username||'').toLowerCase()));
      provinceDataAvailable=reports.some(list=>(Array.isArray(list.rows)?list.rows:[]).some(row=>provinceForRow({...row,shippingCategory:list.category||list.shippingCategory||row.category||''})));
      loaded=true;
      if(!reports.length)setStatus('در داده‌های فعلی فاکتور نهایی از A.SAMADI یا A.HOSEINPOUR ثبت نشده است.');
      else if(!provinceDataAvailable)setStatus('اطلاعات واقعی دریافت شد؛ مقصدهای ثبت‌شده برای تعیین استان کافی نیستند.');
      else setStatus('اطلاعات واقعی فاکتورهای نهایی بارگیری شد.');
      renderChart();
    }catch(error){loadError=error.message||'دریافت گزارش انجام نشد';setStatus('دریافت گزارش‌های واقعی انجام نشد؛ دسترسی حساب مدیریت را بررسی کنید.',true);}
    finally{loading=false;renderChart();}
  }
  function addLocationTerm(){
    const term=locationInput.value.trim();
    if(!term)return;
    if(!locationTerms.some(item=>normalize(item)===normalize(term)))locationTerms.push(term);
    locationInput.value='';renderSelected();renderChart();
  }
  addProvince.addEventListener('click',()=>{if(fields.querySelectorAll('select').length<provinces.length)makeProvinceSelect();});
  addLocation.addEventListener('click',addLocationTerm);
  locationInput.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();addLocationTerm();}});
  year.addEventListener('change',renderChart);
  makeProvinceSelect();
  fillYears();
  renderSelected();
  renderChart();
  if(view&&!view.hidden)loadReports();
}
