const session=(()=>{try{return JSON.parse(localStorage.getItem('rj_session_v1')||'null')}catch{return null}})();
const username=String(session?.username||'').toLowerCase(),token=sessionStorage.getItem('royalJeansToken'),box=document.querySelector('#notice-list'),trigger=document.querySelector('#notice-toggle'),countNode=document.querySelector('#notice-count');
if(['a.samadi','a.hoseinpour'].includes(username)&&token&&box){
  let invoiceUnread=0;
  const formatCount=value=>new Intl.NumberFormat('fa-IR').format(value);
  function localUnread(){
    try{
      const messages=JSON.parse(localStorage.getItem('rj_admin_announcements_v1')||'[]'),read=JSON.parse(localStorage.getItem('rj_staff_notice_read_v1')||'[]');
      return Array.isArray(messages)?messages.filter(message=>!read.includes(message.id)).length:0;
    }catch{return 0}
  }
  function syncIndicator(){
    const total=invoiceUnread+localUnread();
    if(countNode)countNode.textContent=formatCount(total);
    trigger?.classList.toggle('has-unread',total>0);
    trigger?.setAttribute('aria-label',total?'کارتابل اعلانات، '+formatCount(total)+' پیام خوانده‌نشده':'کارتابل اعلانات');
  }
  async function markRead(id,button){
    button.disabled=true;
    try{
      const response=await fetch('/api/invoice-messages/read',{method:'POST',headers:{'x-app-token':token,'Content-Type':'application/json'},body:JSON.stringify({id})}),result=await response.json();
      if(!response.ok)throw new Error(result.error||'ثبت وضعیت پیام انجام نشد.');
      await refreshInvoiceMessages();
    }catch(error){
      button.disabled=false;
      button.textContent='خوانده شد';
      button.title=error.message;
    }
  }
  async function refreshInvoiceMessages(){
    try{
      const response=await fetch('/api/invoice-messages?box=inbox',{headers:{'x-app-token':token}}),result=await response.json();
      if(!response.ok)return;
      invoiceUnread=Number(result.unreadCount)||0;
      box.querySelectorAll('[data-invoice-message]').forEach(node=>node.remove());
      (result.messages||[]).forEach(message=>{
        const item=document.createElement('article'),title=document.createElement('strong'),body=document.createElement('p'),time=document.createElement('time'),footer=document.createElement('div');
        const isRead=Boolean(message.readAt);
        item.className='notice-item invoice-notice '+(isRead?'is-read':'is-unread');item.dataset.invoiceMessage=message.id;
        title.textContent='اعلام فاکتور انضمام از '+(message.senderUsername||'m.aeini');body.textContent=message.message||'';
        time.textContent=message.createdAt?new Intl.DateTimeFormat('fa-IR',{dateStyle:'short',timeStyle:'short'}).format(new Date(message.createdAt)):'';
        footer.className='invoice-notice-footer';footer.append(time);
        if(isRead){const status=document.createElement('span');status.className='notice-read-status';status.textContent='خوانده‌شده';footer.append(status)}
        else{const button=document.createElement('button');button.type='button';button.className='notice-read-action';button.textContent='خوانده شد';button.setAttribute('aria-label','علامت‌گذاری پیام به‌عنوان خوانده‌شده');button.addEventListener('click',()=>markRead(message.id,button));footer.append(button)}
        item.append(title,body,footer);box.append(item);
      });
      syncIndicator();
    }catch{}
  }
  refreshInvoiceMessages();
  trigger?.addEventListener('click',()=>setTimeout(refreshInvoiceMessages,0));
  window.addEventListener('focus',refreshInvoiceMessages);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshInvoiceMessages()});
  window.addEventListener('storage',event=>{if(['rj_admin_announcements_v1','rj_staff_notice_read_v1'].includes(event.key))syncIndicator()});
  setInterval(refreshInvoiceMessages,30000);
}
