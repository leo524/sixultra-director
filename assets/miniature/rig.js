/* Time-addressable motion primitives for SixUltra shots. World units are up to the artist. */
(function (host) {
  "use strict";
  const clamp = x => Math.max(0, Math.min(1, x));
  function phase(t, a, b) {
    if (!(b > a)) throw new Error("动作结束时间必须晚于开始时间");
    const u = clamp((t-a)/(b-a));
    return u*u*(3-2*u);
  }
  // A two-link planar arm. Endpoint is projected onto the reachable annulus.
  function joint(x, y, upper, lower, bend=1) {
    if (!(upper>0 && lower>0)) throw new Error("机械臂长度必须为正");
    const d = Math.max(1e-8, Math.abs(upper-lower), Math.min(upper+lower, Math.hypot(x,y)));
    const v = Math.atan2(y,x), ex=d*Math.cos(v), ey=d*Math.sin(v);
    const cos = (upper*upper + d*d - lower*lower)/(2*upper*d);
    const shoulder = v + (bend<0?-1:1)*Math.acos(Math.max(-1,Math.min(1,cos)));
    const mx=upper*Math.cos(shoulder), my=upper*Math.sin(shoulder);
    return {x:ex,y:ey,mx,my,shoulder,forearm:Math.atan2(ey-my,ex-mx)};
  }
  // Each rotation has a short, damped settle. No accumulated angular velocity.
  function dial(t, start, stop, from, to) {
    let u=clamp((t-start)/(stop-start));
    return from+(to-from)*(phase(t,start,stop)+.024*Math.sin(8*Math.PI*u)*Math.sin(Math.PI*u));
  }
  function travel(camera, t, start, stop, from, to) {
    const k=phase(t,start,stop);
    const mix=(a,b)=>a.map((x,i)=>x+(b[i]-x)*k);
    camera.position.set(...mix(from.eye,to.eye));
    camera.lookAt(...mix(from.aim,to.aim));
    camera.fov=from.fov+(to.fov-from.fov)*k;
    camera.updateProjectionMatrix();
  }
  function stage(canvas, w, h, draw) {
    const T=host.THREE;
    const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:true,preserveDrawingBuffer:true});
    renderer.setSize(w,h,false);
    const scene=new T.Scene(),camera=new T.PerspectiveCamera(38,w/h,.1,10000);
    camera.position.z=h/(2*Math.tan(19*Math.PI/180));
    const pm=new T.PMREMGenerator(renderer),room=new T.RoomEnvironment();
    const env=pm.fromScene(room,.06);
    room.dispose();pm.dispose();
    scene.environment=env.texture;scene.environmentIntensity=.46;
    const key=new T.DirectionalLight(0xfff3df,2.28);
    key.position.set(-.52*h,.82*h,h);key.castShadow=true;
    Object.assign(key.shadow.camera,{top:h,bottom:-h,left:-h,right:h,near:.1,far:h*4});
    key.shadow.camera.updateProjectionMatrix();key.shadow.mapSize.set(2048,2048);
    key.shadow.bias=-.00015;key.shadow.normalBias=.0007*h;
    const rim=new T.DirectionalLight(0xbee5ff,.65);rim.position.set(130,-10,-240);
    scene.add(key,rim);renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFShadowMap;
    const rig={scene,camera,renderer,key,rim};
    const ready=Promise.resolve(document.fonts.ready).then(()=>draw(rig));
    host.seek=async t=>{const pose=await ready;await pose(t);renderer.render(scene,camera)};
    return rig;
  }
  host.Miniature={stage,phase,joint,dial,travel};
})(globalThis);
