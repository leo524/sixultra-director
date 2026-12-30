const test = require("node:test");
const assert = require("node:assert/strict");
require("../assets/miniature/rig.js");
const {joint, dial, phase, travel} = globalThis.Miniature;
const near = (a,b) => assert(Math.abs(a-b)<1e-6);
test("arm preserves link lengths and reaches the clamped target from either side", () => {
  for (let bend of [-1,1]) for (let [x,y] of [[-15,4],[5,7],[0,0],[480,-90]]) {
    const r=joint(x,y,12,8,bend);
    near(Math.hypot(r.mx,r.my),12);
    near(Math.hypot(r.x-r.mx,r.y-r.my),8);
    near(Math.hypot(r.x,r.y),Math.min(20,Math.max(4,Math.hypot(x,y))));
  }
});
test("seeking backwards restores dial and lens, no accumulated time", () => {
  const camera={position:{set(...p){camera.eye=p}}, lookAt(...v){camera.aim=v},updateProjectionMatrix(){}};
  const a={eye:[10,30,50], aim:[0,0,0], fov:42}, b={eye:[30,40,20],aim:[10,6,4],fov:30};
  for(const t of [1,3,1]){
    travel(camera,t,0,2,a,b);
    assert.deepEqual(camera.eye,t===1?[20,35,35]:b.eye);
    near(camera.fov,t===1?36:30);
    near(dial(t,0,2,2,-2),t===1?0:-2);
  }
  near(phase(-1,0,1),0);
  assert.throws(()=>phase(1,1,1));
});
