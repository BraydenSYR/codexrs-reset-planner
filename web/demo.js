// Offline preview only. This file is excluded from the installed artifact.
(()=>{
const day=86400,start=Date.parse('2030-06-01T00:00:00+08:00')/1000;
const N=start+5*day,C=start+9.5*day,E=start+16*day,P=7*day;
const accounts=['主力','开发','备用','归档'].map((name,i)=>({id:'acct_demo'+i,name,plan:i<2?'Pro':'Plus',enabled:true}));
window.plannerDemo=true;
window.codexProxyPlugin={request:async({path,query})=>{
 const id=new URLSearchParams(query).get('id'),i=accounts.findIndex(a=>a.id===id);
 const cards=[C,start+12*day].slice(0,[1,2,0,0][i]).map(expiry=>({expiry,type:'codex_rate_limits',status:'available'}));
 const data=path==='accounts'?{accounts,partial:false}:{id,plan:accounts[i].plan,asOf:start,subscription:{start:E-31*86400,end:E,renew:false,observed:start},inventory:i===3?null:{cards,count:cards.length,observed:start},quota:{observed:start,weekly:{period:P,reset:N,stale:false},short:i===1?{period:18000,reset:start+3600,stale:false}:null},automation:{enabled:i===1,lead:10,threshold:null,next:i===1?C-600:null,result:null},issues:i===3?['库存读取失败']:[]};
 return {status:200,body:new TextEncoder().encode(JSON.stringify(data)).buffer};
}};
})();
