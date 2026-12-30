/* Estimator v3: live price bar, bid log, sent-bid lock, calibration, options, reports. Loads after upgrade.js. */
(function(){
const LOG_KEY='concrete_bid_suite_log_v3', OH_KEY='concrete_bid_suite_overhead_v3';
const esc=escapeHtml;
const loadLog=()=>{try{return JSON.parse(localStorage.getItem(LOG_KEY))||{}}catch(e){return {}}};
let bidLog=loadLog();
const saveLog=()=>{try{localStorage.setItem(LOG_KEY,JSON.stringify(bidLog))}catch(e){alert('Storage full. Download a backup now.')}};
const getOH=()=>Number(localStorage.getItem(OH_KEY))||0;
const meta=id=>bidLog[id]||(bidLog[id]={status:'draft',reason:'',notes:'',contact:'',sentAt:'',locked:null,actualCost:'',actualRevenue:'',doneAt:''});
const usd=v=>Number.isFinite(v)?fmtUSD(v):'—';
const days=d=>d?Math.floor((Date.now()-new Date(d).getTime())/864e5):0;

function withState(snap,fn){const bak=state;try{state=validateState(snap);return fn()}finally{state=bak}}
function calcFor(snap,type){return withState(snap,()=>type==='fdn'?calcFdnBid():calcSlabBid())}
function activeResult(){return state.activeTab==='fdn'?calcFdnBid():state.activeTab==='slab'?calcSlabBid():null}

/* ---------- warnings ---------- */
function warnings(r){
 const w=[],e=state.extra,s=state.settings;
 if(!r)return w;
 if(r.gmPct<100-s.targetCostPct-0.5)w.push(`Margin ${r.gmPct.toFixed(1)}% is under your ${(100-s.targetCostPct).toFixed(0)}% target.`);
 if(!e.quoteDate)w.push('Supplier rates have no quote date.');
 else if(e.expires&&new Date(e.expires+'T23:59:59')<new Date())w.push('Supplier quote expired.');
 else if(Date.now()-new Date(e.quoteDate+'T00:00:00')>90*864e5)w.push('Supplier quote is over 90 days old.');
 else if(Date.now()-new Date(e.quoteDate+'T00:00:00')>30*864e5)w.push('Supplier rates are over 30 days old.');
 const pump=state.activeTab==='fdn'?(state.fdn.pumpFooting==='Yes'||state.fdn.pumpWall==='Yes'):state.slab.usePump==='Yes';
 if(pump&&!Number(e.pumpCost))w.push('Pump selected but no actual pump cost entered.');
 if(!String(e.payment).trim())w.push('Payment schedule is blank.');
 const nm=state.activeTab==='fdn'?state.fdn.customerName:state.slab.customerName;
 if(!String(nm).trim()||/^sample customer$/i.test(nm))w.push('Customer name is blank or still "Sample customer".');
 const dc=calibration();if(dc&&dc.n>=3&&Math.abs(dc.pct)>=5)w.push(`Past ${dc.n} jobs ran ${dc.pct>0?'over':'under'} estimate by ${Math.abs(dc.pct).toFixed(1)}% on average.`);
 return w;
}

/* ---------- calibration from completed jobs ---------- */
function calibration(){
 const rows=[];
 for(const b of savedBids){const m=bidLog[b.id];if(!m||m.actualCost===''||m.actualCost==null)continue;
  try{const est=calcFor(b.snapshot,b.type).totalDirectCost,act=Number(m.actualCost);if(est>0&&act>0)rows.push({type:b.type,est,act,pct:(act-est)/est*100});}catch(e){}}
 if(!rows.length)return null;
 const sum=rows.reduce((a,r)=>({est:a.est+r.est,act:a.act+r.act}),{est:0,act:0});
 return {n:rows.length,pct:(sum.act-sum.est)/sum.est*100,rows};
}

/* ---------- good / better / best (slab thickness) ---------- */
function options(){
 if(state.activeTab!=='slab')return [];
 const base=clone(state),out=[];
 for(const t of [4,5,6]){const c=clone(base);c.slab.thicknessIn=t;try{const r=calcFor(c,'slab');out.push({t,total:r.bidTotal,sf:r.pricePerSf,gm:r.gmPct})}catch(e){}}
 return out;
}

/* ---------- sticky price bar ---------- */
function mountBar(){
 if(!document.getElementById('v3-style')){const st=document.createElement('style');st.id='v3-style';
 st.textContent=`#v3-bar{position:fixed;left:0;right:0;bottom:0;z-index:40;background:#0f172a;color:#fff;font:600 13px system-ui;padding:8px 14px;display:flex;flex-wrap:wrap;gap:6px 18px;align-items:center;border-top:3px solid #fbbf24}#v3-bar b{color:#fbbf24;font-size:17px}#v3-bar button{background:#fbbf24;color:#0f172a;border-radius:6px;padding:6px 10px;font-weight:800;font-size:12px}#v3-bar .w{flex-basis:100%;color:#fdba74;font-weight:600;font-size:12px}body{padding-bottom:84px}#v3-modal{position:fixed;inset:0;z-index:60;background:rgba(2,6,23,.65);display:none;overflow:auto;padding:16px}#v3-modal.open{display:block}#v3-modal .box{max-width:1100px;margin:auto;background:#fff;border-radius:12px;padding:18px;font:13px system-ui;color:#0f172a}#v3-modal table{width:100%;border-collapse:collapse;margin:10px 0}#v3-modal th,#v3-modal td{padding:7px 6px;border-bottom:1px solid #e2e8f0;text-align:left;vertical-align:top}#v3-modal th{font-size:11px;text-transform:uppercase;color:#475569}#v3-modal input,#v3-modal select,#v3-modal textarea{border:1px solid #94a3b8;border-radius:6px;padding:5px;background:#fffbeb;max-width:100%}#v3-modal button{background:#0f172a;color:#fff;border-radius:6px;padding:6px 10px;margin:2px;font-size:12px}#v3-modal .kpi{display:inline-block;background:#f1f5f9;border-radius:8px;padding:8px 12px;margin:4px 6px 4px 0}#v3-modal .kpi b{display:block;font-size:18px}.v3-lost{color:#b91c1c}.v3-won{color:#15803d}@media print{#v3-bar,#v3-modal{display:none!important}}`;document.head.append(st);}
 let bar=document.getElementById('v3-bar');if(!bar){bar=document.createElement('div');bar.id='v3-bar';bar.className='no-print';document.body.append(bar);}
 const r=activeResult();
 if(!r){bar.innerHTML=`<span>Settings tab</span><button id="v3-open">Bid log &amp; reports</button>`;}
 else{
  const w=warnings(r),oh=getOH(),net=r.grossProfit-oh*(r.totalDays||r.crewDays||0);
  const opts=options();
  bar.innerHTML=`<span>Total <b>${usd(r.bidTotal)}</b></span><span>${r.pricePerSf?usd(r.pricePerSf)+'/sf':r.pricePerLf?usd(r.pricePerLf)+'/LF':''}</span><span>GM ${r.gmPct.toFixed(1)}%</span><span>Direct ${usd(r.totalDirectCost)}</span>${oh?`<span>Net after overhead ${usd(net)}</span>`:''}${opts.length?`<span>Options: ${opts.map(o=>`${o.t}" ${usd(o.total)}`).join(' · ')}</span>`:''}<button id="v3-open">Bid log &amp; reports</button>${w.length?`<div class="w">⚠ ${w.map(esc).join(' &nbsp;⚠ ')}</div>`:''}`;
 }
 document.getElementById('v3-open').onclick=()=>openModal();
}

/* ---------- templates ---------- */
const templates={
 'Two-car garage 24x24 (4")':{t:'slab',v:{lengthFt:24,widthFt:24,thicknessIn:4}},
 'Three-car garage 36x24 (5")':{t:'slab',v:{lengthFt:36,widthFt:24,thicknessIn:5}},
 'Driveway 12x40 (5")':{t:'slab',v:{lengthFt:40,widthFt:12,thicknessIn:5}},
 'Patio 12x16 (4")':{t:'slab',v:{lengthFt:16,widthFt:12,thicknessIn:4}},
 'Sidewalk 4x30 (4")':{t:'slab',v:{lengthFt:30,widthFt:4,thicknessIn:4,rebarType:'None',baseGravel:'No'}},
 'Foundation 160 LF poured':{t:'fdn',v:{perimeterLf:160,wallHeightFt:4,wallThicknessIn:8,wallSystem:'Poured'}}
};
function applyTemplate(name){const T=templates[name];if(!T)return;state.activeTab=T.t;Object.assign(state[T.t],T.v);
 syncInputsFromState();updateAll();const tab=document.getElementById('tab-btn-'+T.t);if(tab)tab.click();}

/* ---------- modal ---------- */
function ensureModal(){let m=document.getElementById('v3-modal');if(!m){m=document.createElement('div');m.id='v3-modal';m.className='no-print';document.body.append(m);m.addEventListener('click',e=>{if(e.target===m)m.classList.remove('open')});}return m}
let filter={q:'',status:''};
function openModal(){renderModal();ensureModal().classList.add('open')}
function renderModal(){
 const m=ensureModal();
 const rows=savedBids.map(b=>({b,m:meta(b.id)}));
 const decided=rows.filter(x=>x.m.status==='won'||x.m.status==='lost'||x.m.status==='completed');
 const won=rows.filter(x=>x.m.status==='won'||x.m.status==='completed');
 const sent=rows.filter(x=>['sent','won','lost','completed'].includes(x.m.status));
 const winRate=decided.length?won.length/decided.length*100:0;
 const booked=won.reduce((a,x)=>a+(x.m.locked?x.m.locked.total:x.b.total),0);
 const avgGm=won.length?won.reduce((a,x)=>a+x.b.gmPct,0)/won.length:0;
 const cal=calibration();
 const lostReasons={};rows.filter(x=>x.m.status==='lost').forEach(x=>{const k=x.m.reason||'unspecified';lostReasons[k]=(lostReasons[k]||0)+1});
 const monthly={};won.forEach(x=>{const d=x.m.sentAt||x.b.id;const k=new Date(d).toISOString().slice(0,7);monthly[k]=(monthly[k]||0)+(x.m.locked?x.m.locked.total:x.b.total)});
 const q=filter.q.toLowerCase();
 const shown=rows.filter(x=>(!filter.status||x.m.status===filter.status)&&(!q||(x.b.label+' '+x.b.customer+' '+x.m.notes).toLowerCase().includes(q)));
 const follow=rows.filter(x=>x.m.status==='sent'&&[3,7].includes(days(x.m.sentAt)));
 m.innerHTML=`<div class="box"><div style="display:flex;justify-content:space-between"><h2 style="font-size:18px;font-weight:800">Bid log &amp; reports</h2><button id="v3-close">Close</button></div>
 <div><span class="kpi">Bids saved<b>${rows.length}</b></span><span class="kpi">Sent<b>${sent.length}</b></span><span class="kpi">Win rate<b>${winRate.toFixed(0)}%</b></span><span class="kpi">Booked<b>${usd(booked)}</b></span><span class="kpi">Avg won margin<b>${avgGm.toFixed(1)}%</b></span><span class="kpi">Est vs actual cost<b>${cal?(cal.pct>0?'+':'')+cal.pct.toFixed(1)+'% ('+cal.n+' jobs)':'no data'}</b></span></div>
 ${cal&&cal.n>=3&&Math.abs(cal.pct)>=5?`<p style="color:#9a3412;font-weight:700">Your finished jobs ran ${cal.pct>0?'over':'under'} the estimate by ${Math.abs(cal.pct).toFixed(1)}%. ${cal.pct>0?'Raise production days, waste, or rates by about that much.':'You may be padding costs; check crew days and waste.'}</p>`:''}
 ${follow.length?`<p style="color:#9a3412;font-weight:700">Follow up today: ${follow.map(x=>esc(x.b.customer||x.b.label)).join(', ')}</p>`:''}
 <p>Overhead per crew day ($): <input id="v3-oh" type="number" min="0" step="any" value="${getOH()||''}" style="width:90px"> <span>Used for the net-profit figure in the price bar.</span></p>
 <p>Start from template: <select id="v3-tpl"><option value="">Choose…</option>${Object.keys(templates).map(k=>`<option>${esc(k)}</option>`).join('')}</select></p>
 <p><input id="v3-q" placeholder="Search customer, label, notes" value="${esc(filter.q)}"> <select id="v3-fs"><option value="">All statuses</option>${['draft','sent','won','lost','completed'].map(s=>`<option ${filter.status===s?'selected':''}>${s}</option>`).join('')}</select> <button id="v3-csv">Export log CSV</button></p>
 <div style="overflow:auto"><table><tr><th>Date</th><th>Label / customer</th><th>Type</th><th>Total</th><th>GM</th><th>Status</th><th>Details</th></tr>
 ${shown.map(({b,m:mm})=>{let drift='';if(mm.locked){try{const now=calcFor(b.snapshot,b.type).bidTotal;if(Math.abs(now-mm.locked.total)>1)drift=`<br><small style="color:#9a3412">Rates changed: recalculates to ${usd(now)}; sent price stays ${usd(mm.locked.total)}</small>`}catch(e){}}
 const sentTotal=mm.locked?mm.locked.total:b.total;
 return `<tr data-id="${b.id}"><td>${esc(b.date)}</td><td><b>${esc(b.label)}</b><br>${esc(b.customer||'')}</td><td>${b.type==='fdn'?'Foundation':'Slab'}</td><td>${usd(sentTotal)}${mm.locked?'<br><small>🔒 sent '+esc(mm.sentAt)+(mm.locked.v>1?' v'+mm.locked.v:'')+'</small>':''}${drift}</td><td>${b.gmPct.toFixed(1)}%</td>
 <td><select class="v3-status">${['draft','sent','won','lost','completed'].map(s=>`<option ${mm.status===s?'selected':''}>${s}</option>`).join('')}</select>${mm.status==='lost'?`<br><input class="v3-reason" placeholder="Why lost? price / timing / other" value="${esc(mm.reason)}">`:''}</td>
 <td><input class="v3-contact" placeholder="Phone / email" value="${esc(mm.contact)}"><br><textarea class="v3-notes" rows="2" placeholder="Notes, change orders, ticket #s">${esc(mm.notes)}</textarea><br>Actual cost <input class="v3-ac" type="number" style="width:90px" value="${esc(mm.actualCost)}"> Actual revenue <input class="v3-ar" type="number" style="width:90px" value="${esc(mm.actualRevenue)}">${mm.actualCost!==''&&mm.actualRevenue!==''?`<br><small>Profit ${usd(Number(mm.actualRevenue)-Number(mm.actualCost))} (${Number(mm.actualRevenue)>0?((Number(mm.actualRevenue)-Number(mm.actualCost))/Number(mm.actualRevenue)*100).toFixed(1):0}%)</small>`:''}</td></tr>`}).join('')||'<tr><td colspan="7">No bids match. Save bids from the Saved drawer first.</td></tr>'}</table></div>
 <h3 style="font-weight:800">Monthly booked revenue</h3><p>${Object.keys(monthly).sort().map(k=>`${k}: ${usd(monthly[k])}`).join(' &nbsp;|&nbsp; ')||'None yet.'}</p>
 <h3 style="font-weight:800">Lost bid reasons</h3><p>${Object.entries(lostReasons).map(([k,v])=>`${esc(k)}: ${v}`).join(' &nbsp;|&nbsp; ')||'None yet.'}</p></div>`;
 m.querySelector('#v3-close').onclick=()=>m.classList.remove('open');
 m.querySelector('#v3-oh').oninput=e=>{localStorage.setItem(OH_KEY,e.target.value);mountBar()};
 m.querySelector('#v3-tpl').onchange=e=>{if(e.target.value){applyTemplate(e.target.value);m.classList.remove('open')}};
 m.querySelector('#v3-q').oninput=e=>{filter.q=e.target.value;const p=e.target.selectionStart;renderModal();const n=document.getElementById('v3-q');n.focus();n.setSelectionRange(p,p)};
 m.querySelector('#v3-fs').onchange=e=>{filter.status=e.target.value;renderModal()};
 m.querySelector('#v3-csv').onclick=exportCsv;
 m.querySelectorAll('tr[data-id]').forEach(tr=>{
  const b=savedBids.find(x=>String(x.id)===tr.dataset.id),mm=meta(b.id);
  tr.querySelector('.v3-status').onchange=e=>{const ns=e.target.value;
   if(ns==='sent'&&!mm.locked){const r=calcFor(b.snapshot,b.type);mm.locked={total:r.bidTotal,direct:r.totalDirectCost,gm:r.gmPct,v:1,snapshot:clone(b.snapshot)};mm.sentAt=new Date().toISOString().slice(0,10);}
   if(ns==='completed'&&!mm.doneAt)mm.doneAt=new Date().toISOString().slice(0,10);
   mm.status=ns;saveLog();renderModal();};
  const bind=(sel,key)=>{const el=tr.querySelector(sel);if(el)el.onchange=e=>{mm[key]=e.target.value;saveLog();if(key.startsWith('actual'))renderModal();mountBar()}};
  bind('.v3-reason','reason');bind('.v3-contact','contact');bind('.v3-notes','notes');bind('.v3-ac','actualCost');bind('.v3-ar','actualRevenue');
 });
}
function exportCsv(){
 const q=v=>'"'+String(v??'').replace(/"/g,'""')+'"';
 const head=['Date','Label','Customer','Type','Status','Sent date','Sent total','Margin %','Est direct cost','Actual cost','Actual revenue','Lost reason','Contact','Notes'];
 const lines=savedBids.map(b=>{const m=meta(b.id);let est='';try{est=calcFor(b.snapshot,b.type).totalDirectCost.toFixed(2)}catch(e){}
  return [b.date,b.label,b.customer,b.type,m.status,m.sentAt,(m.locked?m.locked.total:b.total).toFixed(2),b.gmPct.toFixed(1),est,m.actualCost,m.actualRevenue,m.reason,m.contact,m.notes].map(q).join(',')});
 const u=URL.createObjectURL(new Blob([[head.map(q).join(','),...lines].join('\n')],{type:'text/csv'}));
 const a=document.createElement('a');a.href=u;a.download='Bid_Log_'+new Date().toISOString().slice(0,10)+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(u),2000);
}

/* ---------- include log in backups / restores ---------- */
const _backup=backupPayload;
backupPayload=function(){return {..._backup(),bidLog,overheadPerCrewDay:getOH()}};
const _restore=restoreBackup;
restoreBackup=function(data){const ok=_restore(data);if(ok&&data.bidLog&&typeof data.bidLog==='object'){bidLog=data.bidLog;saveLog();if(data.overheadPerCrewDay)localStorage.setItem(OH_KEY,data.overheadPerCrewDay);}return ok};

/* ---------- block risky proposals ---------- */
const _open=openProposal;
openProposal=function(){const r=activeResult();const w=warnings(r).filter(x=>!/Past \d+ jobs/.test(x));
 if(w.length&&!confirm('Before you send this proposal:\n\n• '+w.join('\n• ')+'\n\nOpen it anyway?'))return;_open();};

/* ---------- keep bar live ---------- */
const _update=updateAll;
updateAll=function(){const r=_update.apply(this,arguments);try{mountBar()}catch(e){console.warn(e)}return r};
const _renderSaved=renderSavedBidsList;
renderSavedBidsList=function(){_renderSaved();try{const m=document.getElementById('v3-modal');if(m&&m.classList.contains('open'))renderModal()}catch(e){}};
mountBar();
})();
