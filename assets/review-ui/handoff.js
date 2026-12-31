// The browser only displays receipts. The server constructs and sends the command.
function canSend(status) {
  return !status || status === "offline" || status === "failed";
}
function relayMessage(status, result) {
  switch (status) {
    case "local": return "等待本机助手领取。若对话已结束，请在原助手说「继续工作台」。";
    case "queued": return "助手已接收任务。" + result;
    case "waiting": return "已加入原对话队列，等待唤醒。" + result;
    case "sending": return "正在发送到原对话…";
    case "offline": return "暂未连接到原对话。请检查工作台连接后重试。";
    case "failed": return "发送失败，请重试。已保存的内容不会丢失。";
    case "unknown": return "发送结果暂未确认，请查看原对话队列，避免重复发送。";
    default: return "已保存，尚未发送到原对话。";
  }
}

// Normalize older generated title suffixes for display only. Preserve actual
// filenames, installed Jianying names and the stored project title for lookups.
function displayProjectTitle(title) {
  return String(title ?? "").replace(/初剪(?=(修订版)?$)/, "粗剪");
}

// Measurements, stage estimates and short local waits share a visible, accessible value.
// Clocks never advance agent tasks. Only local calls without telemetry use a capped estimate.
const WorkUI = (() => {
  function paint(bar, percent, estimated, detail="") {
    const n = Math.max(0,Math.min(estimated?99:100,Math.floor(Number(percent)||0)));
    const text = (estimated ? "预估 " : "") + n + "%";
    if (bar.getAttribute("aria-valuetext") === text && bar.firstChild.textContent === detail) return;
    bar.setAttribute("aria-valuenow",String(n));
    bar.setAttribute("aria-valuetext",text);
    bar.style.setProperty("--amount",n+"%");
    bar.firstChild.textContent = detail;
    bar.lastChild.textContent = text;
  }

  function update(host, progress) {
    const bar = host?.querySelector(".taskMeter");
    if (!bar || !progress) return;
    const {percent,estimated,label,started} = progress;
    const seconds = Math.floor(Date.now()/1000 - started);
    const elapsed = started && seconds >= 60 ? "已用 "+Math.floor(seconds/60)+" 分钟" : "";
    paint(bar,percent,estimated,[label,elapsed].filter(Boolean).join(" · "));
  }

  function meter(host, label, done, total, status) {
    const bar = document.createElement("span");
    bar.className = "taskMeter";
    bar.setAttribute("role","progressbar");
    bar.setAttribute("aria-label",label);
    bar.append(document.createElement("span"),document.createElement("strong"));
    host.querySelector(":scope > .taskMeter")?.remove();
    host.append(bar);
    if (status) update(host,status);
    else if (total>0 && Number.isFinite(done)) {
      paint(bar,done >= total ? 100 : Math.min(99,100*done/total),false);
    } else {
      const start = Date.now();
      const duration = /包装素材|创建项目|采集参考|合并视频/.test(label) ? 40000 :
        /提取公共组件|保存模板|草稿/.test(label) ? 8000 : 2500;
      paint(bar,0,true);
      const tick = () => {
        if (!bar.isConnected) return;
        const elapsed = Date.now()-start;
        const pct = Math.min(90,100*elapsed/(elapsed+duration));
        paint(bar,pct,true);
        if (pct < 90) setTimeout(tick,elapsed<3500?250:1200);
      };
      setTimeout(tick,250);
    }
    return bar;
  }
  const active = status => ["queued","waiting","sending"].includes(status);
  const add = (parent,tag,cls,text) => {
    const el = document.createElement(tag);
    el.className = cls;
    if (text) el.textContent = text;
    parent.append(el);
    return el;
  };

  // Poll reads only. A hung local service must not leave a poll locked forever.
  async function readStatus(url) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    try {
      const res = await fetch(url,{cache:"no-store",signal:controller.signal});
      if (!res.ok) throw Error("本地服务返回 " + res.status);
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  function picture(parent, cls, item, fallback) {
    const card = add(parent,"div",cls);
    const text = add(card,"span","proofText",item.text || fallback);
    if (item.src) {
      const photo = add(card,"img","");
      photo.alt = "";
      photo.onerror = () => photo.remove();
      photo.onload = () => text.remove();
      photo.src = item.src;
    }
    return card;
  }

  function directions(stage, frames, source) {
    const pair = add(stage,"div","proofPair");
    // Both treatments share the same input. No generated proposals are implied.
    for (const side of ["A","B"]) {
      const print = add(pair,"div","proofPrint print"+side);
      const stack = add(add(print,"div","printWindow"),"div","printStack");
      frames.slice(0,3).forEach(item => picture(stack,"printArt",item,source));
      stack.style.setProperty("--count",Math.min(frames.length,3));
      add(print,"b","printLetter",side);
      add(print,"i","printRule");
    }
  }

  function sequence(stage, frames, source) {
    const track = add(stage,"div","proofTrack");
    frames.forEach((item,i) => {
      const cell = add(track,"div","trackCell");
      cell.style.setProperty("--order",i);
      picture(cell,"trackFrame",item,source);
      add(cell,"span","trackLabel",item.label || String(i+1).padStart(2,"0"));
    });
    add(track,"i","trackHead");
  }

  function corrections(stage, frames, source) {
    const desk = add(stage,"div","proofDesk");
    const rail = add(desk,"div","editRail");
    desk.style.setProperty("--count",frames.length);
    frames.forEach(item => {
      const sheet = add(rail,"div","editSheet");
      const card = picture(sheet,"editFrame",item,source);
      const region = add(card,"div","editRegion");
      if (item.box) {
        const [x,y,r,b] = item.box;
        Object.assign(region.style,{left:x*100+"%",top:y*100+"%",width:(r-x)*100+"%",height:(b-y)*100+"%"});
      }
      const tag = add(sheet,"div","editNote");
      add(tag,"b","",item.label);
      add(tag,"span","",item.note);
    });
  }

  function show(host, title, items, source, message, ratio = 3/4, options = {}) {
    if (!host) return;
    const {progress, ...visual} = options;
    const key = JSON.stringify([title,items,source,message,ratio,visual]);
    if (host.proofKey === key && host.firstChild) {
      update(host,progress);
      return;
    }
    host.proofKey = key;
    const panel = document.createElement("section");
    panel.className = "proofPanel";
    const head = add(panel,"div","proofTitle");
    add(head,"b","",title);
    add(head,"small","",source);
    if (items.length) {
      const stage = add(panel,"div","proofStage");
      stage.setAttribute("aria-hidden","true");
      const wide = ratio > 1;
      stage.classList.toggle("wide",wide);
      const frames = items.slice(0,6);
      stage.style.setProperty("--art-ratio",ratio);
      if (options.mode === "directions") directions(stage,frames,source);
      else if (options.mode === "sequence") sequence(stage,frames,source);
      else if (options.mode === "corrections") corrections(stage,frames,source);
      else {
        stage.classList.toggle("proofCover",options.mode === "cover");
        const field = add(stage,"div","proofField");
        add(field,"div","proofRuler");
        // Reuse the same image in the stack for single-frame previews.
        const size = 6;
        field.style.setProperty("--cycle", (size * 2.65) + "s");
        for (let i=0; i<size; i++) {
          const item = frames[i % frames.length];
          const card = picture(field,"proofCard",item,source);
          card.style.setProperty("--delay", ((i - 2.6) * 2.65) + "s");
          if (options.mode === "cover") {
            const ink = add(card,"div","proofInk");
            add(ink,"b","",options.title);
            if (options.subtitle) add(ink,"span","",options.subtitle);
          }
          add(card,"i","proofVeil");
        }
        const target = add(field,"div","proofTarget");
        for(let i=0;i<4;i++) add(target,"i","");
        add(target,"span","","校样");
      }
    }
    const status = add(panel,"div","proofStatus",message);
    status.setAttribute("role","status");
    meter(status,title,null,null,progress);
    host.replaceChildren(panel);
  }
  return {meter,show,active,readStatus,update};
})();

// The studio and project routes share one rail and project switcher. Use the
// studio's existing catalog receipt, and fetch it once on a project page.
const Workspace = (() => {
  const rail = document.getElementById("rail");
  if (!rail) return; // standalone animation previews
  document.addEventListener("click",e=>{
    for(const panel of document.querySelectorAll("details.deskPopup[open]"))
      if(!panel.contains(e.target) || e.target.closest("[data-pick],.proposalPick button")) panel.open=false;
  });
  document.addEventListener("keydown",e=>{
    if(e.key!=="Escape") return;
    for(const panel of document.querySelectorAll("details.deskPopup[open]")) {
      panel.open=false;
      panel.querySelector("summary").focus();
      e.preventDefault();
    }
  });
  const studio = document.body.classList.contains("studio");
  const mode = !studio ? "film" : location.pathname === "/library" ? "library" :
    new URLSearchParams(location.search).get("task")==="rough" ? "rough" : "film";
  const symbols = {
    fold:"M12 6l-6 6 6 6m7-12-6 6 6 6", down:"M6 9l6 6 6-6",
    plus:"M12 4v16M4 12h16", rough:"M9 6a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0M9 18a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0M8 8.5 21 20M8 15.5 21 4",
    film:"m2 7 10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5",
    library:"M3 4h18v16H3zM3 17l5-5 4 4 4-5 5 6M14 8a1 1 0 1 1-2 0 1 1 0 1 1 2 0",
    file:"M5 2h9l5 5v15H5zM14 2v6h5",
    recent:"M3 11a9 9 0 1 1 2 7M3 5v6h6M12 7v5l3 2",
    settings:"M9.5 2h5l.6 2.7 2.1 1.2 2.6-.7 2.3 4-2 2v2l2 2-2.3 4-2.6-.8-2.1 1.2-.6 2.4h-5l-.6-2.4-2.1-1.2-2.6.8-2.3-4 2-2v-2l-2-2 2.3-4 2.6.7 2.1-1.2zM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0",
    close:"M6 6l12 12M18 6 6 18", arrow:"M5 12h14m-6-6 6 6-6 6"
  };
  const icon = name => `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="${symbols[name]}"/></svg>`;
  const pages = [
    ["rough","视频粗剪","/new?task=rough"],
    ["film","特效包装","/new"],
    ["library","导演灵感库","/library"]
  ];
  const item = ([key,label,url],active=false) =>
    `<a href="${url}" aria-label="${label}" title="${label}" ${active?'aria-current="page"':""}>${icon(key)}<span>${label}</span></a>`;
  rail.innerHTML = `<div class="railBrand">
    <img alt="SixUltra" src="/wordmark.svg?v=rose2">
    <button id="foldRail">${icon("fold")}</button></div>
    <button id="startProject" title="新建项目" aria-label="新建项目" aria-haspopup="dialog">${icon("plus")}<span>新建项目</span></button>
    <div class="railPages">${pages.map(page=>item(page,page[0]===mode)).join("")}</div>
    <button id="railHistory" title="最近项目" aria-label="最近项目" aria-haspopup="dialog">${icon("recent")}<span>最近项目</span>${icon("arrow")}</button>
    <div id="railList"></div>
    <button id="railSettings" title="设置" aria-label="设置" aria-haspopup="dialog">${icon("settings")}<span>设置</span></button>`;
  const get = id => document.getElementById(id);
  const menu = get("projectMenu");
  menu.insertAdjacentHTML("beforeend",icon("down"));
  if(studio) get("title").textContent = pages.find(page=>page[0]===mode)[1];
  const fold = get("foldRail");
  const key = "sixultra.rail";
  const narrow = matchMedia("(max-width: 1050px)");
  let compact, catalog, project, guard;
  try {compact=localStorage.getItem(key)} catch {}
  function resize() {
    const folded = compact ? compact==="compact" : narrow.matches;
    document.body.classList.toggle("folded",folded);
    fold.title = folded ? "展开菜单" : "收起菜单";
    fold.setAttribute("aria-label",fold.title);
    fold.setAttribute("aria-expanded",String(!folded));
  }
  fold.onclick = () => {
    compact = document.body.classList.contains("folded") ? "open" : "compact";
    window.sixDesk?.rail(compact);
    try {localStorage.setItem(key,compact)} catch {}
    resize();
  };
  narrow.addEventListener("change",resize);
  resize();
  const dialog = document.createElement("dialog");
  dialog.id = "railDialog";
  dialog.setAttribute("aria-labelledby","railHeading");
  document.body.append(dialog);
  function open(title) {
    dialog.innerHTML = `<div class="railHeading"><h2 id="railHeading">${title}</h2><button aria-label="关闭">${icon("close")}</button></div><div class="railContent"></div>`;
    dialog.querySelector("button").onclick = () => dialog.close();
    dialog.showModal();
    return dialog.lastElementChild;
  }
  function projectLink(entry,full) {
    const link = document.createElement("a");
    const name = displayProjectTitle(entry.title);
    link.href = entry.url;
    link.title = name;
    link.innerHTML = icon("file")+"<span></span>";
    link.querySelector("span").textContent = name.replace(/ · 特效包装$/,"");
    if (full) {
      const meta = document.createElement("small");
      meta.textContent = entry.category+" · "+new Date(entry.updated*1000).toLocaleDateString();
      link.append(meta);
    }
    if(entry.url===location.pathname+location.search) link.setAttribute("aria-current","page");
    return link;
  }
  function sync(data) {
    catalog=data;
    get("railList").replaceChildren(...data.projects.slice(0,4).map(entry=>projectLink(entry,false)));
    const links = document.querySelector(".workspaceLinks");
    if(!get("agentEntry")) {
      const status = document.createElement("button");
      status.className = "relayInfo";
      status.dataset.bound = String(!!data.canRelay && !data.localRelay);
      status.textContent = data.localRelay ? "本机接力" : data.canRelay ? "已绑定对话" : "未绑定对话";
      status.onclick = settings;
      links.replaceChildren(status);
    }
  }
  async function historyPanel() {
    const list = open("最近项目");
    if(/^[a-f0-9]{32}$/.test(project?.roughOrigin?.id))
      list.innerHTML = item(["rough","查看原始粗剪工程","/new?task=rough&amp;id="+project.roughOrigin.id]);
    const entries = document.createElement("div");
    list.append(entries);
    entries.textContent = "正在读取项目…";
    try {
      sync(await WorkUI.readStatus("/studio"));
      if (window.sixDesk && catalog.projects.length)
        window.sixDesk.filter(entries,catalog.projects,projectLink);
      else entries.replaceChildren(...catalog.projects.map(entry=>projectLink(entry,true)));
      if(!catalog.projects.length) entries.textContent = "还没有项目";
    } catch { entries.textContent = "暂时无法读取最近项目。"; }
  }
  function settings() {
    if(window.sixDesk)return window.sixDesk.open("general");
    const list=open("设置");
    list.innerHTML=`<label>侧栏显示<select aria-label="侧栏显示"><option value="">根据窗口宽度</option><option value="open">展开</option><option value="compact">收起</option></select></label>`;
    const select=list.querySelector("select");
    select.value=compact || "";
    select.onchange=()=>{
      compact=select.value;
      try {localStorage.setItem(key,compact)} catch {}
      resize();
    };
    if(window.sixAgents) {
      const agent=document.createElement("button");
      agent.textContent="管理 AI 助手 →";
      agent.onclick=()=>{dialog.close();window.sixAgents()};
      list.append(agent);

    } else {
      const status=document.createElement("p");
      status.textContent=catalog?.localRelay ? "本机接力 · 助手正在等待时会自动领取。若已停止等待，在原对话说「继续工作台」。" : catalog?.canRelay ? "任务将发送到启动工作台的对话。" : "从对话启动工作台后，可自动发送任务。";
      list.append(status);
    }
  }
  get("railSettings").onclick=settings;
  get("startProject").onclick=()=>{
    const options=open("新建项目");
    options.innerHTML=pages.slice(0,2).map(page=>item(page)).join("");
  };
  menu.onclick=get("railHistory").onclick=historyPanel;
  function navigate(e) {
    const link=e.target.closest("a");
    if (!link || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if(link.href===location.href || (!studio && link.closest(".railPages") && link.hasAttribute("aria-current")) || guard?.()===false)
      e.preventDefault();
    if(dialog.open) dialog.close();
  }
  rail.addEventListener("click",navigate);
  dialog.addEventListener("click",navigate);
  if(!studio) WorkUI.readStatus("/studio").then(sync).catch(()=>{});
  return {sync,setRail(value){compact=value;resize()},canLeave(){return guard?.()!==false},beforeLeave(fn){guard=fn},project(data){project=data}};
})();
