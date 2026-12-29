// Run with node --test tests/desktop_recovery.test.cjs. No live agent or network.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

function setup() {
  let entry, tick, timeout, reply;
  const calls = [];
  const context = {
    document: {
      createElement: () => ({dataset:{},setAttribute(){},addEventListener(){}}),
      querySelector: q => q === ".workspaceLinks" ? {replaceChildren:e=>entry=e} : null,
      body: {append(){}}, addEventListener(){}
    },
    window: {}, AbortController,
    setInterval(fn){tick=fn}, setTimeout(fn){timeout=fn}, clearTimeout(){},
    fetch: async (url, options) => {
      calls.push([url,options.method || "GET"]);
      if (reply === "hang") return new Promise((_,reject) =>
        options.signal.addEventListener("abort",()=>reject(options.signal.reason)));
      if (reply === "offline") throw Error("offline");
      return {ok:true,json:async()=>({active:{name:"Codex"},busy:"",tools:[]})};
    }
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,"../macos/desktop.js"),"utf8"),context);
  return {entry,calls,tick(value){reply=value;return tick()},expire(){timeout()}};
}

for (const problem of ["offline","hang"]) {
  test("unchanged assistant status recovers after "+problem, async () => {
    const ui=setup();
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(ui.entry.dataset.kind,"ready");
    const poll=ui.tick(problem);
    if(problem==="hang")ui.expire();
    await poll;
    assert.equal(ui.entry.dataset.kind,"idle");
    await ui.tick("online");
    assert.equal(ui.entry.dataset.kind,"ready");
    assert.match(ui.entry.innerHTML,/Codex/);
    assert.deepEqual(ui.calls,Array(3).fill(["/desktop","GET"]));
  });
}
