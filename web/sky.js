// Draw the night sky in local coordinates, preserving the horizon across screen widths.
(() => {
const view=document.querySelector('#sky'), ctx=view.getContext('2d');
let seed;
function rand(){seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296}
const twopi=Math.PI*2;
function draw(){
 seed=17;
 let w=view.clientWidth,h=view.clientHeight,scale=Math.min(devicePixelRatio||1,2);
 if(!w||!h)return;
 view.width=Math.floor(w*scale);view.height=Math.floor(h*scale);
 ctx.setTransform(scale,0,0,scale,0,0);
 const g=ctx, horizon=Math.round(h*.655), mobile=w<720, mx=w*(mobile?.817:.749),my=h*(mobile?.31:.327), R=mobile?22:36;
 function gradient(y0,y1,stops){
 const l=g.createLinearGradient(0,y0,0,y1);for(const [t,c] of stops)l.addColorStop(t,c);return l;
 }
 function glow(x,y,rx,ry,color){
 g.save();g.translate(x,y);g.scale(rx,ry);let a=g.createRadialGradient(0,0,0,0,0,1);
 a.addColorStop(0,color);a.addColorStop(1,'rgba(0,0,0,0)');g.fillStyle=a;g.fillRect(-1,-1,2,2);g.restore()
 }
 g.fillStyle=gradient(0,horizon,[[0,'#030d1c'],[.3,'#09223a'],[.64,'#135065'],[.92,'#63dec1'],[1,'#b6f5cc']]);g.fillRect(0,0,w,h);
 g.globalCompositeOperation='screen';
 glow(mx,horizon*.83,w*.41,horizon*.66,'#60ae93');
 // Fine luminous curtains follow different arcs over the ranges.
 for(let layer=0;layer<3;layer++){
 let z=0;
 for(let x=0;x<w;x+=.7){
 let u=x/w;
 z=z*.93+(rand()-.5)*.22;
 let edge=layer===0?.43+.20*Math.sin(u*8-3.6)+.031*Math.sin(u*22)+.038*Math.cos(u*15):layer===1?.58+.20*Math.sin(u*9.6-3)+.06*Math.sin(u*18):.29+.10*Math.sin(u*11)+.09*Math.cos(u*18);
 edge=(edge+.028*Math.cos(37*u+layer))*horizon;
 let power=layer===0?.63:layer===1?.4:.18;
 let fade=(.53+.34*Math.sin(u*21+layer*4)+.12*Math.cos(u*51));
 let len=95+100*fade+z*48;
 let col=layer===1?'65,255,215':layer===2?'89,152,239':'44,252,165';
 g.globalAlpha=Math.min(1,Math.max(0,(fade+z*.5)*power));
 const curtain=gradient(edge-len,edge+55,[[0,'rgba('+col+',0)'],[.56,'rgba('+col+',.22)'],[.81,'rgba('+col+',.66)'],[.88,'rgba('+col+',.47)'],[1,'rgba('+col+',0)']]);
 g.fillStyle=curtain;g.fillRect(x,edge-len,1.3,len+55);
 }
 }
 g.globalAlpha=1;
 for(let i=0;i<w*.65;i++){
 const x=rand()*w,y=rand()*horizon*.87,r=.18+Math.pow(rand(),5)*.94;
 g.fillStyle='rgba(226,255,254,'+(.29+rand()*.68)+')';g.beginPath();g.arc(x,y,r,0,twopi);g.fill();
 if(r>.96)glow(x,y,4.5,4.5,'#72bdc8');
 }
 glow(mx,my,R*3.7,R*3.7,'#66baab');glow(mx,my,R*1.63,R*1.63,'#ceffda');
 g.globalCompositeOperation='source-over';g.save();
 g.beginPath();g.arc(mx,my,R,0,twopi);g.clip();g.fillStyle=gradient(my-R,my+R,[[0,'#fffef0'],[1,'#cbf9e4']]);g.fillRect(mx-R,my-R,R*2,R*2);
 for(let i=0;i<190;i++)glow(mx+(rand()-.5)*R*2,my+(rand()-.5)*R*2,R*rand()*.25,R*rand()*.23,'#79bfbb19');
 g.restore();
 // Midpoint displacement gives the peaks a finely broken silhouette.
 function terrain(points,amp){
 let heights=[];
 function seg(x,y,b,c,a){
 if(b-x<=1){heights[x]=y;heights[b]=c;return}
 let mid=(x+b)>>1,j=(y+c)/2+(rand()-.5)*a;
 seg(x,y,mid,j,a*.62);seg(mid,j,b,c,a*.62)
 }
 for(let j=1;j<points.length;j++){
 let [x,y]=points[j-1],[b,c]=points[j];
 seg(Math.round(w*x),horizon-y,Math.round(w*b),horizon-c,amp)
 }return heights
 }
 function pine(x,y,s,col){
 g.fillStyle=col;g.beginPath();g.moveTo(x,y-s);
 for(let dir of [1,-1]){
 for(let i=0;i<9;i++){let f=(dir===1?i:8-i)/9;
 let width=s*(.02+.165*f)*(.62+rand()*.47);
 g.lineTo(x+dir*width*(dir===1?.33:1),y-s*(1-f)+s*(dir===1?0:.15));
 g.lineTo(x+dir*width*(dir===1?1:.33),y-s*(1-f)+s*(dir===1?.15:0))
 }g.lineTo(x,dir===1?y:y-s)
 }
 g.fill()
 }
 function range(pts,amp,top,bottom,trees=0,snow=0){
 const arr=terrain(pts,amp);
 g.fillStyle=gradient(horizon-120,horizon,[[0,top],[1,bottom]]);
 g.beginPath();g.moveTo(0,horizon);
 for(let x=0;x<=w;x++)g.lineTo(x,arr[x]);g.lineTo(w,horizon);g.fill();
 if(snow){
 for(let x=0;x<w;x++){
 let side=arr[x]-arr[Math.max(0,x-9)],d=(x<mx?-1:1);
 if(side*d>1)continue;
 let cap=Math.max(0,(horizon-arr[x]-27))*(.14+rand()*.53);
 for(let y=0;y<cap;y+=1+rand()*2){
 g.fillStyle='rgba(159,232,223,'+snow*(1-y/cap)*rand()+')';g.fillRect(x+d*y*.72,arr[x]+y,1+rand()*2,1.2)
 }
 }
 }
 if(trees)for(let x=0;x<w;x+=.52+rand()*1.35)pine(x,arr[x]+1,trees*(.12+.88*rand()**2)*Math.min(1,(horizon-arr[x])/28),top)
 }
 range([[0,101],[.3,68],[.45,100],[.54,64],[.62,87],[.685,41],[.72,58],[.775,33],[.82,74],[.867,57],[.96,123],[1,92]],22,'#1a4b5e','#72b8b0',0,.74);
 range([[0,73],[.32,64],[.465,133],[.51,91],[.56,112],[.595,64],[.61,71],[.7,22],[.745,11],[.785,20],[.875,84],[.892,72],[.945,132],[1,87]],18,'#0c2c41','#397785',0,.59);
 range([[0,160],[.32,95],[.42,114],[.548,45],[.59,48],[.64,21],[.719,6],[.781,4],[.886,47],[.935,57],[1,103]],14,'#0b2b3c','#1e515d',8);
 range([[0,163],[.24,114],[.423,80],[.53,28],[.585,23],[.61,10],[.68,1],[.75,0],[.825,3],[.937,38],[1,60]],9,'#081e2c','#0b303b',18);
 range([[0,88],[.31,50],[.39,65],[.45,45],[.49,24],[.53,18],[.58,5],[.628,0],[.84,0],[.91,14],[.946,28],[1,46]],6,'#04151f','#061b23',34);
 // Mirror the mountain line and break up the reflection with ripples.
 for(let y=0;y<h-horizon;y++){
 let r=y/(h-horizon),dx=(rand()-.5)*(2+60*r);
 g.drawImage(view,0,Math.floor((horizon-1-y*.87)*scale),view.width,Math.ceil(scale),dx,horizon+y,w,1.12)
 }
 g.fillStyle=gradient(horizon,h,[[0,'#0b34464a'],[.45,'#07303a99'],[1,'#031016']]);g.fillRect(0,horizon,w,h-horizon);
 g.globalCompositeOperation='screen';
 glow(mx,horizon+49,31,125,'#9cdebd81');
 for(let i=0;i<w*2;i++){
 let v=rand(),y=horizon+v*(h-horizon),bright=i<w*.56;
 let x=bright?mx+(rand()+rand()+rand()-1.5)*(19+v*103):rand()*w;
 g.fillStyle='rgba(180,255,223,'+rand()*(bright?.69:.14)*(1-v)+')';
 g.fillRect(x,y,rand()*(3+v*42),.3+rand()*1.18)
 }
 g.globalCompositeOperation='source-over';
 for(let side of [0,1]){
 for(let i=0;i<120;i++){
 let a=rand(),x=side?w-a*w*.105:a*w*.37;
 pine(x,horizon+59-a*51,(1-a)*rand()*(mobile?110:203)+5,'#03121c')
 }
 }
}
let token;
new ResizeObserver(()=>{cancelAnimationFrame(token);token=requestAnimationFrame(draw)}).observe(view);
draw();
})();
