const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const code=fs.readFileSync(require.resolve('../assets/review-ui/handoff.js'),'utf8');
function createElement() {
  return {children:[],attributes:{},style:{setProperty(key,value){this[key]=value}},
    setAttribute(key,value){this.attributes[key]=value}, getAttribute(key){return this.attributes[key]},
    append(...nodes){for(const node of nodes){this.children.push(node);node.parentNode=this}},
    get firstChild(){return this.children[0]},get lastChild(){return this.children.at(-1)},
    querySelector(){return this.children.find(child=>child.className==="taskMeter")},
    remove(){this.parentNode.children=this.parentNode.children.filter(n=>n!==this)}
  };
}
function ui() {
  const sandbox={document:{getElementById:()=>null,createElement},setTimeout(){}};
  return vm.runInNewContext(code+'\nWorkUI',sandbox);
}
test('measured percentages remain visible and accessible',()=>{
  const work=ui(),host=createElement();
  const bar=work.meter(host,'上传',1,4);
  assert.equal(bar.lastChild.textContent,'25%');
  assert.equal(bar.attributes['aria-valuenow'],'25');
  assert.equal(bar.style['--amount'],'25%');
  work.meter(host,'上传',4,4);
  assert.equal(host.children.length,1);
  assert.equal(host.firstChild.lastChild.textContent,'100%');
});
test('estimated stages update without restarting artwork or claiming completion',()=>{
  const work=ui(),host=createElement();
  const bar=work.meter(host,'设计分镜',null,null,{estimated:true,percent:35,label:'取景'});
  work.update(host,{percent:100,label:'未发布',estimated:true});
  assert.equal(bar.lastChild.textContent,'预估 99%');
  assert.equal(bar.firstChild.textContent,'未发布');
  assert.equal(host.children.length,1);
  assert.equal(work.meter(host,'导入草稿').lastChild.textContent,'预估 0%');
});
