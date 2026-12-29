'use strict';
const KEY='budget.v1';
const $=(s,r=document)=>r.querySelector(s), $$=(s,r=document)=>[...r.querySelectorAll(s)];
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,7);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num=v=>{const n=parseFloat(String(v).replace(/,/g,''));return isFinite(n)?n:0};
const r2=n=>Math.round(n*100)/100;
const fmt=(n,c='SAR')=>(c==='INR'?'₹':(/^[A-Z]{3}$/.test(c)?c:'?')+' ')+r2(n).toLocaleString(c==='INR'?'en-IN':'en-US',{maximumFractionDigits:2});
const pad=n=>String(n).padStart(2,'0');
const iso=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
const today=()=>iso(new Date());
const addM=(m,k)=>{const [y,mm]=m.split('-').map(Number);return iso(new Date(y,mm-1+k,1)).slice(0,7)};
const mName=m=>new Date(m+'-02T12:00').toLocaleDateString('en-GB',{month:'long',year:'numeric'});

function fresh(){
  const c=(bucket,name,pct)=>({id:uid(),bucket,name,pct});
  return {v:1,settings:{inr:24,payday:24,low:70},accounts:[],cards:[],investments:[],tx:[],budgets:{},
    cats:[c('save','Investments',60),c('save','Emergency fund',40),c('sink','Travel',50),c('sink','Car repairs',50),
    c('spend','Rent',40),c('spend','Utilities',10),c('spend','Eating out',15),c('spend','Leisure',10),c('spend','Travel & holiday',10),c('spend','Other',15)]};
}
let S=fresh();
try{const raw=localStorage.getItem(KEY);if(raw)S=JSON.parse(raw)}catch(e){alert('Saved data could not be read. Do not add anything; restore a backup.')}
function save(){try{localStorage.setItem(KEY,JSON.stringify(S))}catch(e){alert('Could not save on this phone. Export a backup now.')}}

const byId=(list,id)=>list.find(x=>x.id===id);
const acc=id=>byId(S.accounts,id), card=id=>byId(S.cards,id), cat=id=>byId(S.cats,id);
const cats=b=>S.cats.filter(c=>c.bucket===b);
// units of each currency per 1 riyal; INR keeps the rate saved by the first version
const rates=()=>({AED:0.9793,...S.settings.rates,INR:S.settings.inr||24});
const curOptions=()=>['SAR',...Object.keys(rates())].filter(c=>/^[A-Z]{3}$/.test(c)).map(c=>`<option>${c}</option>`).join('');
const toSAR=(a,cur)=>cur==='SAR'?a:a/(rates()[cur]||1);
const srcCur=src=>{const [k,id]=src.split(':');const a=k==='a'?acc(id):acc(card(id)?.accountId);return a?a.cur:'SAR'};
const srcName=src=>{if(!src)return'';const [k,id]=src.split(':');if(k==='a')return acc(id)?.name||'Deleted account';const c=card(id);return c?(acc(c.accountId)?.name||'')+' '+c.name:'Deleted card'};
// account affected by a source: the account itself or a debit card's account
const drawsFrom=src=>{const [k,id]=(src||'').split(':');if(k==='a')return id;const c=card(id);return c&&c.type==='debit'?c.accountId:null};

function balance(id){let b=acc(id).opening;
  for(const t of S.tx){
    if((t.type==='expense'||t.type==='invest'||t.type==='cardpay'||t.type==='transfer')&&drawsFrom(t.src)===id)b-=t.amount;
    if((t.type==='income'||t.type==='transfer')&&t.to===id)b+=t.type==='transfer'?t.toAmount:t.amount;
    if(t.type==='expense'&&t.paidBack===id)b+=t.paidBackAmount;
  }return r2(b)}
function owed(id){let o=card(id).opening||0;for(const t of S.tx){if(t.type==='expense'&&t.src==='c:'+id)o+=t.amount;if(t.type==='cardpay'&&t.card===id)o-=t.amount}return r2(o)}

const month=m=>S.budgets[m];
function draft(m){ // saved budget, or a copy of the latest earlier one
  if(S.budgets[m])return structuredClone(S.budgets[m]);
  const prev=Object.keys(S.budgets).filter(k=>k<m).sort().pop();
  const base=prev?structuredClone(S.budgets[prev]):{income:0,save:40,sink:10,pcts:{}};
  if(!prev)S.cats.forEach(c=>base.pcts[c.id]=c.pct);
  const inc=S.tx.filter(t=>t.type==='income'&&t.month===m).reduce((s,t)=>s+toSAR(t.amount,acc(t.to)?.cur),0);
  if(inc)base.income=r2(inc);
  return base;
}
const spendable=b=>r2(b.income*(100-b.save-b.sink)/100);
const planned=(b,c)=>{const pool=c.bucket==='spend'?spendable(b):b.income*b[c.bucket]/100;return r2(pool*(b.pcts[c.id]||0)/100)};
const expenses=m=>S.tx.filter(t=>t.type==='expense'&&!t.reimb&&t.date.startsWith(m));
const spent=(m,id)=>r2(expenses(m).filter(t=>t.cat===id).reduce((s,t)=>s+t.sar,0));
const monthSpend=m=>r2(expenses(m).filter(t=>cat(t.cat)?.bucket!=='sink').reduce((s,t)=>s+t.sar,0));
function fundBal(c){let v=0;for(const b of Object.values(S.budgets))v+=planned(b,c);for(const t of S.tx)if(t.type==='expense'&&!t.reimb&&t.cat===c.id)v-=t.sar;return r2(v+(c.opening||0))}

let tab='home', cur=today().slice(0,7), kind='expense', bd=null, bdm=null;
const srcOptions=(credit=true)=>S.accounts.map(a=>`<option value="a:${a.id}">${esc(a.name)} (account)</option>`+
  S.cards.filter(c=>c.accountId===a.id&&(credit||c.type==='debit')).map(c=>`<option value="c:${c.id}">${esc(a.name)} ${esc(c.name)} (${c.type})</option>`).join('')).join('');
const accOptions=()=>S.accounts.map(a=>`<option value="${a.id}">${esc(a.name)} (${a.cur})</option>`).join('');
const monthBar=()=>`<div class="month"><button data-act="prev" aria-label="Previous month">‹</button><b>${mName(cur)}</b><button data-act="next" aria-label="Next month">›</button></div>`;

function summary(){
  const b=month(cur);if(!b)return `<div class="card dim">No budget saved for ${mName(cur)}. Set it in the Budget tab.</div>`;
  const left=r2(spendable(b)-monthSpend(cur));
  return `<div class="card"><div class="dim">${left<0?'Over budget by':'Left to spend'}</div><h1 class="${left<0?'bad':''}">${fmt(Math.abs(left))}</h1><div class="dim">${fmt(monthSpend(cur))} spent of ${fmt(spendable(b))}</div></div>`;
}
function txRow(t){
  let title,sub=t.date,val,cls='';
  if(t.type==='expense'){title=cat(t.cat)?.name||'Deleted category';sub+=' · '+srcName(t.src);val='−'+fmt(t.amount,t.cur);
    if(cat(t.cat)?.bucket==='sink')sub+=' · from sinking fund';if(t.reimb)sub+=t.paidBack?' · reimbursed':' · to be reimbursed'}
  else if(t.type==='income'){title='Income';sub+=' · '+(acc(t.to)?.name||'')+' · for '+mName(t.month);val='+'+fmt(t.amount,acc(t.to)?.cur);cls='good'}
  else if(t.type==='cardpay'){title='Card payment';sub+=' · '+srcName(t.src)+' → '+srcName('c:'+t.card);val=fmt(t.amount,t.cur)}
  else if(t.type==='transfer'){title='Transfer';sub+=' · '+srcName(t.src)+' → '+(acc(t.to)?.name||'');val=fmt(t.amount,t.cur)}
  else{title='Invested: '+(byId(S.investments,t.inv)?.name||'');sub+=' · '+srcName(t.src);val=fmt(t.amount,t.cur)}
  return `<div class="row" data-act="tx" data-id="${t.id}"><div>${esc(title)}<div class="dim">${esc(sub)}${t.note?' · '+esc(t.note):''}</div></div><b class="${cls}">${val}</b></div>`;
}
const views={
home(){
  let form;
  if(!S.accounts.length)form=`<div class="card"><h2>Start here</h2><div class="dim">Add your first bank account, then log expenses.</div><button class="primary" data-act="addAcc">+ Add account</button></div>`;
  else{
    const seg=[['expense','Expense'],['income','Income'],['cardpay','Pay card'],['transfer','Transfer']].map(([k,l])=>`<button type="button" class="${kind===k?'on':''}" data-act="kind" data-id="${k}">${l}</button>`).join('');
    const credit=S.cards.filter(c=>c.type==='credit');
    let f=`<label>Amount<input name="amount" inputmode="decimal" required></label>`;
    if(kind==='expense')f+=`<label>Category<select name="cat">${cats('spend').map(c=>`<option value="${c.id}">${esc(c.name)}</option>`).join('')}<optgroup label="Pay from sinking fund">${cats('sink').map(c=>`<option value="${c.id}">${esc(c.name)} fund (${fmt(fundBal(c))})</option>`).join('')}</optgroup></select></label><label>Paid with<select name="src">${srcOptions()}</select></label>`;
    if(kind==='income')f+=`<label>Into<select name="to">${accOptions()}</select></label>`;
    if(kind==='cardpay')f+=credit.length?`<label>Credit card<select name="card">${credit.map(c=>`<option value="${c.id}">${esc(srcName('c:'+c.id))} (owed ${fmt(owed(c.id),srcCur('c:'+c.id))})</option>`).join('')}</select></label><label>From<select name="src">${S.accounts.map(a=>`<option value="a:${a.id}">${esc(a.name)} (${a.cur})</option>`).join('')}</select></label>`:'<p class="dim">Add a credit card in Accounts first.</p>';
    if(kind==='transfer')f+=`<label>From<select name="src">${S.accounts.map(a=>`<option value="a:${a.id}">${esc(a.name)} (${a.cur})</option>`).join('')}</select></label><label>To<select name="to">${accOptions()}</select></label><label>Amount received (only if currency differs)<input name="toAmount" inputmode="decimal"></label>`;
    f+=`<div class="two"><label>Date<input type="date" name="date" value="${today()}" required></label><label>Note<input name="note"></label></div>`;
    if(kind==='expense')f+=`<label><input type="checkbox" name="reimb">Work expense, to be reimbursed</label>`;
    if(kind==='income')f+=`<label>Counts toward budget month<input type="month" name="month" value="${new Date().getDate()>=S.settings.payday?addM(today().slice(0,7),1):today().slice(0,7)}" required></label>`;
    form=`<form class="card" id="txForm"><div class="seg">${seg}</div>${f}<button class="primary">Save</button></form>`;
  }
  const list=S.tx.filter(t=>t.date.startsWith(cur)).sort((a,b)=>b.date.localeCompare(a.date)||b.at-a.at);
  return `<header><h1>Budget</h1><button data-act="settings">Settings</button></header>${form}${monthBar()}${summary()}<div class="card"><h2>History</h2>${list.map(txRow).join('')||'<div class="dim">Nothing this month.</div>'}</div>`;
},
accounts(){
  return `<header><h1>Accounts</h1><button data-act="addAcc">+ Account</button></header>`+(S.accounts.map(a=>`<div class="card"><div class="row" data-act="editAcc" data-id="${a.id}"><div><b>${esc(a.name)}</b><div class="dim">Balance · tap to edit</div></div><b>${fmt(balance(a.id),a.cur)}</b></div>${
    S.cards.filter(c=>c.accountId===a.id).map(c=>`<div class="row" data-act="card" data-id="${c.id}"><div>${esc(c.name)}<div class="dim">${c.type==='credit'?'Credit · statement day '+c.stmtDay:'Debit'}</div></div><b>${c.type==='credit'?'Owed '+fmt(owed(c.id),a.cur):'›'}</b></div>`).join('')}<button data-act="addCard" data-id="${a.id}">+ Card</button></div>`).join('')||'<div class="card dim">No accounts yet.</div>');
},
budget(){
  if(bdm!==cur){bd=draft(cur);bdm=cur}
  const group=(bk,title,extra)=>`<div class="card"><h2>${title}</h2>${extra}${cats(bk).map(c=>`<div class="pct"><span class="n" data-act="editCat" data-id="${c.id}">${esc(c.name)} ✎</span><input inputmode="decimal" data-pct="${c.id}" value="${bd.pcts[c.id]||0}" aria-label="${esc(c.name)} percent"><span class="a" id="a_${c.id}"></span></div>`).join('')}<div class="dim" id="tot_${bk}"></div><button data-act="addCat" data-id="${bk}">+ Category</button></div>`;
  return `<header><h1>Budget</h1></header>${monthBar()}<form class="card" id="budForm"><label>Income this month (SAR)<input id="inc" inputmode="decimal" value="${bd.income||''}"></label><div class="two"><label>Savings %<input id="sv" inputmode="decimal" value="${bd.save}"></label><label>Sinking funds %<input id="sk" inputmode="decimal" value="${bd.sink}"></label></div><div id="split"></div><button class="primary">Save ${mName(cur)} budget</button><div class="dim">${month(cur)?'Saved. Save again after changes.':'Not saved yet.'}</div></form>${
   group('spend','Spending: % of spendable','')}${group('save','Savings: % of savings','')}${group('sink','Sinking funds: % of the fund share',cats('sink').map(c=>`<div class="row"><span class="dim">${esc(c.name)} fund balance</span><b class="${fundBal(c)<0?'bad':''}">${fmt(fundBal(c))}</b></div>`).join(''))}`;
},
charts(){
  const b=month(cur), ex=expenses(cur).filter(t=>cat(t.cat)?.bucket==='spend');
  const sc=cats('spend');
  let slices=sc.map((c,i)=>({n:c.name,v:spent(cur,c.id),col:i<7?`var(--c${i+1})`:null}));
  const other=slices.filter(s=>!s.col).reduce((s,x)=>s+x.v,0);slices=slices.filter(s=>s.col&&s.v>0);if(other>0)slices.push({n:'More categories',v:other,col:'var(--other)'});
  const total=ex.reduce((s,t)=>s+t.sar,0);
  let a=-Math.PI/2, pie='';
  for(const s of slices){const f=s.v/total,z=a+f*2*Math.PI;const p=x=>(100+90*Math.cos(x)).toFixed(2)+' '+(100+90*Math.sin(x)).toFixed(2);
    pie+=f>.9999?`<circle cx="100" cy="100" r="90" style="fill:${s.col}"/>`:`<path d="M100 100L${p(a)}A90 90 0 ${f>.5?1:0} 1 ${p(z)}Z" style="fill:${s.col};stroke:var(--card);stroke-width:2"><title>${esc(s.n)}: ${fmt(s.v)}</title></path>`;a=z}
  let h=`<header><h1>Charts</h1></header>${monthBar()}<div class="card"><h2>Where it went</h2>${total?`<svg viewBox="0 0 200 200" style="max-width:220px;margin:auto" role="img" aria-label="Spending pie chart">${pie}</svg>${slices.map(s=>`<div class="row"><span><span class="dot" style="background:${s.col}"></span>${esc(s.n)}</span><b>${Math.round(s.v/total*100)}% · ${fmt(s.v)}</b></div>`).join('')}`:'<div class="dim">No spending this month.</div>'}</div>`;
  if(!b||spendable(b)<=0)return h+'<div class="card dim">Save a budget for this month to see the range charts.</div>';
  const hi=spendable(b), lo=hi*S.settings.low/100, ms=monthSpend(cur);
  const [y,m]=cur.split('-').map(Number), days=new Date(y,m,0).getDate();
  const now=today().slice(0,7), upto=cur<now?days:cur>now?0:new Date().getDate();
  const top=Math.max(hi*1.15,ms*1.1), X=d=>50+(d-1)/(days-1)*262, Y=v=>150-v/top*140;
  let pts=[];for(let d=1;d<=upto;d++){const k=cur+'-'+pad(d);pts.push([X(d),Y(ex.filter(t=>t.date<=k).reduce((s,t)=>s+t.sar,0))])}
  const last=pts[pts.length-1];
  h+=`<div class="card"><h2>Month against your range</h2><svg viewBox="0 0 320 170" role="img" aria-label="Spending so far against the budget range"><rect x="50" y="${Y(hi)}" width="262" height="${Y(lo)-Y(hi)}" style="fill:var(--band)"/>${[[hi,'Upper'],[lo,'Lower']].map(([v,l])=>`<line x1="50" x2="312" y1="${Y(v)}" y2="${Y(v)}" style="stroke:var(--good);stroke-dasharray:4 3"/><text x="0" y="${Y(v)+1}">${l}</text><text x="0" y="${Y(v)+12}">${Math.round(v).toLocaleString('en-US')}</text>`).join('')}<line x1="50" x2="312" y1="150" y2="150" style="stroke:var(--line)"/><polyline points="${pts.join(' ')}" style="fill:none;stroke:var(--accent);stroke-width:2"/>${last?`<circle cx="${last[0]}" cy="${last[1]}" r="4" style="fill:var(--accent)"/>`:''}<text x="50" y="165">Day 1</text><text x="312" y="165" text-anchor="end">Day ${days}</text></svg><div>${status(ms,lo,hi)}</div></div>`;
  h+=`<div class="card"><h2>By category</h2>${sc.map(c=>{const p=planned(b,c),v=spent(cur,c.id);if(!p&&!v)return'';const max=Math.max(p*1.25,v,1),l=p*S.settings.low/100;
    return `<div style="margin-bottom:12px"><div style="display:flex;justify-content:space-between;gap:8px"><span>${esc(c.name)}</span><span class="dim">${fmt(v)} of ${fmt(p)}</span></div><div class="track"><i style="left:${l/max*100}%;width:${(p-l)/max*100}%"></i><em style="left:${v/max*100}%"></em></div>${status(v,l,p)}</div>`}).join('')}</div>`;
  return h;
},
invest(){
  const tot=S.investments.reduce((s,i)=>({in:s.in+toSAR(i.invested,i.cur),v:s.v+toSAR(i.value,i.cur)}),{in:0,v:0});
  const gain=(g,c)=>`<span class="${g<0?'bad':'good'}">${g<0?'▼ Loss ':'▲ Gain '}${fmt(Math.abs(g),c)}</span>`;
  return `<header><h1>Investments</h1><button data-act="addInv">+ Investment</button></header>${S.investments.length?`<div class="card"><div class="dim">Total value</div><h1>${fmt(tot.v)}</h1>${gain(tot.v-tot.in)}</div>`:'<div class="card dim">No investments yet.</div>'}${S.investments.map(i=>{const done=S.tx.some(t=>t.type==='invest'&&t.inv===i.id&&t.date.startsWith(today().slice(0,7)));
   return `<div class="card"><div class="row"><div><b>${esc(i.name)}</b><div class="dim">Put in ${fmt(i.invested,i.cur)}</div></div><b>${fmt(i.value,i.cur)}</b></div>${gain(i.value-i.invested,i.cur)}<div class="dim">Monthly ${fmt(i.monthly,i.cur)}${done?' · paid this month':''}</div><div class="two" style="margin-top:8px"><button data-act="pay" data-id="${i.id}">Add money</button><button data-act="editInv" data-id="${i.id}">Update value</button></div></div>`}).join('')}`;
}};
function status(v,lo,hi){return v>hi?`<span class="bad">⚠ Over by ${fmt(v-hi)}</span>`:v>=lo?`<span class="good">✓ In range, ${fmt(hi-v)} below the upper bound</span>`:`<span class="dim">Below range, ${fmt(hi-v)} still available</span>`}

function recalc(){
  if(!$('#budForm'))return;
  bd.income=num($('#inc').value);bd.save=num($('#sv').value);bd.sink=num($('#sk').value);
  $$('[data-pct]').forEach(i=>bd.pcts[i.dataset.pct]=num(i.value));
  const over=r2(bd.save+bd.sink-100);
  $('#split').innerHTML=`<div class="row"><span>Savings</span><b>${fmt(bd.income*bd.save/100)}</b></div><div class="row"><span>Sinking funds</span><b>${fmt(bd.income*bd.sink/100)}</b></div><div class="row"><span><b>Spendable</b></span><b>${fmt(spendable(bd))}</b></div>${over>0?`<div class="warn">⚠ Savings and sinking funds are over your income by ${over}%.</div>`:''}`;
  for(const bk of ['spend','save','sink']){
    let t=0;for(const c of cats(bk)){t+=bd.pcts[c.id]||0;$('#a_'+c.id).textContent=fmt(planned(bd,c))}
    t=r2(t);const el=$('#tot_'+bk);
    if(t>100){const pool=bk==='spend'?spendable(bd):bd.income*bd[bk]/100;el.className='warn';el.textContent=`⚠ ${r2(t-100)}% over budget (${fmt(pool*(t-100)/100)}). Reduce this or another item.`}
    else{el.className='dim';el.textContent=`${t}% allocated, ${r2(100-t)}% unassigned`}
  }
}
function render(){
  $('#app').innerHTML=views[tab]();
  $('#nav').innerHTML=[['home','Home'],['accounts','Accounts'],['budget','Budget'],['charts','Charts'],['invest','Invest']].map(([k,l])=>`<button class="${tab===k?'on':''}" data-act="tab" data-id="${k}">${l}</button>`).join('');
  if(tab==='budget')recalc();
}
const done=()=>{save();$('#dlg').close();render()};

// generic pop-up form: fields are [name,label,type,value,options]
function ask(title,fields,onSave,onDelete){
  const d=$('#dlg');
  d.innerHTML=`<form><h2>${esc(title)}</h2>${fields.map(([n,l,t,v,o])=>`<label>${l}${t==='select'?`<select name="${n}">${o}</select>`:`<input name="${n}" type="${t==='num'?'text':t}" ${t==='num'?'inputmode="decimal"':''} value="${esc(v)}" ${n==='name'?'required':''}>`}</label>`).join('')}<button class="primary">Save</button><div class="two" style="margin-top:8px"><button type="button" data-x>Cancel</button>${onDelete?'<button type="button" class="bad" data-del>Delete</button>':''}</div></form>`;
  for(const [n,,t,v] of fields)if(t==='select'&&v)d.querySelector(`[name="${n}"]`).value=v;
  $('form',d).onsubmit=e=>{e.preventDefault();e.stopPropagation();onSave(Object.fromEntries(new FormData(e.target)));done()};
  $('[data-x]',d).onclick=()=>d.close();
  if(onDelete)$('[data-del]',d).onclick=()=>{if(onDelete()!==false)done()};
  d.showModal();
}
const inUse=f=>{if(S.tx.some(f)){alert('This has transactions in history, so it cannot be deleted.');return true}return false};
const forms={
  acc(a){ask(a?'Edit account':'Add account',[['name','Bank name','text',a?.name||''],['cur','Currency','select',a?.cur,curOptions()],['bal','Current balance','num',a?balance(a.id):'']],
    v=>{if(!a){S.accounts.push({id:uid(),name:v.name,cur:v.cur,opening:num(v.bal)})}else{a.opening=r2(a.opening+num(v.bal)-balance(a.id));a.name=v.name;if(!S.tx.some(t=>srcCur(t.src||'a:'+t.to)===a.cur))a.cur=v.cur}},
    a&&(()=>{if(inUse(t=>t.to===a.id||t.paidBack===a.id||(t.src||'')==='a:'+a.id||card((t.src||'').slice(2))?.accountId===a.id||card(t.card)?.accountId===a.id)||!confirm('Delete this account and its cards?'))return false;S.accounts=S.accounts.filter(x=>x!==a);S.cards=S.cards.filter(c=>c.accountId!==a.id)}))},
  card(accountId,c){const owe=c?owed(c.id):0;ask(c?'Edit card':'Add card',[['name','Card name','text',c?.name||''],['type','Type','select',c?.type,'<option value="debit">Debit</option><option value="credit">Credit</option>'],['day','Statement day (credit only, 1–28)','num',c?.stmtDay||6],['owed','Amount currently owed (credit only)','num',owe||'']],
    v=>{const day=Math.min(28,Math.max(1,Math.round(num(v.day))||1));if(!c)S.cards.push({id:uid(),accountId,name:v.name,type:v.type,stmtDay:day,opening:v.type==='credit'?num(v.owed):0});
      else{c.name=v.name;c.stmtDay=day;if(!S.tx.some(t=>t.src==='c:'+c.id||t.card===c.id))c.type=v.type;c.opening=c.type==='credit'?r2((c.opening||0)+num(v.owed)-owe):0}},
    c&&(()=>{if(inUse(t=>t.src==='c:'+c.id||t.card===c.id)||!confirm('Delete this card?'))return false;S.cards=S.cards.filter(x=>x!==c)}))},
  cat(bucket,c){ask(c?'Edit category':'Add category',[['name','Name','text',c?.name||''],...(bucket==='sink'?[['opening','Already saved in this fund (SAR)','num',c?.opening||'']]:[])],
    v=>{if(c){c.name=v.name;if(bucket==='sink')c.opening=num(v.opening)}else S.cats.push({id:uid(),bucket,name:v.name,pct:0,opening:num(v.opening)})},
    c&&(()=>{if(inUse(t=>t.cat===c.id)||!confirm('Delete this category?'))return false;S.cats=S.cats.filter(x=>x!==c);bdm=null}))},
  inv(i){ask(i?'Update investment':'Add investment',[['name','Name','text',i?.name||''],['cur','Currency','select',i?.cur,curOptions()],['invested','Total amount you put in','num',i?.invested??''],['value','Current value','num',i?.value??''],['monthly','Monthly contribution','num',i?.monthly??'']],
    v=>{const o={name:v.name,cur:i&&S.tx.some(t=>t.inv===i.id)?i.cur:v.cur,invested:num(v.invested),value:num(v.value),monthly:num(v.monthly)};if(i)Object.assign(i,o);else S.investments.push({id:uid(),...o})},
    i&&(()=>{if(inUse(t=>t.inv===i.id)||!confirm('Delete this investment?'))return false;S.investments=S.investments.filter(x=>x!==i)}))},
  pay(i){const list=S.accounts.filter(a=>a.cur===i.cur);if(!list.length)return alert('Add a '+i.cur+' account first. For money sent abroad, record a transfer to it.');
    ask('Add money to '+i.name,[['amount','Amount ('+i.cur+')','num',i.monthly||''],['src','From account','select','',list.map(a=>`<option value="a:${a.id}">${esc(a.name)}</option>`).join('')],['date','Date','date',today()]],
    v=>{const n=num(v.amount);if(n<=0)return;S.tx.push({id:uid(),at:Date.now(),type:'invest',inv:i.id,amount:n,cur:i.cur,src:v.src,date:v.date||today()});i.invested=r2(i.invested+n);i.value=r2(i.value+n)})}
};

function cardSheet(c){
  const d=$('#dlg'), a=acc(c.accountId);
  if(c.type!=='credit')return forms.card(c.accountId,c);
  const now=new Date(); // cycle runs from statement day to the day before the next one
  let off=0;
  const range=()=>{const k=now.getDate()>=c.stmtDay?0:-1;const s=new Date(now.getFullYear(),now.getMonth()+k+off,c.stmtDay);return[iso(s),iso(new Date(s.getFullYear(),s.getMonth()+1,c.stmtDay-1))]};
  const draw=(from,to)=>{const list=S.tx.filter(t=>t.type==='expense'&&t.src==='c:'+c.id&&t.date>=from&&t.date<=to).sort((x,y)=>y.date.localeCompare(x.date));
    d.innerHTML=`<h2>${esc(a.name)} ${esc(c.name)}</h2><div class="two"><button data-p>‹ Earlier cycle</button><button data-n>Later cycle ›</button></div><div class="two"><label>From<input type="date" id="f" value="${from}"></label><label>To<input type="date" id="t" value="${to}"></label></div><div class="card"><div class="dim">Spent in this range</div><h1>${fmt(list.reduce((s,t)=>s+t.amount,0),a.cur)}</h1><div class="dim">Total owed now ${fmt(owed(c.id),a.cur)}</div></div>${list.map(t=>`<div class="row"><div>${esc(cat(t.cat)?.name)}<div class="dim">${t.date} ${esc(t.note)}</div></div><b>${fmt(t.amount,a.cur)}</b></div>`).join('')||'<div class="dim">No spending in this range.</div>'}<div class="two" style="margin-top:12px"><button data-e>Edit card</button><button data-x>Close</button></div>`;
    $('[data-p]',d).onclick=()=>{off--;draw(...range())};$('[data-n]',d).onclick=()=>{off++;draw(...range())};
    $('#f',d).onchange=$('#t',d).onchange=()=>draw($('#f',d).value,$('#t',d).value);
    $('[data-x]',d).onclick=()=>d.close();$('[data-e]',d).onclick=()=>{d.close();forms.card(c.accountId,c)}};
  draw(...range());d.showModal();
}
function txSheet(t){
  const d=$('#dlg'), pending=t.type==='expense'&&t.reimb&&!t.paidBack&&S.accounts.length;
  const list=S.accounts.filter(a=>a.cur===t.cur);
  d.innerHTML=`${txRow(t).replace('data-act="tx"','')}${pending&&list.length?`<label>Reimbursement received into<select id="pb">${list.map(a=>`<option value="${a.id}">${esc(a.name)}</option>`).join('')}</select></label><button class="primary" data-r>Mark as reimbursed</button>`:''}<div class="two" style="margin-top:12px"><button data-x>Close</button><button class="bad" data-del>Delete entry</button></div>`;
  $('[data-x]',d).onclick=()=>d.close();
  const r=$('[data-r]',d);if(r)r.onclick=()=>{t.paidBack=$('#pb').value;t.paidBackAmount=t.amount;done()};
  $('[data-del]',d).onclick=()=>{if(!confirm('Delete this entry? Balances will be adjusted.'))return;
    if(t.type==='invest'){const i=byId(S.investments,t.inv);if(i){i.invested=r2(i.invested-t.amount);i.value=r2(i.value-t.amount)}}
    S.tx=S.tx.filter(x=>x!==t);done()};
  d.showModal();
}
function valid(o){return o&&o.v===1&&o.settings&&o.budgets&&['accounts','cards','investments','tx','cats'].every(k=>Array.isArray(o[k])&&o[k].every(x=>/^[a-z0-9]+$/i.test(x.id)))}
function settings(){
  const others=Object.keys(rates()).filter(c=>c!=='INR');
  ask('Settings',[['inr','INR per 1 riyal (check today’s rate)','num',S.settings.inr],
    ...others.map(c=>['r_'+c,c+' per 1 riyal','num',rates()[c]]),
    ['code','Add another currency (3-letter code, e.g. USD)','text',''],['codeRate','Its amount per 1 riyal','num',''],
    ['payday','Salary day (from this day, income counts to next month)','num',S.settings.payday],['low','Lower bound, % of budget','num',S.settings.low]],
    v=>{const r={};for(const c of others)r[c]=num(v['r_'+c])||rates()[c];
      const code=v.code.trim().toUpperCase();
      if(code){if(/^[A-Z]{3}$/.test(code)&&code!=='SAR'&&code!=='INR'&&num(v.codeRate)>0)r[code]=num(v.codeRate);else alert('Currency not added. Enter a 3-letter code and its rate.')}
      S.settings={inr:num(v.inr)||S.settings.inr,rates:r,payday:num(v.payday)||24,low:Math.min(100,Math.max(0,num(v.low)))}});
  const d=$('#dlg');d.insertAdjacentHTML('beforeend',`<div class="card"><h2>Backup</h2><div class="dim">Your data lives only on this phone. Export often.</div><button data-exp>Export backup</button><label>Restore from backup<input type="file" id="imp" accept=".json,application/json"></label></div>`);
  $('[data-exp]',d).onclick=async()=>{const file=new File([JSON.stringify(S)],'budget-backup-'+today()+'.json',{type:'application/json'});
    if(navigator.canShare?.({files:[file]})){try{await navigator.share({files:[file]})}catch(e){}return}
    const a=document.createElement('a');a.href=URL.createObjectURL(file);a.download=file.name;a.click()};
  $('#imp',d).onchange=async e=>{try{const o=JSON.parse(await e.target.files[0].text());if(!valid(o))throw 0;if(!confirm('Replace everything on this phone with this backup?'))return;S=o;bdm=null;done()}catch(x){alert('That file is not a valid backup.')}};
}

document.addEventListener('click',e=>{
  const el=e.target.closest('[data-act]');if(!el)return;const id=el.dataset.id;
  const acts={tab:()=>{tab=id;bdm=null;render();scrollTo(0,0)},kind:()=>{kind=id;render()},prev:()=>{cur=addM(cur,-1);render()},next:()=>{cur=addM(cur,1);render()},
    addAcc:()=>forms.acc(),editAcc:()=>forms.acc(acc(id)),addCard:()=>forms.card(id),card:()=>cardSheet(card(id)),addCat:()=>forms.cat(id),editCat:()=>forms.cat(cat(id).bucket,cat(id)),
    addInv:()=>forms.inv(),editInv:()=>forms.inv(byId(S.investments,id)),pay:()=>forms.pay(byId(S.investments,id)),tx:()=>txSheet(byId(S.tx,id)),settings};
  acts[el.dataset.act]?.();
});
document.addEventListener('input',e=>{if(e.target.closest('#budForm')||e.target.dataset.pct)recalc()});
document.addEventListener('submit',e=>{
  e.preventDefault();
  if(e.target.id==='budForm'){recalc();S.budgets[cur]=structuredClone(bd);save();render();return}
  if(e.target.id!=='txForm')return;
  const v=Object.fromEntries(new FormData(e.target)), n=num(v.amount);
  if(n<=0)return alert('Enter an amount above zero.');
  const t={id:uid(),at:Date.now(),type:kind,amount:n,date:v.date,note:v.note};
  if(kind==='expense'){if(!v.cat)return alert('Add a category first.');Object.assign(t,{cat:v.cat,src:v.src,cur:srcCur(v.src),reimb:!!v.reimb});t.sar=r2(toSAR(n,t.cur));
    if(!t.reimb&&cat(t.cat).bucket==='sink'&&t.sar>fundBal(cat(t.cat))&&!confirm('This is more than the fund holds. Save anyway?'))return}
  if(kind==='income')Object.assign(t,{to:v.to,month:v.month});
  if(kind==='cardpay'){if(!v.card)return;if(srcCur(v.src)!==srcCur('c:'+v.card))return alert('Pay from an account in the same currency as the card.');Object.assign(t,{card:v.card,src:v.src,cur:srcCur(v.src)})}
  if(kind==='transfer'){if(v.src==='a:'+v.to)return alert('Choose two different accounts.');const same=srcCur(v.src)===acc(v.to).cur;if(!same&&num(v.toAmount)<=0)return alert('Enter the amount received in '+acc(v.to).cur+'.');Object.assign(t,{src:v.src,to:v.to,cur:srcCur(v.src),toAmount:same?n:num(v.toAmount)})}
  S.tx.push(t);cur=t.date.slice(0,7);save();render();
});
render();
