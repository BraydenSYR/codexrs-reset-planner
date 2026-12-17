// Use the same clock units as the timeline.
function drawPlannerCurve(el,lo,hi,t,span,value,choose,extra=[]){
 const w=el.clientWidth,h=el.clientHeight,dx=w-76,range=hi-lo;if(!range||dx<60)return;
 const times=new Set([lo,hi,t,...extra]);for(let j=0;j<=100;j++)times.add(lo+Math.round(range*j/100));
 const samples=[...times].filter(x=>x>=lo&&x<=hi).sort((a,b)=>a-b).map(x=>[x,value(x)]);
 const max=Math.max(0,...samples.map(a=>a[1])),min=Math.min(0,...samples.map(a=>a[1]));
 const X=x=>60+(x-lo)*dx/range,Y=y=>max===min?h*.55:11+(h-24)*(max-y)/(max-min);
 const label=v=>span(v,v>=86400);
 const line=samples.map(([u,v])=>`${X(u)},${Y(v)}`).join(' ');
 el.innerHTML=`<path d="M60 ${Y(0)}H${w-16}" stroke="#a9cfd080" stroke-dasharray="3 4"/><polyline points="${line}" stroke="var(--m)" stroke-width="2"/><circle cx="${X(t)}" cy="${Y(value(t))}" r="4.5" fill="var(--m)" stroke="white"/><g font-size="10" fill="var(--dim)" stroke="none"><text x="0" y="${Y(max)+3}">${label(max)}</text>${max!==min?`<text x="0" y="${Y(min)+3}">${label(min)}</text>`:''}</g>`;
 el.onclick=e=>choose(Math.round(lo+Math.min(1,Math.max(0,(e.clientX-el.getBoundingClientRect().left-60)/dx))*range));
}
