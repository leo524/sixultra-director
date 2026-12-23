// The aperture and its moving source share the same frame grid and cosine ease.
function aperture(canvas, spec, frame) {
  const {box, mode, paper, radius, soft, envelope}=spec;
  let amount=envelope[0][1];
  for(let j=1;j<envelope.length;j++){
    const [a,u]=envelope[j-1], [b,v]=envelope[j];
    if(frame<b){amount=u+(v-u)*(.5-.5*Math.cos(Math.PI*(frame-a)/(b-a)));break}
    amount=v;
  }
  if(amount<=0 && !spec.originBox)return;
  const W=canvas.width,H=canvas.height, ctx=canvas.getContext('2d');
  const origin=spec.originBox||[0,0,1,1];
  const [x,y,w,h]=box.map((v,i)=>(origin[i]+(v-origin[i])*amount)*(i%2?H:W));
  ctx.save();ctx.resetTransform();ctx.globalAlpha=1;
  if(mode==='inset'||mode==='stack'){
    ctx.globalCompositeOperation='destination-out';ctx.fillStyle='black';
    ctx.beginPath();ctx.roundRect(x,y,w,h,amount*radius*Math.min(w,h));ctx.fill();
  }else{
    ctx.globalCompositeOperation='destination-over';
    const sides=[[x,0,1,0],[0,y,0,1],[x+w,0,-1,0],[0,y+h,0,-1]];
    for(let j=0;j<4;j++){
      const [a,b,dx,dy]=sides[j], size=amount*soft[j]*(j%2?H:W);
      if(!size)continue;
      const edge=ctx.createLinearGradient(a,b,a+dx*size,b+dy*size);
      for(let k=0;k<=12;k++)edge.addColorStop(k/12,paper+Math.round(127.5*(1+Math.cos(Math.PI*k/12))).toString(16).padStart(2,'0'));
      ctx.fillStyle=edge;ctx.fillRect(0,0,W,H);
    }
  }
  ctx.restore();
}
module.exports=aperture;
if(require.main===module){
  const {chromium}=require('playwright')
  ;(async()=>{
    const {spec,width,height,items}=JSON.parse(require('fs').readFileSync(0,'utf8'));
    const browser=await chromium.launch();
    try{
      const page=await browser.newPage();
      await page.addScriptTag({content:aperture.toString()});
      for(const [i,out] of items){
        const base=await page.evaluate(({spec,width,height,i})=>{
          const el=document.createElement('canvas');el.width=width;el.height=height;
          if(spec.mode==='inset'||spec.mode==='stack'){let g=el.getContext('2d');g.fillStyle=spec.paper;g.fillRect(0,0,width,height)}
          aperture(el,spec,i);return el.toDataURL().split(',')[1]
        },{spec,width,height,i});
        require('fs').writeFileSync(out,Buffer.from(base,'base64'));
      }
    }finally{await browser.close()}
  })()
}
