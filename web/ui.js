(()=>{
'use strict';
const $=id=>document.getElementById(id), P=globalThis.Planner, H=3600, DAY=86400;
const bridge=window.codexProxyPlugin, demo=!!window.plannerDemo, root=document.documentElement;
const esc=v=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const stamp=t=>new Date((t+8*H)*1000).toISOString().slice(0,19),dt=t=>t==null?'未知':stamp(t).slice(5).replace('-','/').replace('T',' '),hm=t=>dt(t).slice(0,11);
const parse=v=>Date.parse(v+'+08:00')/1000;
function span(value,compact=false){
 if(!Number.isFinite(value))return '—';
 const n=Math.round(Math.abs(value)),days=Math.floor(n/DAY),hours=Math.floor(n/H)%24,minutes=Math.floor(n/60)%60;
 const whole=(days?days+'天':'')+(hours?hours+'小时':'');
 const rest=(minutes?minutes+'分':'')+((n<60||(!whole&&n%60))?n%60+'秒':'');
 return (value<0?'−':'')+whole+(compact&&whole?'':rest);
}
const num=(n,u)=>`${n}<i>${u}</i>`,display=t=>`<div>${dt(t).slice(0,2)}<i>月</i>${dt(t).slice(3,5)}<i>日</i> <span>${dt(t).slice(6,11)}<i>${dt(t).slice(11)}</i></span></div>`;
const button=(id,title,c='')=>`<button class="opt ${c}" id="${id}">${title}</button>`;
const field=(name,value)=>`<div class="field"><span>${esc(name)}</span><b>${esc(value)}</b></div>`;
const active=(b,on)=>b.setAttribute('aria-pressed',String(on));
const selector=(id,pairs,current)=>{const el=$(id);el.replaceChildren(...pairs.map(([value,label])=>new Option(label,String(value))));el.value=String(current)};
const err=e=>e instanceof RangeError||e.safe?e.message:'数据暂不可用，请重新读取';
function fail(message){throw Object.assign(new Error(message),{safe:true})}
async function get(path,params={}){
 if(!bridge?.request)fail('请从 CodexRS 管理面板打开插件');
 const r=await bridge.request({method:'GET',path,query:new URLSearchParams(params).toString()});
 const d=JSON.parse(new TextDecoder().decode(r.body));
 if(r.status!==200)fail(d.error||'查询失败');return d;
}
const records=new Map();let accounts=[],id='',generation=0,partial=false,view='plan',railKey='',queue=[],inflight=0;
let current=null;const rec=()=>records.get(id),ruler=$('ruler'),slider=$('slider');
function setup(s){
 const plans=P.solve(s), available=plans.filter(Boolean),best=available.reduce((a,b)=>b.count>a.count||(b.count===a.count&&b.balance>a.balance)?b:a);
 const k=best.times.length||available.find(a=>a.times.length)?.times.length||0;
 return {s,plans,best,k,times:plans[k].times.slice(),i:0,off:!best.times.length,bound:0};
}
const validCards=d=>(d.inventory?.cards||[]).filter(c=>c.status?.toLowerCase()==='available'&&c.expiry>d.asOf);
function build(d){
 const q=d.quota,w=q?.weekly,inv=d.inventory,cards=validCards(d);
 if(!inv)fail('卡片库存未知');if(cards.length>inv.count)fail('库存数量冲突，请重新读取');if(!inv.count)fail('暂无可用重置卡');
 if(!cards.length)fail('没有可确认截止时间的卡');
 if(!d.subscription?.end||d.subscription.end<=d.asOf)fail('缺少有效的本期截止时间');
 if(!w?.reset||w.reset<=d.asOf||w.stale)fail('周重置时间缺失或已过期');
 const known=cards.filter(c=>['codex_rate_limits','full','full_reset'].includes(c.type?.toLowerCase()));
 if(!known.length)fail('卡片覆盖范围待确认，可手动试算');
 const s={start:d.asOf,natural:w.reset,end:d.subscription.end,period:w.period,expiries:known.map(c=>c.expiry).sort((a,b)=>a-b)};
 const state=setup(s);state.partial=known.length!==inv.count;return state;
}
function names(){selector('accounts',accounts.map(a=>{const row=records.get(a.id),inv=row?.data?.inventory;return [a.id,[a.name,a.plan,!a.enabled?'停用':inv?`${inv.count} 张卡`:row?.error||row?.data?'库存未知':''].filter(Boolean).join(' · ')]}),id)}
function pump(){while(inflight<2&&queue.length){const job=queue.shift();if(job.gen!==generation)continue;inflight++;load(job).finally(()=>{inflight--;pump()})}}
function enqueue(key,fresh=false){const row=records.get(key);if(!row||row.pending)return;row.pending=true;const job={key,row,fresh,gen:generation};if(key===id)queue.unshift(job);else queue.push(job);pump()}
async function load({key,row,fresh,gen}){
 try{const d=await get('snapshot',{id:key,fresh:fresh?'1':'0'});if(gen!==generation)return;
 if(d.id!==key||!Number.isSafeInteger(d.asOf))fail('账号信息已变更');row.data=d;row.loaded=Date.now();row.error='';row.problem='';row.state=null;
 try{row.state=build(d)}catch(e){row.problem=err(e)}
 }catch(e){row.error=err(e)}finally{row.pending=false;if(gen===generation){names();if(key===id){current=row.state;railKey='';render()}else if(view==='fleet')fleet()}}
}
async function refresh(){const gen=++generation;queue=[];railKey='';$('refresh').disabled=true;
 try{const result=await get('accounts');if(gen!==generation)return;accounts=result.accounts;partial=result.partial;records.clear();
 if(!accounts.length){id='';current=null;$('accounts').replaceChildren(new Option('无 OpenAI OAuth 账号',''));return showError('暂无可用账号')}
 id=accounts.some(a=>a.id===id)?id:(accounts.find(a=>a.enabled)||accounts[0]).id;
 for(const a of accounts)records.set(a.id,{a,state:null,data:null,problem:a.enabled?'正在读取…':'账号已停用',error:''});
 current=null;view='plan';names();render();if(rec().a.enabled)enqueue(id,true);
 for(const a of accounts)if(a.enabled&&a.id!==id)enqueue(a.id);
 }catch(e){showError(err(e))}finally{$('refresh').disabled=false}}
function choose(key){if(!records.has(key))return;id=key;const row=rec();$('accounts').value=id;current=row.state;view='plan';railKey='';
 if(row.pending){queue.sort((a,b)=>Number(b.key===id)-Number(a.key===id))}
 else if(row.a.enabled&&(!row.data||Date.now()-row.loaded>600000))enqueue(key);
 render()}
function showError(message){$('label').textContent='重置卡规划';$('when').className='msg';$('when').textContent=message;$('numbers').replaceChildren();$('nav').hidden=true;show('empty');$('empty').textContent='请确认宿主连接、账号与插件状态';tint('quiet')}
const themes={mint:['#79f2ce',0,1.06,'#061719','#0c2428','#03151e'],blue:['#89c6ff',52,1.28,'#071328','#0d203a','#040f24'],sun:['#ffcc86',-116,1.42,'#1e120e','#2b1d19','#221218'],rose:['#ff9b99',-174,1.36,'#1d0e19','#301923','#210d1d'],quiet:['#c4c9dd',75,.26,'#11151f','#1d2330','#101627']};
function tint(name,z=0){let [m,h,sat,bg,surf,veil]=themes[name];if(name==='blue')h-=22*z;if(name==='mint')h+=20*(1-z);for(const [k,v] of Object.entries({m,hue:h+'deg',sat,bg,surf,veil}))root.style.setProperty('--'+k,v);document.body.dataset.mood=name}
function rating(plan,st){const max=st.plans[st.k]?.balance||1,z=Math.min(1,plan.balance/max);return [!plan.times.length?'quiet':plan.gain<=0?'rose':plan.balance<Math.min(12*H,max*.4)?'sun':z<.84?'blue':'mint',z]}
function auto(d){const a=d?.automation;if(!a)return '未知';if(!a.enabled)return '关闭';if(a.result==='pending')return '操作待确认';return a.threshold!=null?'按宿主阈值触发':a.next?dt(a.next):`临期提前 ${a.lead} 分钟`}
function lateTime(st){const {s,k,i,times}=st,d=rec().data,slot=s.expiries.length-k+i,expiry=s.expiries[slot];const a=d?.automation;const real=!st.manual&&a?.enabled&&a.threshold==null&&a.next!=null&&slot===0&&a.next>=s.start&&a.next<expiry;return {at:real?a.next:expiry-(a?.threshold==null?a?.lead??10:10)*60,real}}
function limits(st){const {s,k,i,times}=st;return [i?times[i-1]+1:s.start,Math.min(times[i+1]??s.end,s.end,s.expiries[s.expiries.length-k+i])-1]}
const selected=st=>st.off?[]:st.times;
function evalAt(st,t){const times=st.times.slice();times[st.i]=t;return P.evaluate(st.s,times)}
function setTime(v){if(!current?.k||!Number.isFinite(v))return;const st=current,[lo,hi]=limits(st);st.times[st.i]=Math.max(lo,Math.min(hi,Math.round(v)));st.off=false;render()}
function useTimes(times){const st=current;if(times.length){st.k=times.length;st.times=times.slice();st.i=0}st.off=!times.length;railKey='';go('plan')}
function bar(plan){
 let list=plan.segments;if(list.length>25){list=[];for(const seg of plan.segments){let old=list.at(-1);if(old?.kind==='auto'&&seg.kind==='auto')old.end=seg.end;else list.push({...seg})}}
 return '<div class="bar">'+list.map(({start,end,kind})=>{
  const len=end-start,name={base:'当前周期',card:'用卡重置',auto:'自然刷新',extra:'额外重置'}[kind];
  const title=`${name}　${dt(start)} → ${dt(end)}　${span(len)}`;
  return `<button class="${kind}" aria-label="${title}" title="${title}" style="flex:${len} 1 0"><span>${span(len,len>=DAY)}</span></button>`;
 }).join('')+'</div>';
}
// Labels float relative to the whole strip. Neither text nor separators take time-axis space.
function fitBar(el){
 const width=el.clientWidth;if(!width)return;
 const cells=Array.from(el.children,b=>({b,label:b.firstChild,x:b.offsetLeft,w:b.offsetWidth,size:b.firstChild.offsetWidth+8}));
 // Dense multi-card plans put the labels in their own wrapping row.
 if(cells.reduce((sum,c)=>sum+c.size+2,-2)>width){
  el.classList.add('dense');
  const row=document.createElement('div');row.className='durations';
  for(const c of cells){const tag=document.createElement('button');tag.title=c.b.title;tag.textContent=c.label.textContent;tag.className=c.b.className;row.append(tag)}
  el.after(row);return;
 }
 let right=width;
 for(let i=cells.length-1;i>=0;i--){const c=cells[i];c.limit=right-c.size;right=c.limit-2}
 let left=0;
 for(const c of cells){
  const pos=Math.max(left,Math.min(c.limit,c.x+(c.w-c.size)/2));
  const outside=pos<c.x||pos+c.size>c.x+c.w;
  c.label.classList.toggle('floating',outside);
  c.label.style.left=(pos+4)+'px';
  left=pos+c.size+2;
 }
}
function buildRail(st,lo,hi){const range=hi-lo,ratio=t=>(range?100*(t-lo)/range:0)+'%',colors=[];
 const points=Math.max(1,Math.min(300,range,Math.floor(90000/(1+(st.s.end-st.s.start)/st.s.period+st.k))));
 for(let i=0;i<=points;i++)colors.push(themes[rating(evalAt(st,lo+Math.round(range*i/points)),st)[0]][0]);
 $('rail').style.background=`linear-gradient(90deg,${colors.join(',')})`;
 let ticks='',days='';const n=range?Math.min(range,Math.max(1,Math.min(9,range>=DAY?Math.floor(range/DAY):9,Math.floor(ruler.clientWidth/(range<DAY?83:68))))):0;
 for(let j=0;j<=n*6;j++){const fraction=n?j/(n*6):0,t=lo+Math.round(range*fraction);ticks+=`<i class="${j%6?'':'major'}" style="left:${fraction*100}%"></i>`;if(!(j%6))days+=`<button data-t="${t}" title="${dt(t)}" style="left:${fraction*100}%">${range<600?dt(t).slice(6):range<DAY?dt(t).slice(6,11):dt(t).slice(0,5)}</button>`}
 $('days').innerHTML=days;$('ticks').innerHTML=ticks;const marker=st.plans[st.k]?.times[st.i];$('marker').hidden=marker==null||marker<lo||marker>hi;ruler.style.setProperty('--best',ratio(marker));
}
function planPage(st,a){const {s,times,k,i,off}=st,t=times[i],[lo,hi]=limits(st),range=hi-lo,ratio=range?(t-lo)/range:0;
 const key=[id,lo,hi,ruler.clientWidth,i,k,...times.map((v,j)=>j===i?'':v)].join(':');
 if(key!==railKey){selector('howmany',st.plans.filter(p=>p?.times.length).map(p=>[p.times.length,`用 ${p.times.length} 张`]),k);selector('which',times.map((_,j)=>[j,`第 ${j+1} 张`]),i);$('howmany').hidden=s.expiries.length<2;$('which').hidden=k<2;$('early').hidden=k>1;buildRail(st,lo,hi);railKey=key}
 const late=lateTime(st);$('late').title=late.real?'宿主计划 '+dt(late.at):'临期估算 '+dt(late.at);$('late').disabled=late.at<lo||late.at>hi;
 for(const [b,on] of Object.entries({early:!off&&t===lo,best:!off&&st.plans[k]?.times.every((v,j)=>v===times[j]),late:!off&&t===late.at,none:off}))active($(b),on);
 ruler.classList.toggle('off',off);ruler.style.setProperty('--pos',ratio*100+'%');const w=ruler.clientWidth,x=w*ratio;ruler.style.setProperty('--shift',x-Math.max(51,Math.min(w-51,x))+'px');$('bubble').textContent=hm(t);slider.max=range;slider.disabled=range===0;slider.value=t-lo;slider.setAttribute('aria-valuetext',off?'不用卡':dt(t));
 $('minus').disabled=off||t<=lo;$('plus').disabled=off||t>=hi;$('strip').innerHTML=bar(a);fitBar($('strip').firstChild);
 const next=a.segments.find(seg=>seg.start>(off?s.start:t)),before=a.segments.find(seg=>seg.end===t);
 const gap=before?t-before.start:0;
 const upcoming=next?({card:'下张卡 ',auto:'下次自然刷新 ',extra:'额外重置 '}[next.kind]+hm(next.start)):'本期不再刷新';
 $('note').textContent=off?upcoming:a.skipped.includes(t)?`恰逢${s.resets?.includes(t)?'额外重置':'自然刷新'}，不消耗这张卡`:`用卡前 ${span(gap,gap>=DAY)} · ${upcoming}`;
}
function facts(){const row=rec(),d=row?.data,inv=d?.inventory,sub=d?.subscription,q=d?.quota;
 const quota=w=>w?`${dt(w.reset)}${w.stale?'（旧）':''}`:'未知';
 $('facts').innerHTML=(d?`<div class="grid">${field('套餐',d.plan||'未知')}${field('本期截止',dt(sub?.end))}${field('自动续费',sub?.renew==null?'未知':sub.renew?'是':'否')}${field('原生自动用卡',auto(d))}${field('周重置',quota(q?.weekly))}${field('5 小时重置',quota(q?.short))}${field('观测时间',dt(q?.observed))}${field('库存查询',dt(inv?.observed))}</div>
 <div class="list small">${inv?inv.cards.map(c=>field(`${c.status==='available'?'可用':c.status||'未知'} · ${c.type||'覆盖待确认'}`,`截止 ${dt(c.expiry)}`)).join('')||'无卡片明细':'库存未知'}${(d.issues||[]).map(m=>`<p class="warn">${esc(m)}</p>`).join('')}</div>`:`<p>${esc(row?.error||row?.problem)}</p>`)+`<div class="actions">${button('manual','手动试算')}${current?button('export','脱敏复算数据'):''}${current?.manual?button('restore','恢复账号数据'):''}</div>`;
 $('manual').disabled=!!row?.pending;$('manual').onclick=()=>go('scenario');if($('export'))$('export').onclick=()=>go('transfer');if($('restore'))$('restore').onclick=()=>{try{row.state=build(row.data)}catch(e){row.state=null;row.problem=err(e)}current=row.state;railKey='';go('plan')};
}
function fleet(){const sorted=[...accounts].sort((a,b)=>{const first=a=>records.get(a.id)?.state?.s.expiries[0]??Infinity;return first(a)-first(b)});
 $('fleet').innerHTML=`<div class="row"><h2>账号总览</h2><small>${partial?'列表不完整 · ':''}${accounts.length} 个账号</small></div><div class="list">${sorted.map(a=>{const r=records.get(a.id),d=r.data,s=r.state;return `<button class="pool-item" data-account="${esc(a.id)}"><span>${esc(a.name)}</span><span>${!a.enabled?'停用':r.pending?'读取中':d?.inventory?d.inventory.count+' 张':'未知'}</span><span>${s?hm(s.s.expiries[0])+' 到期':r.error?'读取失败':'—'}</span><span>${s?'+'+s.best.gain+' 次':'—'}</span></button>`}).join('')}</div>`;
 $('fleet').onclick=e=>{const b=e.target.closest('[data-account]');if(b)choose(b.dataset.account)};
}
function resetPage(st,editing=null){
 const {s}=st,times=s.resets||[],lo=s.start+1,hi=s.end-1;
 const panel=$('resets'),full=t=>stamp(t).replace('T',' ');
 panel.innerHTML=`<div class="row"><h2>额外重置 · 北京时间</h2><small>仅当前账号试算 · ${times.length}/32</small></div>
 <p class="small muted">不耗卡，假设周周期从此刻重新开始。同秒只算一次。修改后按推荐重新排卡，重新读取后清空。</p>
 <div class="row" id="resetForm"><input type="datetime-local" id="resetAt" aria-label="额外重置时间（北京时间）" step="1" min="${stamp(lo)}" max="${stamp(hi)}" value="${editing===null?'':stamp(editing)}">${button('saveReset',editing===null?'插入重置':'保存修改','primary')}${editing===null?'':button('cancelEdit','取消')}</div>
 <div class="small muted" id="resetHint" role="status">${full(lo)} 至 ${full(hi)}</div>
 <div class="list">${times.map(t=>`<div class="row resetItem"><span>${full(t)}</span><div><button data-edit="${t}">修改</button><button data-remove="${t}">删除</button></div></div>`).join('')}</div>
 <div class="row"><small>不用卡 ${st.plans[0].count} 次 · 推荐 ${st.best.count} 次</small>${button('seePlan','查看模拟')}</div>`;
 function apply(resets){
  try{
   const updated={...s};
   if(resets.length)updated.resets=resets.sort((a,b)=>a-b);else delete updated.resets;
   const next=setup(updated);
   next.manual=st.manual;next.partial=st.partial;next.bound=st.bound;
   current=rec().state=next;railKey='';render();
  }catch(e){$('resetHint').textContent=err(e);$('resetHint').className='small warn'}
 }
 $('saveReset').disabled=editing===null&&times.length>=32;
 $('saveReset').onclick=()=>{
  const t=parse($('resetAt').value);
  if(!$('resetAt').validity.valid||!Number.isSafeInteger(t)||t<lo||t>hi){$('resetHint').className='small warn';$('resetHint').textContent=`请选择 ${full(lo)} 至 ${full(hi)} 之间的整秒`;return}
  apply([...times.filter(x=>x!==editing),t]);
 };
 if($('cancelEdit'))$('cancelEdit').onclick=()=>resetPage(st);
 panel.querySelector('.list').onclick=e=>{
  const {edit,remove}=e.target.dataset;
  if(edit){resetPage(st,+edit);$('resetAt').focus()}
  if(remove)apply(times.filter(t=>t!==+remove));
 };
 $('seePlan').onclick=()=>go('plan');
}
function compare(st,a){const {s,plans}=st,d=rec().data,autoPlan=d?.automation,win=P.windows(s),lateAt=autoPlan?.enabled?autoPlan.next:s.expiries[0]-(autoPlan?.lead??10)*60;
 const late=lateAt>=s.start&&lateAt<Math.min(s.end,s.expiries[0])?P.evaluate(s,[lateAt]):null;
 const line=(title,p)=>`<div class="line"><span>${title}</span>${bar(p)}<span>${p.count} 次</span></div>`;
 $('compare').innerHTML=`<div class="row small"><span>${dt(s.start).slice(0,11)}</span><small>自然刷新 / 用卡重置${s.resets?.length?' / <b class="extraKey">额外重置</b>':''}</small><span>${hm(s.end)}</span></div><div class="list">${line('不用卡',plans[0])}${late&&!st.manual?line(autoPlan?.enabled?'原生计划':'临期假设',late):''}${a.times.length?line('当前模拟',a):''}${plans.length>2?plans.slice(1).map((p,i)=>p?line(`${i+1} 张均衡`,p):'').join(''):''}</div><div id="event" class="small accent">${a.times.length?`用卡：${a.times.map(dt).join('、')}`:s.resets?.length?'不用卡，含额外重置':'按自然周期刷新'}</div><small>${late&&!st.manual?(autoPlan?.enabled?'原生计划 ':'临期假设 ')+dt(lateAt):'原生计划：'+esc(auto(d))}${win.length?`　单卡多刷最晚 ${dt(win.at(-1).end)}`:''}</small>`;
 $('compare').querySelectorAll('.bar').forEach(fitBar);
 $('compare').onclick=e=>explainSegment(e,'event');
}
function adjust(st){const [lo,hi]=limits(st),t=st.times[st.i],wins=P.windows(st.s,st.bound*H);
 $('adjust').innerHTML=`<div class="row"><label for="pick">${st.k>1?'第 '+(st.i+1)+' 张 · ':''}北京时间</label><input id="pick" step="1" value="${stamp(t)}" type="datetime-local" min="${stamp(lo)}" max="${stamp(hi)}"></div>
 <div class="row small">单卡增刷 · ${st.s.resets?.length?'最短段':'两段'}至少保留<div class="seg">${[0,24,36].map(n=>`<button class="opt" data-hours="${n}" aria-pressed="${st.bound===n}">${n?span(n*H):'不限'}</button>`).join('')}</div></div>
 ${st.k===1?'<svg id="balanceCurve" class="curve" aria-label="单卡增刷时的最短段时长"></svg>':''}<div class="range list">${wins.length?wins.map(w=>`${dt(w.start)} – ${dt(w.end)}`).join('\n'):'无符合条件的时段'}</div><div id="rangeErr" class="warn small"></div><div class="actions">${button('back','返回')}${button('usePick','查看模拟','primary')}</div>`;
 if($('balanceCurve'))drawPlannerCurve($('balanceCurve'),lo,hi,t,span,v=>{const a=evalAt(st,v);return a.gain>0?a.balance:0},v=>{$('pick').value=stamp(v)},[...wins.flatMap(z=>[z.start,z.end]),st.plans[1].times[0]]);
 $('adjust').onclick=e=>{const v=e.target.dataset.hours;if(v!==undefined){const time=$('pick').value;st.bound=+v;adjust(st);$('pick').value=time}};
 $('back').onclick=()=>go('plan');$('usePick').onclick=()=>{let val=parse($('pick').value);if(!Number.isInteger(val)||val<lo||val>hi){$('rangeErr').textContent=`请选择 ${dt(lo)} 至 ${dt(hi)}`;return}view='plan';setTime(val)};
}
function scenario(){const d=rec().data,src=current?.s,at=src?.start??d?.asOf??Math.floor(Date.now()/1000);
 const input=(key,title,v)=>`<label>${title}<input type="datetime-local" step="1" id="${key}" value="${v?stamp(v):''}"></label>`;
 $('scenario').innerHTML=`<div class="grid">${input('start','模拟起点',at)}${input('natural','周刷新',src?.natural??d?.quota?.weekly?.reset)}${input('expiry','单卡截止',src?.expiries[0]??validCards(d||{})[0]?.expiry)}${input('end','本期结束',src?.end??d?.subscription?.end)}</div><div class="row"><small>仅当前页面 · 单张周卡${src?.resets?.length?' · 保留额外重置':''}</small></div><div id="scenarioError" class="warn small"></div><div class="actions">${button('cancel','取消')}${button('simulate','试算','primary')}</div>`;
 $('cancel').onclick=()=>go('facts');$('simulate').onclick=()=>{try{const [start,natural,expiry,end]=['start','natural','expiry','end'].map(k=>parse($(k).value));if(!(expiry>start))fail('卡片截止须晚于起点');if(!(start>0&&natural>=start&&end>start&&end-start<=366*DAY&&natural<=253402200000&&expiry<=253402200000))fail('请核对日期，模拟跨度最长 366 天');const st=setup({start,natural,end,period:604800,expiries:[expiry],...(src?.resets?.length?{resets:src.resets}:{})});st.manual=true;rec().state=current=st;railKey='';go('plan')}catch(e){$('scenarioError').textContent=err(e)}};
}
function transfer(st){const {s}=st;const data={format:s.resets?.length?'planner-2':'planner-1',utcOffset:480,scenario:s,times:selected(st)};
 $('transfer').innerHTML=`<h2>复算数据</h2><textarea id="payload" aria-label="脱敏情景 JSON" rows="5"></textarea><div class="row"><small>仅含时间和周期，不含账号标识。</small><div class="actions">${button('copy','选中复制')}${button('import','导入试算')}</div></div><div id="importerr" class="warn small"></div>`;
 $('payload').value=JSON.stringify(data);$('copy').onclick=()=>{$('payload').select();try{if(document.execCommand('copy'))$('copy').textContent='已复制'}catch{}};
 $('import').onclick=()=>{try{const raw=$('payload').value;if(raw.length>64000)fail('数据过长');const v=JSON.parse(raw);if(!['planner-1','planner-2'].includes(v.format))fail('格式不匹配');const {start,natural,end,period,expiries,resets}=v.scenario;
 if(![start,natural,end,...expiries].every(n=>Number.isSafeInteger(n)&&n>0&&n<253402200000)||!expiries.length||expiries.some(e=>e<=start)||period<3600||end-start>366*DAY)fail('无效时间或跨度');
 const ss={start,natural,end,period,expiries:expiries.sort((a,b)=>a-b)};if(v.format==='planner-2'){
  if(!Array.isArray(resets)||!resets.length||resets.length>32)fail('额外重置须为 1 至 32 个时间点');
  ss.resets=resets.sort((a,b)=>a-b);
 }
 const next=setup(ss);P.evaluate(ss,v.times);
 if(!next.plans[v.times.length]||v.times.some((t,i)=>t>=ss.expiries[ss.expiries.length-v.times.length+i]))fail('请核对用卡张数和截止时间');
 next.manual=true;current=rec().state=next;useTimes(v.times)}catch(e){$('importerr').textContent=e instanceof SyntaxError?'JSON 格式有误':err(e)}};
}
function show(name){$('app').classList.toggle('detail',!['plan','empty'].includes(name));for(const item of $('panel').children)item.hidden=item.id!==name}
function go(name){view=name;render()}
function render(){const row=rec(),st=current;if(!row)return;const d=row.data;
 $('nav').hidden=false;for(const b of $('nav').children){const key=b.dataset.view;b.disabled=!st&&['compare','resets'].includes(key);if(key==='resets')b.textContent='额外重置'+(st?.s.resets?.length?' · '+st.s.resets.length:'');active(b,key===view||view==='adjust'&&key==='plan'||['scenario','transfer'].includes(view)&&key==='facts')}
 $('clock').textContent=(demo?'演示 · ':'')+'北京时间';$('when').className='msg';$('numbers').replaceChildren();
 try{
 if(view==='fleet'){$('label').textContent='按本期最早卡片截止排序';$('when').textContent='按账号查看';show(view);fleet();return}
 if(!st||!st.k){tint('quiet');$('label').textContent=row.a.name;$('when').textContent=row.error||row.problem||(row.pending?'正在读取…':'本期没有可用时刻');
 if(st&&view==='resets'){show(view);resetPage(st);return}if(view==='scenario'){show(view);scenario();return}if(view==='facts'){show(view);facts();return}show('empty');$('empty').innerHTML=`<p>${d?.quota?.weekly?.reset?'周刷新 '+dt(d.quota.weekly.reset):esc(d?.issues?.[0]||'')}</p><div class="actions">${row.pending?'':button('try','手动试算')}${!row.a.enabled&&!d&&!row.pending?button('readDisabled','读取停用账号'):''}</div>`;
 if($('try'))$('try').onclick=()=>go('scenario');if($('readDisabled'))$('readDisabled').onclick=()=>{enqueue(id);render()};return}
 const a=P.evaluate(st.s,selected(st)),t=st.times[st.i],recommended=st.plans[st.k]?.times.every((x,j)=>x===st.times[j]);tint(...rating(a,st));
 let tag=st.off?(st.s.resets?.length?'含额外重置':'自然周期'):a.skipped.includes(t)?(st.s.resets?.includes(t)?'恰逢额外重置':'恰逢自然刷新'):recommended?'均衡用卡时间':!a.gain?'刷新次数不变':'模拟用卡时间';
 if(st.k>1&&!st.off)tag+=' · 第 '+(st.i+1)+' 张';if(!st.off&&a.gain>0&&a.balance<3600)tag='可多刷，短段仅 '+span(a.balance);if(st.manual)tag+=' · 手动试算';else if(st.partial)tag+=' · 仅已确认卡';else if(d?.automation?.result==='pending')tag+=' · 原生操作待确认';else if(d?.automation?.enabled)tag+=' · 自动用卡已开';
 if(!demo&&!st.manual&&d&&(Date.now()-row.loaded>600000||d.asOf+Math.floor((Date.now()-row.loaded)/1000)>=Math.min(st.s.natural,st.s.resets?.[0]??Infinity,st.s.end,st.s.expiries[0],st.off?Infinity:t)))tag='旧快照，请重新读取 · '+tag;
 if(row.pending)tag='更新中 · '+tag;else if(row.error)tag='读取失败 · 旧快照';$('label').textContent=tag;$('label').title=tag;$('when').className='';$('when').innerHTML=st.off?'不用卡':display(t);
 $('numbers').innerHTML=`<div><small>相比不用卡</small><b class="accent">${num((a.gain>0?'+':'')+a.gain,'次')}</b></div><div><small>本期刷新</small><b>${num(a.count,'次')}</b></div><div><small>最后一轮</small><b>${span(a.tail,a.tail>=DAY).replace(/天|小时|分|秒/g,'<i>$&</i>')}</b></div>`;
 show(view);switch(view){case 'plan':planPage(st,a);break;case 'facts':facts();break;case 'compare':compare(st,a);break;case 'resets':resetPage(st);break;case 'adjust':adjust(st);break;case 'scenario':scenario();break;case 'transfer':transfer(st);break}
 }catch(e){show('empty');$('empty').textContent=err(e)}
}
$('accounts').onchange=e=>choose(e.target.value);$('pool').onclick=()=>go(view==='fleet'?'plan':'fleet');$('refresh').onclick=refresh;
$('nav').onclick=e=>{if(e.target.dataset.view)go(e.target.dataset.view)};
$('howmany').onchange=e=>useTimes(current.plans[+e.target.value].times);$('which').onchange=e=>{current.i=+e.target.value;current.off=false;render()};
$('best').onclick=()=>useTimes(current.plans[current.k].times);$('early').onclick=()=>setTime(limits(current)[0]);$('late').onclick=()=>setTime(lateTime(current).at);$('none').onclick=()=>{current.off=true;render()};$('precise').onclick=()=>go('adjust');
const step=v=>setTime(current.times[current.i]+v);$('plus').onclick=()=>step(H);$('minus').onclick=()=>step(-H);
$('days').onclick=e=>{if(e.target.dataset.t)setTime(+e.target.dataset.t)};$('strip').onclick=e=>explainSegment(e,'note');
function explainSegment(e,id){const b=e.target.closest('.bar button,.durations button');if(b)$(id).textContent=b.title}
slider.oninput=()=>setTime(limits(current)[0]+Number(slider.value));slider.onpointerdown=()=>{if(current.off)setTime(current.times[current.i]);ruler.classList.add('drag');root.style.setProperty('--pace','.12s')};
function release(){ruler.classList.remove('drag');root.style.removeProperty('--pace')}
window.addEventListener('pointerup',release);window.addEventListener('pointercancel',release);
slider.onkeydown=e=>{const d={ArrowRight:e.shiftKey?1:60,ArrowLeft:e.shiftKey?-1:-60,ArrowUp:H,ArrowDown:-H,PageUp:DAY,PageDown:-DAY}[e.key];if(d!=null){e.preventDefault();step(d)}};
setInterval(()=>{if(!document.hidden&&current&&!current.manual&&view==='plan'&&!demo&&!ruler.classList.contains('drag'))render()},60000);
function size(){const h=parseFloat(getComputedStyle(root).getPropertyValue('--plugin-viewport-height'))||window.innerHeight;root.classList.toggle('tight',h<480||innerWidth<=660&&h<545);if((!bridge||demo)&&root.style.getPropertyValue('--vh')!==innerHeight+'px')root.style.setProperty('--vh',innerHeight+'px')}
size();new MutationObserver(size).observe(root,{attributes:true,attributeFilter:['style']});
window.addEventListener('resize',()=>{size();if(view==='plan'&&current?.k){railKey='';render()}else if(view==='compare')render()});
refresh();
})();
