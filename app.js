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
    c('spend','Rent',40),c('spend','Utilities',10),c('spend','Eating out',15),c('spend','Leisure',10),c('spend','Travel & holiday',10),c('spend','Subscriptions',5),c('spend','Other',10)]};
}
let S=fresh();
try{const raw=localStorage.getItem(KEY);if(raw)S=JSON.parse(raw)}catch(e){alert('Saved data could not be read. Do not add anything; restore a backup.')}
// upgrade data saved by the first version without losing anything
function upgrade(){
  S.plans=S.plans||[];
  if(S.m!==2){
    S.cats.forEach(c=>{if(c.bucket==='spend'&&c.name==='Rent')c.fixed=true});
    if(!S.cats.some(c=>c.bucket==='spend'&&/^subscriptions?$/i.test(c.name)))S.cats.push({id:uid(),bucket:'spend',name:'Subscriptions',pct:0});
    for(const t of S.tx)if(!t.time&&t.at>1e12){const d=new Date(t.at);t.time=pad(d.getHours())+':'+pad(d.getMinutes())}
    S.m=2;
  }
}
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
const share=(t,m)=>{const {n,start}=t.spread;for(let k=0;k<n;k++)if(addM(start,k)===m){const each=r2(t.sar/n);return k===n-1?r2(t.sar-each*(n-1)):each}return 0};
const expenses=m=>S.tx.flatMap(t=>{if(t.type!=='expense'||t.reimb)return[];
  if(!t.spread)return t.date.startsWith(m)?[t]:[];
  const v=share(t,m);return v?[{...t,sar:v,date:t.date.startsWith(m)?t.date:m+'-01'}]:[]});
const spent=(m,id)=>r2(expenses(m).filter(t=>t.cat===id).reduce((s,t)=>s+t.sar,0));
const monthSpend=m=>r2(expenses(m).filter(t=>cat(t.cat)?.bucket!=='sink').reduce((s,t)=>s+t.sar,0));
function fundBal(c){let v=0;for(const b of Object.values(S.budgets))v+=planned(b,c);for(const t of S.tx)if(t.type==='expense'&&!t.reimb&&t.cat===c.id)v-=t.sar;return r2(v+(c.opening||0))}

const ICONS=[[/rent|home|house/i,'🏠'],[/utilit|electric|water/i,'💡'],[/eat|food|dining|restaurant/i,'🍽️'],[/grocer/i,'🛒'],[/leisure|fun|entertain/i,'🎬'],[/travel|holiday/i,'✈️'],[/subscri/i,'🔁'],[/car|transport|fuel|petrol/i,'🚗'],[/health|gym|fitness/i,'💪'],[/shop|personal|cloth/i,'🛍️'],[/invest/i,'📈'],[/emergency/i,'🛟']];
const icon=c=>c?.icon||(ICONS.find(([re])=>re.test(c?.name||''))||[0,'🏷️'])[1];
const colour=c=>`var(--c${Math.max(0,cats(c?.bucket||'spend').indexOf(c))%8+1})`;
const badge=(ic,col)=>`<span class="ico" style="background:color-mix(in srgb,${col} 20%,transparent)">${esc(ic)}</span>`;
const daysIn=m=>{const [y,mm]=m.split('-').map(Number);return new Date(y,mm,0).getDate()};
const nowTime=()=>{const d=new Date();return pad(d.getHours())+':'+pad(d.getMinutes())};
const time12=t=>{if(!/^\d\d:\d\d$/.test(t||''))return'';const [h,m]=t.split(':').map(Number);return(h%12||12)+':'+pad(m)+(h<12?' am':' pm')};
const shortDate=d=>new Date(d+'T12:00').toLocaleDateString('en-GB',{day:'numeric',month:'short'});
// k-th charge of a repeat or installment plan (k=0 is the purchase itself)
const occDate=(p,k)=>{if(!k)return p.start;const m=addM(p.start.slice(0,7),k);return m+'-'+pad(Math.min(p.day,daysIn(m)))};
const occAmount=(p,k)=>{if(p.type!=='inst')return p.amount;const each=r2(p.amount/p.n);return k===p.n-1?r2(p.amount-each*(p.n-1)):each};
const finished=p=>p.type==='inst'&&p.done>=p.n;
function post(){let added=0;for(const p of S.plans){
    while(!finished(p)&&occDate(p,p.done)<=today()&&added<500){
      const a=occAmount(p,p.done);
      S.tx.push({id:uid(),at:Date.now()+added,type:'expense',amount:a,cur:p.cur,sar:r2(toSAR(a,p.cur)),cat:p.cat,src:p.src,date:occDate(p,p.done),time:p.time,note:p.note,reimb:!!p.reimb,plan:p.id,k:p.done});
      p.done++;added++}}
  return added}
// charges of plans still to come in month m
const due=m=>S.plans.flatMap(p=>{const out=[];for(let k=p.done;k<p.done+240&&!(p.type==='inst'&&k>=p.n);k++){const mm=occDate(p,k).slice(0,7);if(mm>m)break;if(mm===m&&!p.reimb)out.push({cat:p.cat,sar:toSAR(occAmount(p,k),p.cur),src:p.src})}return out});

// green: at or under the daily average needed; yellow: up to 10% above; red: more, or over budget
function pace(b,c,m){
  const budget=planned(b,c), mine=expenses(m).filter(t=>t.cat===c.id), total=r2(mine.reduce((s,t)=>s+t.sar,0));
  const planPosted=c.fixed?total:r2(mine.filter(t=>t.plan||t.spread).reduce((s,t)=>s+t.sar,0));
  const committed=r2(planPosted+due(m).filter(d=>d.cat===c.id).reduce((s,d)=>s+d.sar,0));
  const days=daysIn(m), now=today().slice(0,7), day=m<now?days:m>now?0:new Date().getDate();
  const free=Math.max(0,budget-committed), allow=c.fixed?0:free*day/days, flex=r2(total-planPosted);
  let level='green', text=c.fixed?'Fixed cost':'On track';
  if(total>budget+0.005){level='red';text='Over budget by '+fmt(total-budget)}
  else if(!c.fixed&&flex>allow+0.005){level=flex>allow*1.1+0.005?'red':'amber';text='Ahead of pace by '+fmt(flex-allow)}
  const max=Math.max(budget,total,1);
  return {budget,total,level,text,width:total/max*100,mark:c.fixed||!day?null:Math.min(100,(planPosted+allow)/max*100),
    perDay:!c.fixed&&day&&m===now?Math.max(0,budget-committed-flex)/(days-day+1):null};
}
function paceCard(b){
  const rows=cats('spend').map(c=>({c,p:pace(b,c,cur)})).filter(x=>x.p.budget>0||x.p.total>0);
  if(!rows.length)return'';
  return `<div class="card"><h2>Pace this month</h2>${rows.map(({c,p})=>`<div class="pace"><div class="line"><span>${badge(icon(c),colour(c))}${esc(c.name)}</span><span class="dim">${fmt(p.total)} of ${fmt(p.budget)}</span></div><div class="track"><i class="${p.level}" style="width:${p.width}%"></i>${p.mark===null?'':`<em style="left:${p.mark}%"></em>`}</div><div class="${p.level}t small">${p.level==='green'?'✓':'⚠'} ${p.text}${p.perDay===null?'':' · '+fmt(Math.floor(p.perDay))+' a day left'}</div></div>`).join('')}<div class="dim">The line shows where you should be today.</div></div>`;
}
function plansCard(){
  const list=S.plans.filter(p=>!finished(p));if(!list.length)return'';
  return `<div class="card"><h2>Repeats and installments</h2>${list.map(p=>{const c=cat(p.cat), next=shortDate(occDate(p,p.done));
    const left=p.type==='inst'?r2(p.amount-Array.from({length:p.done},(_,k)=>occAmount(p,k)).reduce((a,b)=>a+b,0)):0;
    return `<div class="row" data-act="plan" data-id="${p.id}"><div>${p.type==='inst'?'🗓️':'🔁'} ${esc(p.note||c?.name)}<div class="dim">${p.type==='inst'?`${p.done} of ${p.n} charged · ${fmt(left,p.cur)} to go`:`Monthly on day ${p.day}`} · next ${next}</div></div><b>${fmt(occAmount(p,p.done),p.cur)}</b></div>`}).join('')}</div>`;
}
function paceSummary(b){
  const rows=cats('spend').map(c=>({c,p:pace(b,c,cur)})).filter(x=>x.p.level!=='green'&&(x.p.budget>0||x.p.total>0));
  return `<div class="card" data-act="tab" data-id="charts"><div class="line"><h2>${rows.length?`${rows.length} ${rows.length>1?'categories need':'category needs'} attention`:'All categories on track'}</h2><span class="dim">Details ›</span></div>${rows.map(({c,p})=>`<div class="line small" style="margin-top:6px"><span>${esc(icon(c))} ${esc(c.name)}</span><span class="${p.level}t">${p.text}</span></div>`).join('')}</div>`;
}
const dayAdd=(d,k)=>{const x=new Date(d+'T12:00');x.setDate(x.getDate()+k);return iso(x)};
const dateIn=(m,day)=>m+'-'+pad(Math.min(day,daysIn(m)));
// what each card owed on its last statement date, less payments since
function statement(c){
  const now=today(), m=now.slice(0,7);
  const date=dateIn(m,c.stmtDay)<=now?dateIn(m,c.stmtDay):dateIn(addM(m,-1),c.stmtDay);
  let calc=c.opening||0, paid=0;
  for(const t of S.tx){if(t.type==='expense'&&t.src==='c:'+c.id&&t.date<date)calc+=t.amount;
    if(t.type==='cardpay'&&t.card===c.id){if(t.date<date)calc-=t.amount;else paid+=t.amount}}
  calc=r2(calc);const actual=c.statements?.[date], owing=r2((actual??calc)-paid);
  let due=null;if(c.dueDay){due=dateIn(date.slice(0,7),c.dueDay);if(due<=date)due=dateIn(addM(date.slice(0,7),1),c.dueDay)}
  return {date,calc,actual,paid:r2(paid),owing,due};
}
const nextPayment=t=>dateIn(addM(t.date.slice(0,7),t.spread.n),Number(t.date.slice(8)));
// latest spread payment per category, with the money to hold back for the next one
function upcomingSpread(){
  const last={};for(const t of S.tx)if(t.spread&&(!last[t.cat]||t.date>last[t.cat].date))last[t.cat]=t;
  return Object.values(last).map(t=>{const m=today().slice(0,7);let k=0;for(let i=0;i<t.spread.n;i++)if(addM(t.spread.start,i)<=m)k++;
    return {t,date:nextPayment(t),reserved:r2(t.amount*k/t.spread.n)}});
}
function alerts(){
  const out=[];
  for(const c of S.cards.filter(c=>c.type==='credit')){const st=statement(c);if(st.owing>0.005)out.push({type:'card',c,st,date:st.due})}
  const soon=dayAdd(today(),45);
  for(const u of upcomingSpread())if(u.date<=soon)out.push({type:'spread',...u});
  return out.sort((a,b)=>(a.date||'9999').localeCompare(b.date||'9999'));
}
const whenDue=d=>!d?'Set a due day on the card':(d<today()?'Overdue since ':'Due ')+shortDate(d);
function addToCalendar(title,date){
  const d=date.replace(/-/g,'');
  const ics=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Budget//EN','BEGIN:VEVENT','UID:'+uid()+'@budget','DTSTAMP:'+d+'T000000Z','DTSTART;VALUE=DATE:'+d,'SUMMARY:'+title.replace(/[\\;,\n]/g,' '),'BEGIN:VALARM','TRIGGER:-P1D','ACTION:DISPLAY','DESCRIPTION:Payment due','END:VALARM','END:VEVENT','END:VCALENDAR'].join('\r\n');
  shareFile(new File([ics],'payment-reminder.ics',{type:'text/calendar'}));
}
async function shareFile(file){
  if(navigator.canShare?.({files:[file]})){try{await navigator.share({files:[file]})}catch(e){}return}
  const a=document.createElement('a');a.href=URL.createObjectURL(file);a.download=file.name;a.click();
}
function bellSheet(){
  const d=$('#dlg'), list=alerts();
  d.innerHTML=`<h2>Payments due</h2>${list.map((a,i)=>a.type==='card'?`<div class="card"><div class="line"><b>${esc(srcName('c:'+a.c.id))}</b><b>${fmt(a.st.owing,srcCur('c:'+a.c.id))}</b></div><div class="${a.date&&a.date<today()?'redt':'dim'}">${whenDue(a.date)}</div><div class="dim">Statement ${shortDate(a.st.date)} · app total ${fmt(a.st.calc,srcCur('c:'+a.c.id))}${a.st.paid?' · paid '+fmt(a.st.paid,srcCur('c:'+a.c.id)):''}</div><div class="two" style="margin-top:8px"><button data-st="${i}">Check statement</button><button data-pay="${i}">Pay</button></div>${a.date?`<button data-cal="${i}" style="margin-top:8px">Add to Calendar</button>`:''}</div>`
    :`<div class="card"><div class="line"><b>${esc(a.t.note||cat(a.t.cat)?.name)}</b><b>${fmt(a.t.amount,a.t.cur)}</b></div><div class="dim">Next payment around ${shortDate(a.date)}</div><button data-cal="${i}" style="margin-top:8px">Add to Calendar</button></div>`).join('')||'<div class="dim">Nothing due.</div>'}<button data-x style="margin-top:8px">Close</button>`;
  $('[data-x]',d).onclick=()=>d.close();
  $$('[data-cal]',d).forEach(b=>b.onclick=()=>{const a=list[b.dataset.cal];addToCalendar('Pay '+(a.type==='card'?srcName('c:'+a.c.id):a.t.note||cat(a.t.cat)?.name),a.date)});
  $$('[data-pay]',d).forEach(b=>b.onclick=()=>{const a=list[b.dataset.pay];d.close();tab='home';kind='cardpay';render();const f=$('#txForm');f.elements.card.value=a.c.id;f.elements.amount.value=a.st.owing;
    const src=S.accounts.find(x=>x.id===a.c.accountId);if(src)f.elements.src.value='a:'+src.id;f.scrollIntoView()});
  $$('[data-st]',d).forEach(b=>b.onclick=()=>statementSheet(list[b.dataset.st].c));
  if(!d.open)d.showModal();
}
function statementSheet(c){
  const d=$('#dlg'), st=statement(c), cr=srcCur('c:'+c.id), from=dateIn(addM(st.date.slice(0,7),-1),c.stmtDay);
  const rows=S.tx.filter(t=>t.type==='expense'&&t.src==='c:'+c.id&&t.date>=from&&t.date<st.date).sort((a,b)=>b.date.localeCompare(a.date));
  const diff=st.actual===undefined?null:r2(st.actual-st.calc);
  d.innerHTML=`<h2>Statement ${shortDate(st.date)}</h2><div class="dim">App total ${fmt(st.calc,cr)}</div><form><label>Amount on your bank statement<input name="actual" inputmode="decimal" value="${st.actual??''}" required></label><button class="primary">Compare</button></form>${diff===null?'':Math.abs(diff)<0.005?'<p class="greent">✓ Matches.</p>':`<div class="warn">The bank shows ${fmt(Math.abs(diff),cr)} ${diff>0?'more':'less'}. Check the entries below.</div>${diff>0?'<button data-fee style="margin-top:8px">Add difference as a bank charge</button>':''}`}<h2 style="margin-top:12px">Entries ${shortDate(from)} to ${shortDate(dayAdd(st.date,-1))}</h2>${rows.map(t=>`<div class="row"><div>${esc(t.note||cat(t.cat)?.name)}<div class="dim">${shortDate(t.date)}</div></div><b>${fmt(t.amount,cr)}</b></div>`).join('')||'<div class="dim">None.</div>'}<div class="dim" style="margin-top:8px">To correct an entry, tap it in Home history.</div><button data-x style="margin-top:8px">Back</button>`;
  $('form',d).onsubmit=e=>{e.preventDefault();e.stopPropagation();const n=num(new FormData(e.target).get('actual'));(c.statements=c.statements||{})[st.date]=n;save();statementSheet(c)};
  const fee=$('[data-fee]',d);if(fee)fee.onclick=()=>{const other=cats('spend').find(x=>/^other$/i.test(x.name))||cats('spend')[0];if(!other)return;
    S.tx.push({id:uid(),at:Date.now(),type:'expense',amount:diff,cur:cr,sar:r2(toSAR(diff,cr)),cat:other.id,src:'c:'+c.id,date:dayAdd(st.date,-1),time:'',note:'Bank charge',reimb:false});save();statementSheet(c)};
  $('[data-x]',d).onclick=()=>{render();bellSheet()};
  if(!d.open)d.showModal();
}

let view='month', filter='all';
// spending between two dates; weekly view leaves out fixed and scheduled costs
function spentBetween(from,to,id,variable){
  let total=0;
  for(let m=from.slice(0,7);m<=to.slice(0,7);m=addM(m,1))for(const t of expenses(m)){const c=cat(t.cat);
    if(t.date<from||t.date>to||c?.bucket!=='spend'||(id!=='all'&&t.cat!==id)||(variable&&(c.fixed||t.plan||t.spread)))continue;total+=t.sar}
  return r2(total);
}
const monthTotal=(m,id)=>r2(expenses(m).filter(t=>cat(t.cat)?.bucket==='spend'&&(id==='all'||t.cat===id)).reduce((s,t)=>s+t.sar,0));
function trendCard(){
  const now=today(), m=now.slice(0,7), y=now.slice(0,4), wk=view==='week';
  if(filter!=='all'&&cat(filter)?.bucket!=='spend')filter='all';
  const limit=mm=>{const b=month(mm);if(!b)return 0;return filter==='all'?spendable(b):planned(b,cat(filter))};
  let bars, current, previous, word=wk?'last week':view==='month'?'last month':'last year';
  if(wk){
    const sunday=dayAdd(now,-new Date(now+'T12:00').getDay()), elapsed=new Date(now+'T12:00').getDay();
    bars=Array.from({length:8},(_,i)=>{const from=dayAdd(sunday,(i-7)*7);return{label:String(Number(from.slice(8))),v:spentBetween(from,dayAdd(from,6),filter,true),b:0}});
    current=id=>spentBetween(sunday,now,id,true);previous=id=>spentBetween(dayAdd(sunday,-7),dayAdd(sunday,elapsed-7),id,true);
  }else if(view==='month'){
    bars=Array.from({length:6},(_,i)=>{const mm=addM(m,i-5);return{label:new Date(mm+'-02T12:00').toLocaleDateString('en-GB',{month:'short'}),v:monthTotal(mm,filter),b:limit(mm),mm}});
    const pm=addM(m,-1);current=id=>spentBetween(m+'-01',now,id);previous=id=>spentBetween(pm+'-01',dateIn(pm,Number(now.slice(8))),id);
  }else{
    bars=Array.from({length:12},(_,i)=>{const mm=y+'-'+pad(i+1);return{label:'JFMAMJJASOND'[i],v:mm<=m?monthTotal(mm,filter):0,b:limit(mm),mm}});
    const py=String(y-1);current=id=>spentBetween(y+'-01-01',now,id);previous=id=>spentBetween(py+'-01-01',dateIn(py+now.slice(4,7),Number(now.slice(8))),id);
  }
  const top=Math.max(1,...bars.map(x=>Math.max(x.v,x.b))), W=320/bars.length;
  const chart=bars.map((x,i)=>{const h=x.v/top*110, cx=i*W+W/2, col=!x.b?'var(--accent)':x.v>x.b?'#dc3c3d':'#0aac23';
    return `<rect x="${i*W+W*.18}" y="${125-h}" width="${W*.64}" height="${h}" rx="4" style="fill:${col}"><title>${Math.round(x.v)}</title></rect>${x.b?`<rect x="${i*W+W*.1}" y="${125-x.b/top*110}" width="${W*.8}" height="2" style="fill:var(--ink)"/>`:''}${x.v&&bars.length<=8?`<text x="${cx}" y="${120-h}" text-anchor="middle">${Math.round(x.v).toLocaleString('en-US')}</text>`:''}<text x="${cx}" y="142" text-anchor="middle">${x.label}</text>`}).join('');
  const change=(a,b)=>b>0?Math.round((a-b)/b*100):null;
  const moves=cats('spend').filter(c=>filter==='all'||c.id===filter).map(c=>({c,a:current(c.id),b:previous(c.id)})).filter(x=>x.a||x.b);
  const a=current(filter), b=previous(filter), pct=change(a,b);
  const biggest=[...moves].sort((p,q)=>Math.abs(q.a-q.b)-Math.abs(p.a-p.b))[0];
  const line=pct===null?`Nothing to compare with ${word} yet.`:pct===0?`Level with the same point ${word}.`:`Spending is ${pct>0?'up':'down'} ${Math.abs(pct)}% on the same point ${word}${filter==='all'&&biggest?`, mostly ${pct>0===biggest.a>biggest.b?'from '+biggest.c.name:'in other areas'}`:''}.`;
  const rate=view==='week'?[]:bars.filter(x=>x.mm&&x.mm<=m&&month(x.mm));
  return `<div class="card"><div class="seg">${[['week','Weekly'],['month','Monthly'],['year','Yearly']].map(([k,l])=>`<button class="${view===k?'on':''}" data-act="view" data-id="${k}">${l}</button>`).join('')}</div><label>Category<select id="filter"><option value="all">All categories</option>${cats('spend').map(c=>`<option value="${c.id}" ${filter===c.id?'selected':''}>${esc(c.name)}</option>`).join('')}</select></label><p><b>${esc(line)}</b></p><svg viewBox="0 0 320 148" role="img" aria-label="Spending trend">${chart}</svg><div class="dim">${wk?'Week starting dates. Fixed and scheduled costs left out.':'Black line: budget. Green within, red over.'}</div>${moves.map(x=>{const p=change(x.a,x.b);return `<div class="row"><span>${esc(icon(x.c))} ${esc(x.c.name)}</span><span><b>${fmt(x.a)}</b> <span class="small ${p>0?'redt':p<0?'greent':'dim'}">${p===null?'new':p>0?'▲ '+p+'%':p<0?'▼ '+-p+'%':'no change'}</span></span></div>`}).join('')}${rate.length?`<h2 style="margin-top:14px">Planned savings rate</h2>${rate.map(x=>`<div class="line small"><span>${mName(x.mm)}</span><b>${month(x.mm).save}%</b></div>`).join('')}`:''}</div>`;
}
let mode='once';
let tab='home', cur=today().slice(0,7), kind='expense', bd=null, bdm=null;
const srcOptions=(credit=true)=>S.accounts.map(a=>`<option value="a:${a.id}">${esc(a.name)} (account)</option>`+
  S.cards.filter(c=>c.accountId===a.id&&(credit||c.type==='debit')).map(c=>`<option value="c:${c.id}">${esc(a.name)} ${esc(c.name)} (${c.type})</option>`).join('')).join('');
const accOptions=()=>S.accounts.map(a=>`<option value="${a.id}">${esc(a.name)} (${a.cur})</option>`).join('');
const monthBar=()=>`<div class="month"><button data-act="prev" aria-label="Previous month">‹</button><b>${mName(cur)}</b><button data-act="next" aria-label="Next month">›</button></div>`;

function reservedCard(){
  const list=upcomingSpread();if(!list.length)return'';
  return `<div class="card"><h2>Keep aside</h2>${list.map(u=>`<div class="row"><div>${esc(u.t.note||cat(u.t.cat)?.name)}<div class="dim">Of ${fmt(u.t.amount,u.t.cur)}, next around ${shortDate(u.date)}</div></div><b>${fmt(u.reserved,u.t.cur)}</b></div>`).join('')}</div>`;
}
function summary(){
  const b=month(cur);if(!b)return `<div class="hero"><div class="small">${mName(cur)}</div><div>No budget saved yet. Set it in the Budget tab.</div></div>`;
  const left=r2(spendable(b)-monthSpend(cur)), later=due(cur).filter(d=>cat(d.cat)?.bucket!=='sink').reduce((s,d)=>s+d.sar,0);
  return `<div class="hero"><div class="small">${left<0?'Over budget by':'Left to spend'} in ${mName(cur)}</div><div class="big">${fmt(Math.abs(left))}</div><div class="small">${fmt(monthSpend(cur))} spent of ${fmt(spendable(b))}${later?` · ${fmt(later)} still due`:''}</div></div>`;
}
function txRow(t){
  let title,sub,val,cls='',ic,col='var(--other)';
  const extra=t.note?t.note+' · ':'';
  if(t.type==='expense'){const c=cat(t.cat);ic=icon(c);col=colour(c);title=t.note||c?.name||'Deleted category';sub=(c?.name||'')+' · '+srcName(t.src);val='−'+fmt(t.amount,t.cur);
    const p=t.plan&&byId(S.plans,t.plan);if(t.plan)sub+=p?.type==='inst'?` · installment ${t.k+1} of ${p.n}`:' · monthly';
    if(c?.bucket==='sink')sub+=' · from fund';if(t.spread)sub+=` · spread over ${t.spread.n} months from ${mName(t.spread.start)}`;if(t.reimb)sub+=t.paidBack?' · reimbursed':' · to be reimbursed'}
  else if(t.type==='income'){ic='💰';col='var(--c6)';title='Income';sub=extra+(acc(t.to)?.name||'')+' · for '+mName(t.month);val='+'+fmt(t.amount,acc(t.to)?.cur);cls='good'}
  else if(t.type==='cardpay'){ic='💳';title='Card payment';sub=extra+srcName(t.src)+' → '+srcName('c:'+t.card);val=fmt(t.amount,t.cur)}
  else if(t.type==='transfer'){ic='↔️';title='Transfer';sub=extra+srcName(t.src)+' → '+(acc(t.to)?.name||'');val=fmt(t.amount,t.cur)}
  else{ic='📈';title='Invested: '+(byId(S.investments,t.inv)?.name||'');sub=extra+srcName(t.src);val=fmt(t.amount,t.cur)}
  return `<div class="entry" data-act="tx" data-id="${t.id}">${badge(ic,col)}<div class="grow"><div class="line"><span>${esc(title)}</span><span class="dim">${time12(t.time)}</span></div><div class="line"><span class="dim">${esc(sub)}</span><b class="${cls}">${val}</b></div></div></div>`;
}
function history(){
  const list=S.tx.filter(t=>t.date.startsWith(cur)).sort((a,b)=>b.date.localeCompare(a.date)||(b.time||'').localeCompare(a.time||'')||b.at-a.at);
  if(!list.length)return '<div class="card dim">Nothing this month.</div>';
  return [...new Set(list.map(t=>t.date))].map(d=>{const day=list.filter(t=>t.date===d), total=day.reduce((s,t)=>s+(t.type==='expense'?t.sar:0),0);
    return `<div class="card"><div class="line dayhead"><span>${new Date(d+'T12:00').toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short'})}</span><span>${total?fmt(total):''}</span></div>${day.map(txRow).join('')}</div>`}).join('');
}
const views={
home(){
  let form;
  if(!S.accounts.length)form=`<div class="card"><h2>Start here</h2><div class="dim">Add your first bank account, then log expenses.</div><button class="primary" data-act="addAcc">+ Add account</button></div>`;
  else{
    const seg=[['expense','Expense'],['income','Income'],['cardpay','Pay card'],['transfer','Transfer']].map(([k,l])=>`<button type="button" class="${kind===k?'on':''}" data-act="kind" data-id="${k}">${l}</button>`).join('');
    const credit=S.cards.filter(c=>c.type==='credit');
    let f=`<label>Amount<input name="amount" inputmode="decimal" required></label><label>Description<input name="note" placeholder="e.g. Lunch"></label>`;
    if(kind==='expense')f+=`<label>Category<select name="cat">${cats('spend').map(c=>`<option value="${c.id}">${esc(c.name)}</option>`).join('')}<optgroup label="Pay from sinking fund">${cats('sink').map(c=>`<option value="${c.id}">${esc(c.name)} fund (${fmt(fundBal(c))})</option>`).join('')}</optgroup></select></label><label>Paid with<select name="src">${srcOptions()}</select></label>`;
    if(kind==='income')f+=`<label>Into<select name="to">${accOptions()}</select></label>`;
    if(kind==='cardpay')f+=credit.length?`<label>Credit card<select name="card">${credit.map(c=>`<option value="${c.id}">${esc(srcName('c:'+c.id))} (owed ${fmt(owed(c.id),srcCur('c:'+c.id))})</option>`).join('')}</select></label><label>From<select name="src">${S.accounts.map(a=>`<option value="a:${a.id}">${esc(a.name)} (${a.cur})</option>`).join('')}</select></label>`:'<p class="dim">Add a credit card in Accounts first.</p>';
    if(kind==='transfer')f+=`<label>From<select name="src">${S.accounts.map(a=>`<option value="a:${a.id}">${esc(a.name)} (${a.cur})</option>`).join('')}</select></label><label>To<select name="to">${accOptions()}</select></label><label>Amount received (only if currency differs)<input name="toAmount" inputmode="decimal"></label>`;
    f+=`<div class="two"><label>Date<input type="date" name="date" value="${today()}" required></label><label>Time<input type="time" name="time" value="${nowTime()}"></label></div>`;
    if(kind==='expense')f+=`<div class="seg" style="margin-top:12px">${[['once','One time'],['repeat','Monthly'],['inst','Installments'],['spread','Spread']].map(([k,l])=>`<button type="button" class="${mode===k?'on':''}" data-act="mode" data-id="${k}">${l}</button>`).join('')}</div>`+(mode==='repeat'?`<label>Repeat on day of month (blank = same day)<input name="day" inputmode="numeric"></label>`:'')+(mode==='spread'?`<div class="two"><label>Months it covers<input name="n" inputmode="numeric" value="6"></label><label>First month<input type="month" name="from" value="${today().slice(0,7)}"></label></div><div class="dim">Paid once in full. Your budget counts an equal share each month.</div>`:'')+(mode==='inst'?`<label>Number of months (amount above is the total)<input name="n" inputmode="numeric" value="3"></label><div class="dim" id="instPreview"></div>`:'');
    if(kind==='expense')f+=`<label><input type="checkbox" name="reimb">Work expense, to be reimbursed</label>`;
    if(kind==='income')f+=`<label>Counts toward budget month<input type="month" name="month" value="${new Date().getDate()>=S.settings.payday?addM(today().slice(0,7),1):today().slice(0,7)}" required></label>`;
    form=`<form class="card" id="txForm"><div class="seg">${seg}</div>${f}<button class="primary">Save</button></form>`;
  }
  const b=month(cur);
  return `<header><h1>Budget</h1><div><button data-act="bell" aria-label="Payments due">🔔${alerts().length?` <b class="redt">${alerts().length}</b>`:''}</button> <button data-act="settings">Settings</button></div></header>${monthBar()}${summary()}${form}${b?paceSummary(b):''}${history()}${reservedCard()}${plansCard()}`;
},
accounts(){
  return `<header><h1>Accounts</h1><button data-act="addAcc">+ Account</button></header>`+(S.accounts.map(a=>`<div class="card"><div class="row" data-act="editAcc" data-id="${a.id}"><div><b>${esc(a.name)}</b><div class="dim">Balance · tap to edit</div></div><b>${fmt(balance(a.id),a.cur)}</b></div>${
    S.cards.filter(c=>c.accountId===a.id).map(c=>`<div class="row" data-act="card" data-id="${c.id}"><div>${esc(c.name)}<div class="dim">${c.type==='credit'?'Credit · statement day '+c.stmtDay:'Debit'}</div></div><b>${c.type==='credit'?'Owed '+fmt(owed(c.id),a.cur):'›'}</b></div>`).join('')}<button data-act="addCard" data-id="${a.id}">+ Card</button></div>`).join('')||'<div class="card dim">No accounts yet.</div>');
},
budget(){
  if(bdm!==cur){bd=draft(cur);bdm=cur}
  const group=(bk,title,extra)=>`<div class="card"><h2>${title}</h2>${extra}${cats(bk).map(c=>`<div class="pct"><span class="n" data-act="editCat" data-id="${c.id}">${badge(icon(c),colour(c))}${esc(c.name)} ✎</span><input inputmode="decimal" data-pct="${c.id}" value="${bd.pcts[c.id]||0}" aria-label="${esc(c.name)} percent"><span class="a" id="a_${c.id}"></span></div>`).join('')}<div class="dim" id="tot_${bk}"></div><button data-act="addCat" data-id="${bk}">+ Category</button></div>`;
  return `<header><h1>Budget</h1></header>${monthBar()}<form class="card" id="budForm"><label>Income this month (SAR)<input id="inc" inputmode="decimal" value="${bd.income||''}"></label><div class="two"><label>Savings %<input id="sv" inputmode="decimal" value="${bd.save}"></label><label>Sinking funds %<input id="sk" inputmode="decimal" value="${bd.sink}"></label></div><div id="split"></div><button class="primary">Save ${mName(cur)} budget</button><div class="dim">${month(cur)?'Saved. Save again after changes.':'Not saved yet.'}</div></form>${
   group('spend','Spending: % of spendable','')}${group('save','Savings: % of savings','')}${group('sink','Sinking funds: % of the fund share',cats('sink').map(c=>`<div class="row"><span class="dim">${esc(c.name)} fund balance</span><b class="${fundBal(c)<0?'bad':''}">${fmt(fundBal(c))}</b></div>`).join(''))}`;
},
charts(){
  const b=month(cur), ex=expenses(cur).filter(t=>cat(t.cat)?.bucket==='spend');
  let slices=cats('spend').map((c,i)=>({n:icon(c)+' '+c.name,v:spent(cur,c.id),col:i<8?colour(c):null}));
  const other=slices.filter(s=>!s.col).reduce((s,x)=>s+x.v,0);slices=slices.filter(s=>s.col&&s.v>0);if(other>0)slices.push({n:'More categories',v:other,col:'var(--other)'});
  const total=ex.reduce((s,t)=>s+t.sar,0), C=2*Math.PI*78;
  let at=0, ring='';
  for(const s of slices){const len=s.v/total*C, gap=slices.length>1?2:0;ring+=`<circle cx="100" cy="100" r="78" fill="none" stroke-width="30" style="stroke:${s.col}" stroke-dasharray="${Math.max(.5,len-gap)} ${C}" stroke-dashoffset="${-at}" transform="rotate(-90 100 100)"/>`;at+=len}
  return `<header><h1>Charts</h1></header>${trendCard()}${monthBar()}<div class="card"><h2>Where it went</h2>${total?`<svg viewBox="0 0 200 200" style="max-width:230px;margin:auto" role="img" aria-label="Spending ring chart">${ring}<text x="100" y="92" text-anchor="middle">Total spent</text><text x="100" y="116" text-anchor="middle" style="fill:var(--ink);font-size:19px;font-weight:700">${fmt(total)}</text></svg>${slices.map(s=>`<div class="row"><span><span class="dot" style="background:${s.col}"></span>${esc(s.n)}</span><b>${Math.round(s.v/total*100)}% · ${fmt(s.v)}</b></div>`).join('')}`:'<div class="dim">No spending this month.</div>'}</div>${b&&spendable(b)>0?paceCard(b):'<div class="card dim">Save a budget for this month to see pace bars.</div>'}`;
},
invest(){
  const tot=S.investments.reduce((s,i)=>({in:s.in+toSAR(i.invested,i.cur),v:s.v+toSAR(i.value,i.cur)}),{in:0,v:0});
  const gain=(g,c)=>`<span class="${g<0?'bad':'good'}">${g<0?'▼ Loss ':'▲ Gain '}${fmt(Math.abs(g),c)}</span>`;
  return `<header><h1>Investments</h1><button data-act="addInv">+ Investment</button></header>${S.investments.length?`<div class="card"><div class="dim">Total value</div><h1>${fmt(tot.v)}</h1>${gain(tot.v-tot.in)}</div>`:'<div class="card dim">No investments yet.</div>'}${S.investments.map(i=>{const done=S.tx.some(t=>t.type==='invest'&&t.inv===i.id&&t.date.startsWith(today().slice(0,7)));
   return `<div class="card"><div class="row"><div><b>${esc(i.name)}</b><div class="dim">Put in ${fmt(i.invested,i.cur)}</div></div><b>${fmt(i.value,i.cur)}</b></div>${gain(i.value-i.invested,i.cur)}<div class="dim">Monthly ${fmt(i.monthly,i.cur)}${done?' · paid this month':''}</div><div class="two" style="margin-top:8px"><button data-act="pay" data-id="${i.id}">Add money</button><button data-act="editInv" data-id="${i.id}">Update value</button></div></div>`}).join('')}`;
}};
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
const inUse=f=>{if(S.tx.some(f)||S.plans.filter(p=>!finished(p)).some(f)){alert('This has transactions in history, so it cannot be deleted.');return true}return false};
const forms={
  acc(a){ask(a?'Edit account':'Add account',[['name','Bank name','text',a?.name||''],['cur','Currency','select',a?.cur,curOptions()],['bal','Current balance','num',a?balance(a.id):'']],
    v=>{if(!a){S.accounts.push({id:uid(),name:v.name,cur:v.cur,opening:num(v.bal)})}else{a.opening=r2(a.opening+num(v.bal)-balance(a.id));a.name=v.name;if(!S.tx.some(t=>srcCur(t.src||'a:'+t.to)===a.cur))a.cur=v.cur}},
    a&&(()=>{if(inUse(t=>t.to===a.id||t.paidBack===a.id||(t.src||'')==='a:'+a.id||card((t.src||'').slice(2))?.accountId===a.id||card(t.card)?.accountId===a.id)||!confirm('Delete this account and its cards?'))return false;S.accounts=S.accounts.filter(x=>x!==a);S.cards=S.cards.filter(c=>c.accountId!==a.id)}))},
  card(accountId,c){const owe=c?owed(c.id):0;ask(c?'Edit card':'Add card',[['name','Card name','text',c?.name||''],['type','Type','select',c?.type,'<option value="debit">Debit</option><option value="credit">Credit</option>'],['day','Statement day (credit only, 1–28)','num',c?.stmtDay||6],['pay','Payment due day (credit only, 1–28)','num',c?.dueDay||''],['owed','Amount currently owed (credit only)','num',owe||'']],
    v=>{const day=Math.min(28,Math.max(1,Math.round(num(v.day))||1)), dueDay=num(v.pay)?Math.min(28,Math.max(1,Math.round(num(v.pay)))):0;if(!c)S.cards.push({id:uid(),accountId,name:v.name,type:v.type,stmtDay:day,dueDay,opening:v.type==='credit'?num(v.owed):0});
      else{c.name=v.name;c.stmtDay=day;c.dueDay=dueDay;if(!S.tx.some(t=>t.src==='c:'+c.id||t.card===c.id))c.type=v.type;c.opening=c.type==='credit'?r2((c.opening||0)+num(v.owed)-owe):0}},
    c&&(()=>{if(inUse(t=>t.src==='c:'+c.id||t.card===c.id)||!confirm('Delete this card?'))return false;S.cards=S.cards.filter(x=>x!==c)}))},
  cat(bucket,c){ask(c?'Edit category':'Add category',[['name','Name','text',c?.name||''],['icon','Icon (one emoji, optional)','text',c?icon(c):''],...(bucket==='spend'?[['fixed','Daily pacing','select',c?.fixed?'1':'','<option value="">Pace it day by day</option><option value="1">Fixed cost, like rent</option>']]:[]),...(bucket==='sink'?[['opening','Already saved in this fund (SAR)','num',c?.opening||'']]:[])],
    v=>{const o={name:v.name,icon:[...(v.icon||'').trim()].slice(0,2).join(''),fixed:!!v.fixed};if(bucket==='sink')o.opening=num(v.opening);if(c)Object.assign(c,o);else S.cats.push({id:uid(),bucket,pct:0,...o})},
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
  const d=$('#dlg'), pending=t.type==='expense'&&t.reimb&&!t.paidBack, exp=t.type==='expense';
  const list=S.accounts.filter(a=>a.cur===t.cur);
  d.innerHTML=`${txRow(t).replace('data-act="tx"','')}<form>${exp?`<label>Amount (${esc(t.cur)})<input name="amount" inputmode="decimal" value="${t.amount}"></label><label>Category<select name="cat">${[...cats('spend'),...cats('sink')].map(c=>`<option value="${c.id}" ${c.id===t.cat?'selected':''}>${esc(c.name)}</option>`).join('')}</select></label>`:''}<label>Description<input name="note" value="${esc(t.note)}"></label><div class="two"><label>Date<input type="date" name="date" value="${esc(t.date)}" required></label><label>Time<input type="time" name="time" value="${esc(t.time)}"></label></div><button class="primary">Save changes</button></form>${pending&&list.length?`<label>Reimbursement received into<select id="pb">${list.map(a=>`<option value="${a.id}">${esc(a.name)}</option>`).join('')}</select></label><button class="primary" data-r>Mark as reimbursed</button>`:''}<div class="two" style="margin-top:12px"><button data-x>Close</button><button class="bad" data-del>Delete entry</button></div>`;
  $('form',d).onsubmit=e=>{e.preventDefault();e.stopPropagation();const v=Object.fromEntries(new FormData(e.target));
    if(exp){const n=num(v.amount);if(n<=0)return alert('Enter an amount above zero.');if(n!==t.amount){t.sar=r2(t.sar*n/t.amount);t.amount=n;if(t.paidBack)t.paidBackAmount=n}t.cat=v.cat}
    Object.assign(t,{note:v.note,date:v.date,time:v.time});done()};
  $('[data-x]',d).onclick=()=>d.close();
  const r=$('[data-r]',d);if(r)r.onclick=()=>{t.paidBack=$('#pb').value;t.paidBackAmount=t.amount;done()};
  $('[data-del]',d).onclick=()=>{if(!confirm(t.plan?'Delete this one charge? Future ones continue; stop them under Repeats and installments.':'Delete this entry? Balances will be adjusted.'))return;
    if(t.type==='invest'){const i=byId(S.investments,t.inv);if(i){i.invested=r2(i.invested-t.amount);i.value=r2(i.value-t.amount)}}
    S.tx=S.tx.filter(x=>x!==t);done()};
  d.showModal();
}
function planSheet(p){
  const inst=p.type==='inst';
  ask((inst?'Installments: ':'Monthly: ')+(p.note||cat(p.cat)?.name||''),[...(inst?[]:[['amount','Amount from now on ('+p.cur+')','num',p.amount]]),['day','Day of month','num',p.day]],
    v=>{if(!inst&&num(v.amount)>0)p.amount=num(v.amount);p.day=Math.min(31,Math.max(1,Math.round(num(v.day))||p.day))},
    ()=>{if(!confirm(inst?'Stop the remaining installments? Charges already recorded stay.':'Stop this repeat? Charges already recorded stay.'))return false;S.plans=S.plans.filter(x=>x!==p)});
  $('#dlg [data-del]').textContent=inst?'Stop installments':'Stop repeating';
}
function valid(o){return o&&o.v===1&&o.settings&&o.budgets&&['accounts','cards','investments','tx','cats',...(o.plans?['plans']:[])].every(k=>Array.isArray(o[k])&&o[k].every(x=>/^[a-z0-9]+$/i.test(x.id)))}
function settings(){
  const others=Object.keys(rates()).filter(c=>c!=='INR');
  ask('Settings',[['inr','INR per 1 riyal (check today’s rate)','num',S.settings.inr],
    ...others.map(c=>['r_'+c,c+' per 1 riyal','num',rates()[c]]),
    ['code','Add another currency (3-letter code, e.g. USD)','text',''],['codeRate','Its amount per 1 riyal','num',''],
    ['payday','Salary day (from this day, income counts to next month)','num',S.settings.payday],],
    v=>{const r={};for(const c of others)r[c]=num(v['r_'+c])||rates()[c];
      const code=v.code.trim().toUpperCase();
      if(code){if(/^[A-Z]{3}$/.test(code)&&code!=='SAR'&&code!=='INR'&&num(v.codeRate)>0)r[code]=num(v.codeRate);else alert('Currency not added. Enter a 3-letter code and its rate.')}
      S.settings={inr:num(v.inr)||S.settings.inr,rates:r,payday:num(v.payday)||24}});
  const d=$('#dlg');d.insertAdjacentHTML('beforeend',`<div class="card"><h2>Backup</h2><div class="dim">Your data lives only on this phone. Export often.</div><button data-exp>Export backup</button><label>Restore from backup<input type="file" id="imp" accept=".json,application/json"></label></div>`);
  $('[data-exp]',d).onclick=async()=>{const file=new File([JSON.stringify(S)],'budget-backup-'+today()+'.json',{type:'application/json'});
    shareFile(file)};
  $('#imp',d).onchange=async e=>{try{const o=JSON.parse(await e.target.files[0].text());if(!valid(o))throw 0;if(!confirm('Replace everything on this phone with this backup?'))return;S=o;upgrade();post();bdm=null;done()}catch(x){alert('That file is not a valid backup.')}};
}

document.addEventListener('click',e=>{
  const el=e.target.closest('[data-act]');if(!el)return;const id=el.dataset.id;
  const acts={tab:()=>{tab=id;bdm=null;render();scrollTo(0,0)},kind:()=>{kind=id;keep(render)},mode:()=>{mode=id;keep(render)},plan:()=>planSheet(byId(S.plans,id)),bell:bellSheet,view:()=>{view=id;render()},prev:()=>{cur=addM(cur,-1);render()},next:()=>{cur=addM(cur,1);render()},
    addAcc:()=>forms.acc(),editAcc:()=>forms.acc(acc(id)),addCard:()=>forms.card(id),card:()=>cardSheet(card(id)),addCat:()=>forms.cat(id),editCat:()=>forms.cat(cat(id).bucket,cat(id)),
    addInv:()=>forms.inv(),editInv:()=>forms.inv(byId(S.investments,id)),pay:()=>forms.pay(byId(S.investments,id)),tx:()=>txSheet(byId(S.tx,id)),settings};
  acts[el.dataset.act]?.();
});
// redraw without losing what is typed in the add form
function keep(fn){const f=$('#txForm'),v=f?[...new FormData(f)]:[];fn();const g=$('#txForm');if(g)for(const [k,val] of v){const el=g.elements[k];if(el&&el.type!=='checkbox'&&val!=='')el.value=val;else if(el&&el.type==='checkbox')el.checked=true}preview()}
function preview(){const el=$('#instPreview');if(!el)return;const f=$('#txForm'),a=num(f.elements.amount.value),n=Math.round(num(f.elements.n.value));el.textContent=a>0&&n>1?`${n} monthly charges of about ${r2(a/n).toLocaleString('en-US')}`:''}
document.addEventListener('input',e=>{if(e.target.closest('#txForm'))preview()});
document.addEventListener('change',e=>{if(e.target.id==='filter'){filter=e.target.value;render()}});
document.addEventListener('visibilitychange',()=>{if(document.hidden||$('#dlg').open)return;const added=post();if(added)save();if(added||!$('#txForm')?.elements.amount.value){if(added)keep(render);else render()}});
document.addEventListener('input',e=>{if(e.target.closest('#budForm')||e.target.dataset.pct)recalc()});
document.addEventListener('submit',e=>{
  e.preventDefault();
  if(e.target.id==='budForm'){recalc();S.budgets[cur]=structuredClone(bd);save();render();return}
  if(e.target.id!=='txForm')return;
  const v=Object.fromEntries(new FormData(e.target)), n=num(v.amount);
  if(n<=0)return alert('Enter an amount above zero.');
  // untouched date and time mean "now", even if the screen has been open a while
  const f=e.target.elements, untouched=el=>el.value===el.defaultValue;
  if(untouched(f.date)&&untouched(f.time)){v.date=today();v.time=nowTime()}
  const t={id:uid(),at:Date.now(),type:kind,amount:n,date:v.date,time:v.time,note:v.note};
  if(kind==='expense'){if(!v.cat)return alert('Add a category first.');Object.assign(t,{cat:v.cat,src:v.src,cur:srcCur(v.src),reimb:!!v.reimb});t.sar=r2(toSAR(n,t.cur));
    if(!t.reimb&&cat(t.cat).bucket==='sink'&&t.sar>fundBal(cat(t.cat))&&!confirm('This is more than the fund holds. Save anyway?'))return;
    if(mode==='spread'){const count=Math.round(num(v.n));if(!(count>=2&&count<=60)||!v.from)return alert('Enter the months covered (2 to 60) and the first month.');
      t.spread={n:count,start:v.from};mode='once';S.tx.push(t);cur=v.from;save();render();return}
    if(mode!=='once'){const count=Math.round(num(v.n));if(mode==='inst'&&!(count>=2&&count<=60))return alert('Enter between 2 and 60 months.');
      const own=Number(v.date.slice(8)),day=Math.min(31,Math.max(1,Math.round(num(v.day))||own));
      S.plans.push({id:uid(),type:mode,amount:n,n:mode==='inst'?count:0,done:0,day,start:v.date,time:v.time,cat:v.cat,src:v.src,cur:t.cur,note:v.note,reimb:t.reimb});
      mode='once';post();cur=v.date.slice(0,7);save();render();return}}
  if(kind==='income')Object.assign(t,{to:v.to,month:v.month});
  if(kind==='cardpay'){if(!v.card)return;if(srcCur(v.src)!==srcCur('c:'+v.card))return alert('Pay from an account in the same currency as the card.');Object.assign(t,{card:v.card,src:v.src,cur:srcCur(v.src)})}
  if(kind==='transfer'){if(v.src==='a:'+v.to)return alert('Choose two different accounts.');const same=srcCur(v.src)===acc(v.to).cur;if(!same&&num(v.toAmount)<=0)return alert('Enter the amount received in '+acc(v.to).cur+'.');Object.assign(t,{src:v.src,to:v.to,cur:srcCur(v.src),toAmount:same?n:num(v.toAmount)})}
  S.tx.push(t);cur=t.date.slice(0,7);save();render();
});
upgrade();post();save();render();
