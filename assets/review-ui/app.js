const $ = (q) => document.querySelector(q),
  $$ = (q) => [...document.querySelectorAll(q)];
const path = {
  rewind:"M3 10h11a6 6 0 0 1 0 12H9M9 4l-6 6 6 6",
  down:"M6 9l6 6 6-6",
  unlock:"M4 11h16v10H4zM14 11V7a4 4 0 0 1 8 0M12 15v2",
  options:"M3 6h4m4 0h10M3 12h10m4 0h4M3 18h4m4 0h10M7 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0m6 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0m-6 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0",
  note:"M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-8l-5 4v-4H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z",
  attach:"M20 11 11 20A6 6 0 0 1 2.5 11.5L12 2a4 4 0 0 1 5.7 5.7l-9 9a2 2 0 0 1-2.8-2.8l8-8",
  arrow:"M4 12h16m-6-6 6 6-6 6", check:"M5 12l5 5 9-10",
  cover: "M3 4h18v16H3zM3 17l5-5 4 4 3-3 6 6M16 9a1.6 1.6 0 1 1-3.2 0 1.6 1.6 0 1 1 3.2 0",
  lock: "M7 10V6a5 5 0 0110 0v4 M4 10h16v12H4z M12 15v2",
  send: "M22 2L9 15m13-13l-7 20-6-7-7-6z",
  expand: "M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5",
  play: "M6 3v18l14-9z",
  pause: "M8 4v16m8-16v16",
  pen: "M4 16L17 3l4 4L8 20l-5 1z M14 6l4 4",
  next: "M5 4l12 8-12 8z M20 4v16",
  prev: "M19 4L7 12l12 8z M4 4v16",
  ok: "M4 12l5 5L20 6",
  download: "M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5",
  save: "M5 18a4 4 0 01-1-8 7 7 0 0114-1 5 5 0 010 10 M8 14l3 3 5-5",
};
const ic = (n) =>
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="' +
  path[n] +
  '"/></svg>';
const esc = (s) =>
  String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
const tm = (t) =>
  String(Math.floor(t / 60)).padStart(2, 0) +
  ":" +
  String(Math.floor(t % 60)).padStart(2, 0);
const btn = (act, label, cl = "", title = "") =>
  '<button type="button" data-act="' +
  esc(act) +
  '" class="' +
  cl +
  '" ' +
  (title ? 'aria-label="' + title + '" title="' + title + '"' : "") +
  ">" +
  label +
  "</button>";
// Resolve thumbnails strictly under this project's route, including on
// single-project servers. Reject path traversal rather than showing a fallback.
const localImage = url => typeof url === "string" &&
  !url.startsWith("/") && !url.includes("\\") &&
  url.split("/").every(part => part && part !== "." && part !== "..");
const img = (url, alt = "") =>
  !localImage(url) ? '<img alt="画面暂不可用">' : '<img alt="' +
  esc(alt) +
  '" src="' +
  url.split("/").map(encodeURIComponent).join("/") +
  "?r=" +
  images +
  '">';
let p,
  tab,
  choice = 0,
  idx = 0,
  filter = 0,
  box = null,
  marking = false,
  drag = null,
  timer,
  busy = false,
  submitting = false,
  images,
  at = 0,
  drafts = {};
const sections = ["创意提案", "分镜设计", "成片审阅"];
const pending = () => p.notes.filter((n) => !n.handled);
const submitOps = ["submitIdeas", "submitBoard", "submitReview"];
const reopenOps = ["reopenIdeas", "reopenBoard", "reopenReview"];
const batchFor = (state) => [state.ideaSubmission, state.boardSubmission, state.reviewSubmission][tab];
const submitted = () => submitting || !!batchFor(p);
const taskName = () => ({
  analysis: "生成创意提案", ideas: "修订创意提案", directed: "生成分镜",
  board: "修订分镜", production: "制作审阅版", review: "修订审阅版",
})[p.relayTask];
const retryButton = () => !submitting && taskName() && canSend(p.relayStatus)
  ? btn("retryRelay", p.relayStatus ? "重试发送" : "提交助手 · " + taskName(), "primary")
  : "";
function refreshBatch() {
  if (tab !== 2) return draw();
  header();
  inspector();
}
function notice() {
  if (submitting) return "正在提交给助手…";
  const result = {
    analysis: "提案就绪后本页自动更新。",
    ideas: "修改完成后在这里重新选择创意。",
    directed: "分镜完成后本页自动更新。",
    board: "修改完成后仍需你确认分镜。",
    production: "审阅版完成后本页自动更新。",
    review: "新版会自动载入，当前仍可播放。",
  }[p.relayTask];
  if (p.relayStatus === "failed" && p.relayHint) return p.relayHint;
  return relayMessage(p.relayStatus, result || "本页将自动更新。");
}
// Only use published images belonging to this project. A waiting animation
// must never read an agent's unfinished output or infer progress from time.
const proofPictures = paths => paths.filter(localImage).slice(0,6).map(path => ({
  src:path.split("/").map(encodeURIComponent).join("/") + "?r=" + images
}));
function proofPending() {
  return tab === latest() && p.relayTask === p.stage && WorkUI.active(p.relayStatus)
    && p.stage !== "production";
}
function taskNotice() {
  return proofPending() ? '<div class="projectProof"></div>' :
    '<div class="hint" role="status">' + esc(notice()) + '</div>';
}
function showProjectProof() {
  const host = $("main .projectProof");
  if (!host || !proofPending()) return;
  const samples = () => proofPictures(Array.from({length:6},(_,i)=>"input/sample-"+(i+1)+".jpg"));
  let items, source, mode;
  if (p.stage === "analysis") {
    mode = "directions";
    items = p.audioOnly ? p.cues.slice(0,6).map(c => ({text:c.text})) : samples();
    source = (p.audioOnly ? "本期字幕" : "原片抽帧")+" · 双方案示意";
  } else if (p.stage === "directed") {
    mode = "sequence";
    // Proposal slots are categories, not chronological footage.
    items = p.audioOnly ? proofPictures(p.ideas[p.selected].images) :
      samples().map((item,i)=>({...item,label:tm(p.duration*(i+.5)/6)}));
    source = (p.audioOnly ? "已选提案" : "原片时间线")+" · 编排示意";
  } else {
    mode = "corrections";
    source = "本轮意见 · 修订示意";
    const ids = batchFor(p)?.noteIds;
    const notes = pending().filter(n=>n.stage===p.stage && (!ids || ids.includes(n.id)));
    // Give each submitted opinion a turn before filling spare slots with
    // more examples. Only a review snapshot has matching box coordinates.
    const groups = notes.map(n=>{
      if (p.stage === "ideas") return proofPictures(p.ideas[n.choice]?.images || [])
        .map(item=>({...item,label:n.choice ? "方案 B" : "方案 A",note:n.text}));
      const global = n.scope === "global";
      const scenes = p.scenes.filter(s=>!s.locked && (global || s.id===n.sid));
      return scenes.slice(0,6).map(s=>{
        const snapshot = !global && localImage(n.snapshot);
        const label = global ? "全片" : n.time == null ? "镜头 "+s.id : tm(n.time);
        return {...proofPictures([snapshot ? n.snapshot : s.image])[0],
          label, note:n.text, box:snapshot ? n.box : null};
      });
    });
    items = Array.from({length:6},(_,i)=>groups.map(g=>g[i])).flat().filter(Boolean).slice(0,6);
  }
  const title = {analysis:"生成创意提案",directed:"设计全片分镜",ideas:"修订创意提案",
    board:"修订分镜",review:"修订审阅版"}[p.stage];
  WorkUI.show(host,title,items,source,notice(),p.width/p.height,{mode,progress:p.taskProgress || {percent:0,estimated:true}});
}
function batchPanel() {
  vid()?.pause();
  const notes = pending();
  modal('<section class="whole"><h2>' + (submitted() ? "已提交" : "待提交") +
    '的意见 · ' + notes.length + '</h2><p>' +
    (submitted() ? esc(notice()) : tab === 0 ? "一起提交两套方案的修改意见，完成后再选择创意。" : "全片和逐镜意见将一起提交给助手，锁定镜头保持不变。") +
    '</p>' + notes.map(n => '<div class="note"><b>' +
    (n.stage === "ideas" ? "方案 " + (n.choice ? "B" : "A") : n.scope === "global" ? "全片" : "场景 " + esc(n.sid) + (n.time == null ? "" : " · " + tm(n.time)) + (n.box ? " · 已圈选" : "")) +
    '</b>' + noteBody(n) + '</div>').join("") +
    (submitted() && !submitting ? btn(reopenOps[tab], "重新编辑本轮意见", "outline") : "") +
    '</section>');
}
const clip = () => p.scenes[idx];
const vid = () => $("#video");
const canEdit = () => p.stage === ["ideas", "board", "review"][tab];
const slot = () => tab + "-" + (tab === 0 ? choice : clip()?.id);
const latest = () =>
  p.active ? 2 : p.scenes.length || p.selected !== null ? 1 : 0;
const toast = (msg) => {
  $("#toast").textContent = msg;
  clearTimeout(timer);
  timer = setTimeout(() => ($("#toast").textContent = ""), 4800);
};
const modal = (h) => {
  $("#modal").innerHTML = h;
  $("dialog").showModal();
};
$("#close").onclick = () => $("dialog").close();
function saveDraft() {
  if ($("main textarea")) drafts[slot()] = $("main textarea").value;
}
// Each idea, scene and whole-film note owns a separate unsaved upload batch.
const batches = new Map();
const batch = id => {
  if (!batches.has(id)) batches.set(id,{files:[], refs:{}});
  return batches.get(id);
};
let importing = false;
const dirty = id => drafts[id]?.trim() || batches.get(id)?.files.length;
function projectItems(id) {
  const pool = new Map();
  function add(items, source, group) {
    for (const item of items || []) {
      const key = Resources.key(item);
      if (!pool.has(key)) pool.set(key,{...item,source,group});
    }
  }
  add(batch(id).files,"本条附件");
  if (tab > 0 && id !== "whole") add(clip()?.assets,"当前分镜");
  for (const a of p.proposal?.assets || []) add([a],a.sourceIndex ? "项目视频 " + a.sourceIndex : "提案素材");
  for (const scene of p.scenes) add(scene.assets,"分镜 " + scene.id);
  for (const note of p.notes.slice().reverse())
    add(note.assets, note.scope === "global" ? "全片意见" : note.sid ? "场景 " + note.sid : "方案 " + (note.choice ? "B" : "A"),note.id);
  return [...pool.values()];
}
const cite = Resources.install(".feedback textarea", field => {
  const id = field.form.dataset.resource;
  return {items:projectItems(id), refs:batch(id).refs};
});
function linkFor(a, alias) {
  const name = esc(alias || Resources.path(a));
  const url = a.token ? "/staged-reference/" + encodeURIComponent(a.token) : a.file.split("/").map(encodeURIComponent).join("/");
  return '<a class="resource-link" target="_blank" rel="noopener" title="' + name + '" href="' + url + '">' + name + ' ↗</a>';
}
function noteBody(n) {
  return '<p>' + esc(n.text) + '</p>' + (n.assets?.length ?
    '<div class="note-files">' + n.assets.map(a => {
      const label = Object.entries(n.mentions || {}).find(([,file]) => file === a.file)?.[0];
      return linkFor(a,label?.slice(2,-1));
    }).join("") + '</div>' : "");
}
function draftItems(id) {
  return batch(id).files.map((a,i) =>
    '<div class="resource-item">' + linkFor(a) +
    '<button type="button" data-remove-asset="' + i + '" aria-label="移除 ' + esc(a.name) + '">×</button></div>'
  ).join("");
}
function controls(id) {
  const direct = id === "direct";
  const picks = '<button type="button" data-pick="files">选择文件</button>' +
    '<button type="button" data-pick="folders">选择文件夹</button>';
  return `<div class="resource-tools">
    <input type="file" data-files="files" hidden multiple accept="${direct ? Resources.visual : Resources.accept}">
    <input type="file" data-files="folders" hidden multiple webkitdirectory>
    ${direct ? picks : `<details class="deskPopup attachPopup">
      <summary title="添加文件或文件夹" aria-label="添加文件或文件夹">${ic("attach")}</summary>
      <div class="popupBody">${picks}</div></details>
      <button type="button" data-cite aria-label="引用素材" title="输入 @ 搜索项目素材">@</button>
      <button type="submit" class="sendNote" aria-label="${id==="whole"?"保存全片意见":"保存意见"}" title="保存意见">${ic("send")}</button>`}
    </div><span class="resource-status" role="status"></span>`;
}
function form(placeholder, id = slot()) {
  const whole = id === "whole";
  return '<form class="feedback" data-resource="' + esc(id) + '"' + (whole ? ' id="whole-form"' : "") +
    '><textarea rows="' + (whole ? 4 : 2) + '" aria-label="' + (whole ? "全片修改意见" : "修改意见") +
    '" maxlength="3000" placeholder="' + esc(placeholder) + '" required>' + esc(drafts[id] || "") +
    '</textarea><div class="resource-draft">' + draftItems(id) + '</div>' + controls(id) + '</form>';
}
function statusFor(host, text, error = false) {
  const el = host.querySelector(".resource-status");
  el.textContent = text;
  el.classList.toggle("error",error);
  if (!host.isConnected && text) toast(text);
}
async function addFiles(host, files, entries) {
  if (busy || importing || submitted() || !canEdit() || (!entries && !files.length)) return;
  vid()?.pause();
  saveDraft();
  importing = true;
  const id = host.dataset.resource, direct = id === "direct", shot = clip();
  const list = direct ? [] : batch(id).files;
  const errors = [];
  const buttons = [...host.querySelectorAll("button:not(:disabled)")];
  buttons.forEach(b => b.disabled = true);
  try {
    statusFor(host,"正在整理素材…");
    WorkUI.meter(host.querySelector(".resource-status"),"整理素材");
    const {chosen, skipped} = await Resources.collect(files,entries,direct ? shot.assets : list,
      direct ? Resources.visual : Resources.accept);
    for (const [i,{file,relative}] of chosen.entries()) {
      statusFor(host,"正在添加 " + (i+1) + " / " + chosen.length + " · " + (relative || file.name));
      WorkUI.meter(host.querySelector(".resource-status"),"添加素材",i,chosen.length);
      try {
        list.push(await Resources.stage(file,relative));
      } catch (e) { errors.push((relative || file.name) + " · " + e.message); }
    }
    if (direct && list.length) {
      if (!await send({op:"attach",sid:shot.id,tokens:list.map(m => m.token)})) return;
      refreshAssets();
    } else if (!direct) host.querySelector(".resource-draft").innerHTML = draftItems(id);
    statusFor(host, errors.length ? errors.slice(0,2).join("，") :
      (skipped ? "已跳过 " + skipped + " 个重复、隐藏或不支持的文件" :
       direct ? "已关联到分镜" : "已添加 " + list.length + " 份 · 输入 @ 引用"), !!errors.length);
  } catch(e) {
    statusFor(host,e.message,true);
  } finally {
    host.querySelector(".resource-status .taskMeter")?.remove();
    if (direct) list.forEach(m => Resources.forget(m.token));
    buttons.forEach(b => b.disabled = false);
    importing = false;
    saveIndicator();
  }
}
document.addEventListener("click", e => {
  const button = e.target.closest("button"), host = button?.closest("[data-resource]");
  if (!host || busy || importing) return;
  const id = host.dataset.resource;
  if (button.dataset.pick) host.querySelector('[data-files="' + button.dataset.pick + '"]').click();
  if (button.hasAttribute("data-cite")) cite(host.querySelector("textarea"));
  if (button.hasAttribute("data-remove-asset")) {
    const {files,refs} = batch(id);
    const removed = files.splice(Number(button.dataset.removeAsset),1);
    Resources.remove(refs,removed,[host.querySelector("textarea")]);
    removed.forEach(m => Resources.forget(m.token));
    host.querySelector(".resource-draft").innerHTML = draftItems(id);
    statusFor(host,"");
    saveIndicator();
  }
});
document.addEventListener("change", e => {
  if (!e.target.matches("input[data-files]")) return;
  addFiles(e.target.closest("[data-resource]"),Array.from(e.target.files));
  e.target.value = "";
});
for (const type of ["dragover","dragleave","drop","paste"]) document.addEventListener(type, e => {
  const host = e.target.closest?.("[data-resource]");
  if (!host) return;
  const transfer = e.dataTransfer || e.clipboardData;
  if (type === "dragleave") {
    if (!host.contains(e.relatedTarget)) host.classList.remove("dragging");
    return;
  }
  if (!transfer.types.includes("Files")) return;
  e.preventDefault();
  host.classList.toggle("dragging",type === "dragover");
  if (type !== "dragover") addFiles(host,Array.from(transfer.files),Resources.entriesOf(transfer));
});
const globalNotes = () =>
  p.notes.filter((n) => n.scope === "global" && n.stage === p.stage);
const globalCount = () => globalNotes().filter((n) => !n.handled).length;
function globalPanel() {
  vid()?.pause();
  const notes = globalNotes().slice().reverse();
  const readOnly = p.scenes.every((s) => s.locked);
  const body =
    '<section class="whole"><h2>全片修改意见</h2><p>适用于本阶段所有未锁定的镜头。单镜意见仍在对应镜头里处理。</p>' +
    (readOnly
      ? '<p class="amber">所有镜头均已锁定，请先解锁需要修改的镜头。</p>'
      : form("例如，减少连续推近，讲故事时多保留人物手势。","whole")) +
    '<div class="wholeHistory">' + notes
      .map(
        (n) =>
          '<div class="note"><div class="row split"><b>' +
          (n.handled ? "已处理" : "待处理") +
          "</b>" +
          (n.handled ? "" : btn("withdraw:" + n.id, "撤回", "muted")) +
          "</div>" + noteBody(n) + "</div>",
      )
      .join("") +
    "</div></section>";
  if ($("dialog").open) {
    const top = $("dialog").scrollTop;
    const historyTop = $(".wholeHistory")?.scrollTop || 0;
    $("#modal").innerHTML = body;
    $(".wholeHistory").scrollTop = historyTop;
    $("dialog").scrollTop = top;
  } else {
    modal(body);
    $("#whole-form textarea")?.focus({preventScroll:true});
  }
}
document.addEventListener("input", (e) => {
  if (e.target.matches(".feedback textarea")) { drafts[e.target.form.dataset.resource] = e.target.value; saveIndicator(); }
});
const pct = (v) => Math.round(v * 100);
function zoomRange(cam) {
  if (cam.window) {
    const w = cam.window;
    if (w.mode === "stack") return (w.box[1] < .44 ? "上方真人 · 下方图解" : "上方图解 · 下方真人");
    if (w.mode === "surround") return "四周羽化 · 真人居中";
    if (w.mode === "inset") return "真人小窗 · 画宽 " + pct(w.box[2]) + "%";
    return ["左", "上", "右", "下"].filter((v,i) => w.soft[i] > 0).join("、") + "侧羽化";
  }
  const values = cam.keys.map((k) => pct(k[1]));
  return values
    .filter((v, i) => !i || values[i - 1] !== v)
    .map((v) => v + "%")
    .join(" → ");
}
function cameraPanel(s) {
  if (!s.camera || !s.cameraFrames?.length) return "";
  const frames = s.cameraFrames
    .map((f, i) => {
      const [z, x, y] = f.pose;
      const label =
        i === 0 ? "起幅" : i === s.cameraFrames.length - 1 ? "落幅" : "中段";
      const position = [
        x ? (x > 0 ? "右" : "左") + Math.abs(x).toFixed(1) + "%" : "居中",
        y ? (y > 0 ? "下" : "上") + Math.abs(y).toFixed(1) + "%" : "",
      ]
        .filter(Boolean)
        .join(" · ");
      return (
        '<span class="camFrame">' +
        img(f.image, label) +
        "<span>" +
        label +
        " · " +
        pct(z) +
        "%</span>" +
        "<small>+" + f.at.toFixed(2) + "s　" + position + "</small>" +
        "</span>"
      );
    })
    .join("");
  const details =
    '<div class="camTitle"><b>人物运镜</b><span>' +
    zoomRange(s.camera) +
    "</span></div><p>" +
    esc(s.camera.label) +
    "</p>";
  return '<section class="camLarge">' + details + '<div class="camStrip">' + frames +
    '</div><p class="muted">只看人物底片。位移以画面宽高为基准，贴片保持独立。</p></section>';
}
// Keep the image grid, video player, drafts and scroll containers mounted on edits.
function comments() {
  return '<div class="noteList">' + commentRows() + '</div>';
}
function commentRows() {
  return pending()
    .filter((n) => (tab === 0 ? n.choice === choice : n.sid === clip().id))
    .map(
      (n) =>
        '<div class="note"><div class="row split">' +
        (n.time != null
          ? btn("jump:" + n.id, tm(n.time) + " · 定位", "when")
          : "待修改") +
        (submitted() ? "" : btn("discard:" + n.id, "撤回", "muted")) +
        "</div>" + noteBody(n) + "</div>",
    )
    .join("");
}
function refreshFeedback(saved) {
  header();
  const list = $("main .noteList");
  if (!list) return;
  const form = $("main .feedback");
  const pane = tab === 0 ? list : inspectorScroll();
  const top = pane?.scrollTop;
  const keepBottom = pane && pane.scrollHeight - pane.clientHeight - top < 2 && top > 0;
  list.innerHTML = commentRows();
  if (saved && form === saved) {
    form.querySelector("textarea").value = "";
    form.querySelector(".resource-draft").replaceChildren();
    statusFor(form, "");
  }
  if (tab === 0) $(".feedbackTargets").innerHTML = feedbackTargets();
  if (tab === 1) updateMarker();
  if (tab === 2) $("#noteCount").textContent = list.childElementCount;
  if (pane) pane.scrollTop = keepBottom ? pane.scrollHeight : top;
}
async function send(data, url = "action") {
  if (busy) return false;
  busy = true;
  saveIndicator();
  const surface = $("dialog").open ? $("dialog") : $(".actionBar");
  surface.classList.add("taskSaving");
  const delayed = setTimeout(() => WorkUI.meter(surface,"保存并提交"),350);
  const controls = $$("#action button:not(:disabled), .subtitleSetting button:not(:disabled)");
  controls.forEach(b => b.disabled = true);
  try {
    const result = await fetch(url, {
      method: "POST",
      headers: { "X-Revision": String(p.revision) },
      body: data instanceof File ? data : JSON.stringify(data),
    });
    const obj = await result.json();
    if (!result.ok) {
      toast(obj.error || "请求未完成，请刷新后重试。");
      return false;
    }
    p = obj;
    return true;
  } catch (e) {
    if (data.notify) {
      // A disconnected HTTP client does not imply that queueing failed.
      try {
        const r = await fetch("project", {cache:"no-store"});
        if (r.ok) {
          const state = await r.json();
          if (state.revision > p.revision || state.relayAttempt !== p.relayAttempt) {
            p = state;
            images = p.revision;
            return true;
          }
        }
      } catch { /* Server-side revision and receipt checks still apply. */ }
    }
    toast(e.message);
    return false;
  } finally {
    clearTimeout(delayed);
    surface.querySelector(":scope > .taskMeter")?.remove();
    surface.classList.remove("taskSaving");
    busy = false;
    saveIndicator();
    controls.forEach(b => b.disabled = false);
    stageActions();
  }
}
function saveIndicator() {
  const draft = [...Object.keys(drafts),...batches.keys()].some(dirty);
  $("#saveState").innerHTML = ic("save") + (busy ? "正在保存…" : draft ? "有未保存的意见" : "已自动保存");
}
const stageNames = {ideas:sections[0], board:sections[1], review:sections[2],
  directed:"分镜生成", production:"成片制作"};
function rewindTargets() {
  if (p.ideaSubmission || p.boardSubmission || p.reviewSubmission) return [];
  if (p.relayTask && !["failed","offline"].includes(p.relayStatus)) return [];
  if (["review","production"].includes(p.stage)) return ["board","ideas"];
  return ["board","directed"].includes(p.stage) ? ["ideas"] : [];
}
function stageActions() {
  const targets = rewindTargets();
  const undo = p.stageReturn ? btn("rollback:undo",ic("rewind")+"撤销回退","","恢复到"+stageNames[p.stageReturn.stage]) : "";
  $("#stageActions").innerHTML = targets.length ?
    `<details class="deskPopup rewindMenu">
      <summary>${ic("rewind")}回退${ic("down")}</summary>
      <div class="popupBody">${targets.map(t=>btn("rollback:"+t,"回退到"+stageNames[t])).join("")}${undo}</div>
    </details>` : undo;
}
function confirmStageChange(target) {
  $(".rewindMenu")?.removeAttribute("open");
  const undo = target==="undo";
  if (undo ? !p.stageReturn : !rewindTargets().includes(target)) return;
  if ([...Object.keys(drafts),...batches.keys()].some(dirty))
    return toast("请先保存或清空未保存的意见和附件。");
  vid()?.pause();
  const name = stageNames[undo ? p.stageReturn.stage : target];
  const detail = target==="board" ? "保留当前分镜、锁定镜头和制作设置。重新确认分镜后才会制作新版。" :
    "保留原片、字幕和两套提案。可以修改提案或重选方案，重新确认后再生成分镜。";
  const count = pending().length;
  modal(`<section class="rewindConfirm">
    <h2>${undo?"撤销回退，恢复到":"回退到"}${name}？</h2>
    <p>${undo?"将恢复回退前的项目状态和意见，不会自动提交任务。":detail}</p>
    ${undo?"":`<p class="rewindHint">后续阶段的成果${count?"和 "+count+" 条待提交意见":""}将归档。下次保存修改或确认前，可撤销回退。</p>`}
    <div role="status"></div>
    <div class="row">${btn("cancelRollback","取消","outline")}${btn("confirmRollback:"+target+":"+p.revision,undo?"确认撤销":"确认回退","primary")}</div>
  </section>`);
}
async function changeStage(target, revision) {
  const panel = $(".rewindConfirm");
  if (!panel || p.revision!==Number(revision)) return toast("项目已更新，请刷新后重试。");
  const undo = target==="undo";
  const data = undo ? {op:"undoRollback",id:p.stageReturn?.id} : {op:"rollback",target};
  if (!await send({...data,from:p.stage,confirmed:true})) {
    panel.querySelector('[role="status"]').textContent = $("#toast").textContent;
    return;
  }
  $("dialog").close();
  images = p.revision;
  tab = latest();
  idx = filter = at = 0;
  box = drag = null;
  marking = false;
  choice = p.selected ?? p.stageReturn?.choice ?? 0;
  drafts = {};
  batches.clear();
  draw();
  scrollTo(0,0);
  toast((undo?"已恢复到":"已回退到")+stageNames[p.stage]);
}
function header() {
  stageActions();
  Workspace.project(p);
  saveIndicator();
  $("#title").textContent = displayProjectTitle(p.title).replace(/ · 特效包装$/,"");
  $("nav").innerHTML = sections.map((name,i) =>
    `<button data-act="tab:${i}" class="${tab===i?"cur":i<latest()?"done":""}"
       ${tab===i?'aria-current="step"':""} ${i>latest()?"disabled":""}>
       <span aria-hidden="true">${i<latest() && tab!==i?ic("check"):i+1}</span>${name}</button>`
  ).join('<i aria-hidden="true"></i>');
  let actions =
    canEdit() && tab > 0
      ? btn(
          "global",
          ic("note") + "全片意见" + (globalCount() ? " · " + globalCount() : ""),
          globalCount() ? "active" : "outline",
        )
      : "";
  if (submitted()) {
    actions = btn("batch", "本轮意见 · " + pending().length, "outline") +
      (retryButton() || '<span class="batch-state" role="status">' +
        (submitting ? "正在提交…" : ({
          local: "等待领取 · 在助手说「继续工作台」", queued: "已接收 · 等待更新", waiting: "已排队 · 待唤醒", sending: "正在发送…",
        })[p.relayStatus] || "发送状态待确认") + "</span>");
  } else if (canEdit()) {
    if (tab === 2 && p.versions.length > 1 && !pending().length)
      actions += btn(
        "restore",
        p.versions[0].id === p.active ? "恢复上一版" : "回到新版",
      );
    const ns = pending().length;
    if (ns) {
      actions += btn("batch", "汇总 · " + ns, "outline") +
        btn(submitOps[tab], "提交修改 · " + ns + ic("arrow"), "primary", "统一提交修改");
    } else if (tab === 0) {
      actions += btn("choose", "确认创意，生成分镜" + ic("arrow"), "primary");
    } else if (tab === 1) {
      actions += btn("approve", "确认分镜，开始制作" + ic("arrow"), "primary");
    } else {
      actions += downloadFilm(p.versions.find(v=>v.id===p.active));
    }
  } else if (tab === latest() && p.relayTask && p.stage !== "analysis") {
    actions = retryButton() || '<span class="batch-state" role="status">' + esc(taskName()) + " · " +
      (p.relayStatus === "local" ? "等待助手领取" : p.relayStatus === "sending" ? "发送中" : p.relayStatus === "unknown" ? "待确认" : p.relayStatus === "waiting" ? "已排队" : "处理中") + "</span>";
  } else if (tab < latest()) {
    const target = ["ideas","board"][tab];
    if (rewindTargets().includes(target)) actions += btn("rollback:"+target,"回退至此步骤");
    actions += btn(
      "tab:" + latest(),
      "返回" + sections[latest()] + " →",
      "outline",
    );
  }
  $("#action").innerHTML = actions;
  if(tab===2 && $('[data-act="template"]')) {
    $('[data-act="template"]').disabled=templateBlocked();
    const extra=$(".reviewTools .extraDownload");
    if(extra) extra.hidden=!templateBlocked();
  }
}
const wait = (h, t) =>
  '<section class="empty"><h2>' + h + "</h2><p>" + t + "</p></section>";
const ideaSizes = {small: "小图", normal: "标准", large: "大图"};
const sizeKey = "sixultra.ideas.size";
let ideaSize = "normal";
try {
  const saved = localStorage.getItem(sizeKey);
  if (Object.hasOwn(ideaSizes, saved)) ideaSize = saved;
} catch { /* Private windows may block local preferences. */ }
// The toolbar wraps on mobile and when batch actions replace the approval button.
new ResizeObserver(([entry]) => {
  $("main").style.setProperty("--header-height", entry.target.offsetHeight + "px");
}).observe($("header"));
function setIdeaSize(size) {
  if (!Object.hasOwn(ideaSizes, size) || !$(".ideas")) return;
  ideaSize = size;
  $(".ideas").dataset.size = size;
  $$(".ideaSizes button").forEach(b =>
    b.setAttribute("aria-pressed", b.dataset.size === size));
  try { localStorage.setItem(sizeKey, size); } catch { /* Keep the session choice. */ }
}
function ideaColumns() {
  return p.ideas
      .map((it, i) =>
        btn(
          "select:" + i,
          '<span class="tag">' +
            (i ? "B" : "A") +
            '</span><span class="directionName">' +
            esc(it.name) +
            "</span>" +
            (choice === i ? ic("ok") : ""),
          "column " + (choice === i ? "active" : ""),
        ),
      )
      .join("");
}
function feedbackTargets() {
  const notes = pending();
  return p.ideas.map((idea, i) => {
    const count = notes.filter(n => n.choice === i).length;
    const label = "方案 " + (i ? "B" : "A");
    const hasDraft = i !== choice && dirty("0-" + i);
    return '<button type="button" data-act="select:' + i + '" aria-pressed="' +
      (choice === i) + '" title="' + esc(idea.name) + '">' + label +
      (hasDraft ? " · 草稿" : count ? " · " + count : "") + '</button>';
  }).join("");
}
function ideaFeedback() {
  return '<div class="row split"><h2>修改建议</h2>' +
    '<div role="group" aria-label="反馈方案" class="feedbackTargets">' + feedbackTargets() + '</div></div>' +
    '<div class="feedbackName">' + esc(p.ideas[choice].name) + '</div>' +
    (submitted() ? "" : form("想调整哪里？也可以说明想借用另一套方案的哪些元素。") +
      '<small>可分条保存，最后在底部统一提交。</small>') + comments();
}
function selectIdea(i) {
  if (choice === i) return;
  choice = i;
  // Keep all twelve preview images mounted while switching feedback targets.
  $(".choice").innerHTML = ideaColumns();
  $(".ideaDock").innerHTML = ideaFeedback();
  $(".ideaDock").scrollTop = 0;
}
function ideas() {
  if (!p.ideas.length)
    return projectIntro();
  const g = (a, b) => (b ? g(b, a % b) : a),
    r = g(p.width, p.height);
  const ratio =
    Math.abs(p.width / p.height - 16 / 9) < 0.01
      ? "16∶9"
      : p.width / r + "∶" + p.height / r;
  return (
    (submitted() ? taskNotice() : '') +
    (canEdit() ? '<div class="ideaDesk">' : "") +
    '<section class="ideas" data-size="' + ideaSize +
    '" style="--frame-ratio:' + (p.width / p.height) + '">' +
    '<div class="intro"><div><h1>' + (canEdit() ? "选择创意方向" : "创意提案") +
    '</h1><span class="muted">' +
    esc(p.strategy || p.category) + (p.packaging === "miniature" ? " · 微缩景观" : "") +
    "  ·  " +
    tm(p.duration) +
    "  ·  " +
    ratio +
    '</span></div><div class="ideaSizes" role="group" aria-label="提案预览尺寸">' +
    Object.entries(ideaSizes).map(([key, label]) =>
      '<button type="button" data-act="ideaSize:' + key + '" data-size="' + key +
      '" aria-pressed="' + (key === ideaSize) + '">' + label + '</button>'
    ).join("") +
    '</div></div><div class="choice">' +
    ideaColumns() +
    "</div>" +
    p.slots
      .map(
        (label, j) =>
          '<div class="pair"><h2><span>' + String(j + 1).padStart(2, "0") +
          "</span>" + esc(label) + "</h2>" +
          p.ideas
            .map((it, i) =>
              btn(
                "zoom:" + i + ":" + j,
                img(it.images[j], it.name + " · " + label + "，查看大图"),
                "image",
              ),
            )
            .join("") +
          "</div>",
      )
      .join("") +
    "</section>" +
    (canEdit() ? '<aside class="ideaDock" aria-label="创意反馈">' + ideaFeedback() + '</aside></div>' : "")
  );
}
const lock = s => btn("lock",ic(s.locked?"lock":"unlock"),s.locked?"active icon":"icon",
  s.locked?"解锁场景":"锁定场景");
function subtitleHelp() {
  return p.burnSubtitles
    ? "试制和成片会显示字幕。原片已有字幕时建议关闭。"
    : "不额外叠加字幕，仍可单独下载 SRT。";
}
const rhythms = {low:"低频", normal:"正常", high:"高频"};
const rhythmHints = {
  low:"开场、转场和关键动作配音效，其他地方多留白。",
  normal:"跟随主要动作，按画面位置安排音效，给口播留出空间。",
  high:"主要动作之外，为次级动作和连贯操作增加轻音效。",
};
function musicHelp() {
  return p.generateBgm ? "按内容和节奏设计原创配乐，自动平衡人声与音乐。" : "保留原片声音和动作音效，不额外配乐。";
}
function soundSettings() {
  const disabled = canEdit() && !submitted() ? "" : "disabled";
  const current = p.sfxDensity || "normal";
  return `<div class="subtitleSetting">
    <div><b id="bgmLabel">生成背景音乐</b><small id="bgmHint">${musicHelp()}</small></div>
    <button type="button" role="switch" id="bgmSwitch" data-act="setBgm" aria-labelledby="bgmLabel"
      aria-describedby="bgmHint" aria-checked="${!!p.generateBgm}" ${disabled}></button>
  </div>
  <div class="subtitleSetting">
    <div><b id="sfxLabel">音效节奏</b><small id="sfxHint">${rhythmHints[current]}</small></div>
    <div class="sfxOptions" role="group" aria-labelledby="sfxLabel" aria-describedby="sfxHint">
      ${Object.entries(rhythms).map(([key,name]) =>
        `<button type="button" data-act="setSfxDensity:${key}" aria-pressed="${key===current}" ${disabled}>${name}</button>`).join("")}
    </div>
  </div>`;
}
function subtitleSetting() {
  return `<div class="subtitleSetting">
    <div><b id="subtitleLabel">生成字幕</b><small id="subtitleHint">${subtitleHelp()}</small></div>
    <button type="button" role="switch" id="subtitleSwitch" data-act="setSubtitles"
      aria-labelledby="subtitleLabel" aria-describedby="subtitleHint" aria-checked="${!!p.burnSubtitles}"
      ${canEdit() && !submitted() ? "" : "disabled"}></button>
  </div>`;
}
// Reuse only the confirmed board already on this page. Delivery receipts
// indicate queue state, never how many frames the renderer has finished.
let packView;
const showPackaging = () =>
  p.stage === "production" && !["failed","offline","local"].includes(p.relayStatus) && (WorkUI.active(p.relayStatus) ||
    p.productionProgress?.percent > 0);
function updatePackaging(status) {
  const panel = $(".packView");
  if (!panel) return;
  const bar = panel.querySelector("progress");
  const percent = status ? status.percent : 0;
  panel.querySelector(".packPhase").textContent = status?.label || "分镜已确认 · 等待制作";
  panel.querySelector(".packPercent").textContent = percent == null ? "已暂停" : (status?.estimated ? "预估 " : "总进度 ") + percent + "%";
  if (percent != null) bar.value = percent;
  bar.hidden = percent == null;
  panel.querySelector('[role="status"]').textContent = percent == null ? "" :
    status?.activity || (percent > 0 ? "审阅版完成后本页自动更新。" : notice());
  packView?.update(status?.sid);
}
function productionNotice() {
  if (p.stage !== "production") return "";
  const message = '<div class="hint" role="status">' + esc(notice()) + "</div>";
  if (!showPackaging()) return message;
  return `<section class="packView">
    <div class="row split"><h2>特效包装</h2><small>已确认 ${p.scenes.length} 镜 · ${p.burnSubtitles ? "生成字幕" : "不叠加字幕"} · ${p.generateBgm ? "生成配乐" : "不加配乐"} · ${rhythms[p.sfxDensity || "normal"]}音效</small></div>
    <div class="workMeter">
      <div class="row split"><span class="packPhase"></span><strong class="packPercent"></strong></div>
      <progress max="100" value="0" aria-label="特效包装总进度"></progress>
    </div>
    <canvas width="1080" height="616" aria-label="本项目已确认分镜的合成示意"></canvas>
    <div role="status">${esc(notice())}</div>
  </section>`;
}
// Browsing or filtering the list must not restart the animation or change
// the sequence of the approved shots.
function refreshShotList() {
  if (!$(".packView, .projectProof")) return draw();
  const next = document.createElement("template");
  next.innerHTML = board();
  $(".board").replaceWith(next.content.querySelector(".board"));
}
const missing = a => a.need && !a.assets.length;
function shotMarker(a) {
  if (a.locked) return ic("lock");
  if (missing(a)) return '<span class="amber">◷</span>';
  return pending().some(n => n.sid === a.id) ? '<b class="amber">●</b>' : "<b></b>";
}
function filterTabs() {
  const counts = [p.scenes.length,p.scenes.filter(missing).length,p.scenes.filter(s=>s.locked).length];
  return ["全部","待补素材","已锁定"].map((name,i)=>
    `<button data-act="filter:${i}" aria-pressed="${i===filter}">${name} ${counts[i]}</button>`).join("");
}
function updateMarker() {
  $(".shotFilters").innerHTML=filterTabs();
  const row = $(".shot.active");
  const shots = $(".shots");
  if (!matchesFilter(clip())) {
    row?.remove();
    if (!shots.querySelector(".shot, .empty"))
      shots.insertAdjacentHTML("beforeend", wait("暂无匹配分镜", ""));
  } else if (row) {
    row.lastElementChild.outerHTML = shotMarker(clip());
  } else {
    // Removing the last attachment can put this shot back in the filtered list.
    shots.querySelector(".empty")?.remove();
    const next = $$(".shots .shot").find(el => +el.dataset.act.split(":")[1] > idx);
    (next || shots).insertAdjacentHTML(next ? "beforebegin" : "beforeend", shotRow(clip(), idx));
  }
}
function assetRows(s, editable) {
  return (s.need
      ? '<p class="' +
        (missing(s) ? "amber" : "green") +
        '">' +
        esc(s.need) +
        "</p>"
      : "") +
    s.assets
      .map(
        (a, i) =>
          '<div class="row split">' + linkFor(a) +
          (editable ? btn("detach:" + i, "移除") : "") +
          "</div>",
      )
      .join("");
}
function inspectorScroll() {
  const body = $("main .inspectorBody");
  return body?.clientHeight ? body : $("main aside");
}
function refreshAssets() {
  const pane = inspectorScroll();
  const top = pane.scrollTop;
  const bottom = pane.scrollHeight - pane.clientHeight - top < 2 && top > 0;
  $(".shotAssets").innerHTML = assetRows(clip(), true);
  updateMarker();
  pane.scrollTop = bottom ? pane.scrollHeight : top;
}
const matchesFilter = a => filter === 1 ? missing(a) : filter === 2 ? a.locked : true;
function shotRow(a, i) {
  if (!matchesFilter(a)) return "";
  return (
    '<div role="button" tabindex="0" data-act="shot:' +
    i +
    '" class="shot ' +
    (i === idx ? "active" : "") +
    '"><span>' +
    esc(a.id) +
    "</span>" +
    img(a.image) +
    '<div><div class="row"><time>' +
    tm(a.start) +
    " – " +
    tm(a.end) +
    '</time><span class="kind">' +
    esc(a.kind) +
    "</span></div><p>" +
    esc(a.text) +
    "</p>" +
    "</div>" +
    shotMarker(a) +
    "</div>"
  );
}
function board() {
  if (!p.scenes.length)
    return proofPending() ? taskNotice() : wait("已确认「" + esc(p.ideas[choice].name) + "」", esc(notice()));
  const s = clip(),
    editable = canEdit() && !s.locked && !submitted();
  const rows = p.scenes.map(shotRow).join("");
  return (
    (submitted() ? taskNotice() : "") +
    productionNotice() +
    '<section class="board"><div class="shots"><div class="row split tools"><div class="row"><h2>分镜脚本</h2><small>' +
    p.scenes.length +
    ' 个场景</small></div>' +
    '<details class="deskPopup productionOptions"><summary>' + ic("options") + '制作选项</summary>' +
    '<div class="popupBody">' + subtitleSetting() + soundSettings() + '</div></details></div>' +
    '<div class="shotFilters" role="group" aria-label="筛选分镜">' + filterTabs() + '</div>' +
    (rows || wait("暂无匹配分镜", "")) +
    '</div><aside><div class="row split"><h2>场景 ' +
    esc(s.id) +
    "</h2>" +
    (canEdit() && !submitted() ? lock(s) : "") +
    '</div><div class="inspectorBody">' +
    btn("enlarge", img(s.image), "image","放大查看分镜") +
    '<div class="sceneTransport">' +
    (canEdit() && !submitted() ? btn("trial",ic("play"),"icon","动态分镜预演") : "") +
    `<time>${tm(s.start)} – ${tm(s.end)}</time><span class="sceneTrack" aria-hidden="true"
      style="--start:${100*s.start/p.duration}%;--span:${100*(s.end-s.start)/p.duration}%"></span>` +
    btn("enlarge", ic("expand"),"icon","全屏查看分镜") + '</div>' +
    '<details class="sceneDesign"><summary><b>画面设计</b><span>' + esc(s.description) +
    '</span></summary><p>' + esc(s.description) + '</p><div class="sceneWords">对应口播　' + esc(s.text) + '</div>' +
    (s.miniature ? '<div class="sceneWords">' + esc(s.miniature.method + "　" + s.miniature.subject + " · " + s.miniature.action + " → " + s.miniature.result) +
      '</div><div class="sceneWords">运镜　' + esc(s.miniature.camera) + '</div>' : "") +
    (s.beats || [])
      .map(
        ([t, v]) =>
          '<div class="beat"><time>' +
          Number(t).toFixed(1) +
          "s</time>" +
          esc(v) +
          "</div>",
      )
      .join("") +
    '</details>' +
    (s.camera && s.cameraFrames?.length ? btn("camera","<b>人物运镜</b><span>"+esc(zoomRange(s.camera))+"</span>","cameraSummary","查看人物运镜") : "") +
    '<details class="sceneMaterials" ' + (missing(s)||s.assets.length?"open":"") + '><summary>补充素材</summary>' +
    '<div class="shotAssets">' + assetRows(s, editable) + '</div>' +
    (editable ? '<div class="resource-direct" data-resource="direct">' + controls("direct") + '</div>' : "") +
    '</details>' + (editable || submitted() ? comments() : "") +
    "</div>" + (editable ? form("写下这个镜头的修改意见…") : "") +
    "</aside></section>"
  );
}
function composition(s) {
  const cam = p.versions.find(v => v.id === p.active)?.timeline?.find(t => t.sid === s.id)?.camera;
  if (!cam) return "";
  const name = cam.window ? zoomRange(cam) : (
    cam.keys.some(k => k.slice(1).some((v,i) => v !== cam.keys[0][i+1])) ? "运镜" : "固定取景"
  );
  return '<hr><h3>人物构图　<small>' + esc(name) + '</small></h3><p>' + esc(cam.label) + '</p>';
}
function inspector() {
  const s = clip(),
    notes = pending().filter((n) => n.sid === s.id);
  $("#inspect").innerHTML =
    '<div class="row split"><h2>场景 ' +
    esc(s.id) +
    "</h2>" +
    (submitted() ? "" : lock(s)) +
    '</div><div class="inspectorBody"><time>' +
    tm(s.start) +
    " – " +
    tm(s.end) +
    "</time><hr><div><h3>对应口播</h3><p>" +
    esc(s.text) +
    "</p></div>" + composition(s) + "<hr><h3>画面批注　<small id='noteCount'>" +
    notes.length +
    "</small></h3>" +
    comments() + "</div>" +
    (submitted()
      ? proofPending() ? '<div class="projectProof proofMini"></div>' :
        '<div class="batch-message" role="status">' + esc(notice()) + '</div>'
      : s.locked
      ? '<p class="muted">如需修改，请先解锁。</p>'
      : form("暂停后输入意见，可圈选画面…"));
  $('[data-act="pen"]').disabled = submitted();
  showProjectProof();
  $("#number").textContent = (idx + 1) + " / " + p.scenes.length;
  $$(".strip button").forEach((b, i) =>
    b.classList.toggle("active", i === idx),
  );
}
function mark() {
  $("#marquee").innerHTML = box
    ? '<div class="mark" style="left:' +
      box[0] * 100 +
      "%;top:" +
      box[1] * 100 +
      "%;width:" +
      (box[2] - box[0]) * 100 +
      "%;height:" +
      (box[3] - box[1]) * 100 +
      '%"><b>1</b></div>'
    : "";
  $("#marquee").style.pointerEvents = marking ? "auto" : "none";
  $('[data-act="pen"]').classList.toggle("active", marking);
}
function tick() {
  const v = vid();
  at = Math.min(v.currentTime, p.duration - 0.001);
  const i = p.scenes.findIndex((s) => at >= s.start && at < s.end);
  if (i >= 0 && idx !== i) {
    saveDraft();
    idx = i;
    box = null;
    mark();
    inspector();
    // Follow only the horizontal timeline. The player must stay put on a phone.
    const rail = $(".strip"), active = $(".strip .active");
    if (rail && active) {
      const view = rail.getBoundingClientRect(), card = active.getBoundingClientRect();
      if (card.left < view.left) rail.scrollLeft += card.left - view.left - 12;
      else if (card.right > view.right) rail.scrollLeft += card.right - view.right + 12;
    }
  }
  $("#clock").textContent = tm(at) + " / " + tm(p.duration);
  const progress = $("#seek");
  progress.value = at;
  progress.style.setProperty("--played", (progress.valueAsNumber / p.duration) * 100 + "%");
}
function seek(t) {
  vid().pause();
  box = null;
  mark();
  vid().currentTime = t;
  tick();
}
function review() {
  const v = p.versions.find((v) => v.id === p.active);
  $("main").innerHTML =
    reviewTools(v) + '<section class="review"><div class="player"><div class="wall"><div class="screen" style="--screen-ratio:' + p.width / p.height +
    '"><video id="video" playsinline preload="auto" poster="' + esc(p.scenes[0].image) + '" src="' +
    esc(v.file) +
    '"></video><div id="marquee"></div></div></div><input id="seek" aria-label="播放位置" type="range" min="0" step=".001" max="' +
    p.duration +
    '"><div class="row transport">' +
    btn("back", ic("prev"), "icon", "上一个场景") +
    btn("play", ic("play"), "icon", "播放或暂停") +
    btn("next", ic("next"), "icon", "下一场景") +
    '<time id="clock"></time><span class="fill"></span>' +
    btn("pen", ic("pen") + " 圈选批注", "outline") +
    btn("rate", "1×") +
    btn("full", ic("expand"), "icon", "全屏") +
    '</div></div><aside id="inspect"></aside></section><section class="strip"><h3>分镜　<small id="number"></small></h3><div class="row">' +
    p.scenes
      .map((s, i) =>
        btn(
          "skip:" + i,
          img(s.image) + "<span>" + tm(s.start) + " – " + tm(s.end) + "</span>",
        ),
      )
      .join("") +
    "</div></section>";
  const el = vid();
  el.onloadedmetadata = () => seek(at);
  el.onerror = () => toast("视频读取失败，请检查 MP4 编码和项目文件");
  el.ontimeupdate = tick;
  el.onclick = () => act("play");
  el.onplay = () => {
    marking = false;
    box = null;
    mark();
    $('[data-act="play"]').innerHTML = ic("pause");
  };
  el.onpause = () => {
    $('[data-act="play"]').innerHTML = ic("play");
  };
  $("#seek").oninput = (e) => seek(+e.target.value);
  const m = $("#marquee"),
    pos = (e) => {
      const r = m.getBoundingClientRect();
      return [
        Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
        Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)),
      ];
    };
  m.onpointerdown = (e) => {
    drag = pos(e);
    m.setPointerCapture(e.pointerId);
  };
  m.onpointermove = (e) => {
    if (!drag) return;
    const [x, y] = pos(e);
    box = [
      Math.min(drag[0], x),
      Math.min(drag[1], y),
      Math.max(drag[0], x),
      Math.max(drag[1], y),
    ];
    mark();
  };
  m.onpointerup = (e) => {
    m.onpointermove(e);
    drag = null;
    if (box[2] - box[0] < 0.008 || box[3] - box[1] < 0.008) box = null;
    mark();
    $("main textarea")?.focus({preventScroll:true});
  };
  m.onpointercancel = () => {
    drag = null;
  };
  inspector();
  mark();
}
function draw() {
  if (tab !== 0 && location.hash === "#ideas")
    history.replaceState(null, "", location.pathname + location.search);
  const previous = vid();
  if (previous) {
    // Late metadata and time events must not update a different tab or player.
    previous.onloadedmetadata = previous.ontimeupdate = previous.onerror =
      previous.onplay = previous.onpause = null;
    previous.pause();
  }
  packView?.destroy();
  packView = null;
  header();
  if (tab === 2) return review();
  if (showPackaging()) filter = 0;
  $("main").innerHTML = tab === 0 ? ideas() : board();
  showProjectProof();
  const canvas = $(".packView canvas");
  if (canvas) {
    updatePackaging(p.productionProgress);
    const shots = p.scenes.map((scene, i) => {
      const img = $(`.board .shot[data-act="shot:${i}"] img`);
      if (!img || !/^boards\/[^/]+\.(png|jpe?g|webp)$/i.test(scene.image) ||
          !localImage(scene.image) || img.src !== new URL(scene.image.split("/").map(encodeURIComponent).join("/") + "?r=" + images, location.href).href)
        return {scene, img:new Image()};
      return {scene, img};
    });
    import("/rough-view.js").then(({mountPackaging}) => {
      if (canvas.isConnected) packView = mountPackaging(canvas, shots, p);
    }).catch(() => { canvas.hidden = true; });
  }
}
async function act(action) {
  const [k, id, j] = action.split(":"),
    s = clip();
  if (importing) return toast("正在添加素材，请稍候。");
  if (k === "ideaSize") return setIdeaSize(id);
  saveDraft();
  if (busy || submitting) return;
  if (k === "rollback") return confirmStageChange(id);
  if (k === "cancelRollback") return $("dialog").close();
  if (k === "confirmRollback") return changeStage(id,j);
  if (k === "setSfxDensity" || k === "setBgm") {
    if (tab !== 1 || !canEdit() || submitted()) return;
    if (k === "setBgm") {
      if (await send({op:k, enabled:!p.generateBgm})) {
        $("#bgmSwitch").setAttribute("aria-checked", String(p.generateBgm));
        $("#bgmHint").textContent = musicHelp();
        toast(p.generateBgm ? "已开启背景音乐" : "已关闭背景音乐");
      }
    } else if (id !== (p.sfxDensity || "normal") && await send({op:k, density:id})) {
      $$(".sfxOptions button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.act === k+":"+p.sfxDensity)));
      $("#sfxHint").textContent = rhythmHints[p.sfxDensity];
      toast("音效节奏已设为" + rhythms[p.sfxDensity]);
    }
    return;
  }
  if (k === "setSubtitles") {
    if (tab !== 1 || !canEdit() || submitted()) return;
    if (await send({ op:k, enabled:!p.burnSubtitles })) {
      $("#subtitleSwitch").setAttribute("aria-checked", String(p.burnSubtitles));
      $("#subtitleHint").textContent = subtitleHelp();
      toast(p.burnSubtitles ? "已开启全片字幕" : "已关闭全片字幕");
    }
    return;
  }
  if (["trial","audit","template","cover"].includes(k)) return toolsAction(k);
  if (k === "retryRelay") {
    if (!retryButton()) return;
    toast("正在提交给助手…");
    if (await send({op:k, notify:true, task:p.relayTask, attempt:p.relayAttempt})) {
      if (tab !== latest()) tab = latest();
      refreshBatch();
      if (p.relayTask) toast(notice());
    }
    return;
  }
  if (k === "batch") return batchPanel();
  if (reopenOps.includes(k)) {
    if (busy || submitting || !confirm("保留所有意见并重新编辑？上一批指令将失效，已经发送的消息仍会留在对话中。")) return;
    if (await send({op: k})) {
      $("dialog").close();
      refreshBatch();
      toast("意见已保留，编辑完成后请重新统一提交。");
    }
    return;
  }
  if (k === "lock" && !s.locked && dirty(slot())) return toast("请先保存或清空该镜头的意见和附件。");
  const advancing = ["choose", "approve", "restore"].includes(k);
  if (advancing || submitOps.includes(k)) {
    if (!canEdit() || submitted()) return;
    vid()?.pause();
    if (tab > 0 && dirty("whole")) {
      globalPanel();
      return toast("有未保存的全片意见，请先保存或清空。");
    }
    const draft = (tab ? p.scenes : p.ideas).findIndex((v,i) => dirty(tab + "-" + (tab ? v.id : i)));
    if (draft >= 0) {
      $("dialog").close();
      if (tab === 2) seek(p.scenes[draft].start);
      else if (tab === 0) selectIdea(draft);
      else {
        filter = 0;
        idx = draft;
        draw();
      }
      $("main textarea")?.focus();
      return toast("还有未保存的修改意见，请先保存或清空。");
    }
  }
  if (k === submitOps[tab]) {
    if (!pending().length) return;
    submitting = true;
    marking = false;
    box = null;
    if (tab === 2) mark();
    refreshBatch();
    const ok = await send({op: k, notify: true});
    submitting = false;
    refreshBatch();
    if (ok && tab !== 2 && proofPending()) scrollTo(0, 0);
    if (ok && batchFor(p)) toast(notice());
    return;
  }
  if (k === "global") return globalPanel();
  if (k === "camera") return modal(cameraPanel(s));
  if (k === "detach" || k === "discard" || k === "withdraw") {
    const assets = k === "detach" ? [s.assets[id]] : p.notes.find(n => n.id === id)?.assets || [];
    const used = new Set([...batches].flatMap(([name,b]) =>
      Object.values(Resources.used(b.refs, drafts[name] || "")).flat()));
    if (assets.some(a => used.has(a.file))) {
      const msg = "未保存的意见正在引用这份素材，请先保存意见或删除引用。";
      return $("dialog").open && $("#whole-form") ? statusFor($("#whole-form"),msg,true) : toast(msg);
    }
  }
  if (k === "withdraw") {
    if (await send({ op: "discard", id })) {
      header();
      globalPanel();
    }
    return;
  }
  if (k === "tab") {
    if (submitting) return;
    tab = +id;
    filter = 0;
    idx = 0;
    at = 0;
    box = null;
    marking = false;
    draw();
    scrollTo(0, 0);
    return;
  }
  if (k === "select") {
    if (!canEdit()) return toast("风格已确认");
    return selectIdea(+id);
  }
  if (k === "zoom")
    return modal(
      "<h2>" +
        esc(p.ideas[id].name) +
        " · " +
        esc(p.slots[j]) +
        "</h2>" +
        img(p.ideas[id].images[j]),
    );
  if (k === "enlarge") return modal(img(s.image));
  if (k === "filter") {
    filter = +id;
    const i = p.scenes.findIndex(
      (a) => !filter || (filter === 1 ? a.need && !a.assets.length : a.locked),
    );
    if (i >= 0) idx = i;
    refreshShotList();
    $(".shotFilters").scrollIntoView({block:"nearest"});
    return;
  }
  if (k === "shot") {
    idx = +id;
    return refreshShotList();
  }
  if (k === "skip" || k === "next" || k === "back")
    return seek(
      p.scenes[
        k === "skip"
          ? +id
          : Math.min(
              p.scenes.length - 1,
              Math.max(0, idx + (k === "back" ? -1 : 1)),
            )
      ].start,
    );
  if (k === "jump") {
    const n = p.notes.find((n) => n.id === id);
    seek(n.time);
    box = n.box;
    mark();
    return;
  }
  if (k === "play")
    return vid().paused
      ? vid()
          .play()
          .catch((e) => toast(e.message))
      : vid().pause();
  if (k === "pen") {
    if (s.locked) return toast("请先解锁场景");
    vid().pause();
    marking = !marking;
    box = null;
    mark();
    return;
  }
  if (k === "full") return $(".wall").requestFullscreen();
  if (k === "rate") {
    let x = vid().playbackRate;
    vid().playbackRate = x === 2 ? 0.5 : x + 0.5;
    $('[data-act="rate"]').textContent = vid().playbackRate + "×";
    return;
  }
  const notify = k === "choose" || k === "approve";
  if (k === "restore" && !confirm("切换至另一版审片视频？")) return;
  if (notify) toast("正在保存并提交给助手…");
  const ok =
    k === "detach"
      ? await send({ sid: s.id, file: s.assets[id].file }, "detach")
      : await send({
          op: k,
          notify,
          id,
          choice,
          sid: s?.id,
        });
  if (!ok) return;
  if (k === "choose" || k === "approve") {
    tab = 1;
    scrollTo(0, 0);
  }
  if (k === "lock" && tab === 1) {
    const next = document.createElement("template");
    next.innerHTML = board();
    const pane = $(".board aside");
    const top = inspectorScroll().scrollTop;
    pane.replaceChildren(...next.content.querySelector("aside").childNodes);
    inspectorScroll().scrollTop = top;
    return updateMarker();
  }
  if (k === "detach") return refreshAssets();
  if (k === "discard") return refreshFeedback();
  if (notify && p.relayTask) toast(notice());
  if (tab === 2 && k !== "restore") {
    header();
    inspector();
  } else draw();
}
document.onclick = (e) => {
  const b = e.target.closest("[data-act]");
  if (b) act(b.dataset.act);
};
document.onkeydown = (e) => {
  if (e.key === "Enter" && e.target.matches(".shot")) e.target.click();
};
document.onfocusin = (e) => {
  if (e.target.matches("textarea")) vid()?.pause();
};
document.onsubmit = async (e) => {
  const host = e.target;
  if (!host.matches(".feedback")) return;
  e.preventDefault();
  if (busy || submitting || importing || !canEdit() || submitted()) return;
  vid()?.pause();
  const id = host.dataset.resource, field = host.querySelector("textarea");
  const text = field.value.trim();
  if (!text) return statusFor(host,"请填写修改意见。",true);
  const {files,refs} = batch(id);
  const note = {op:"note",text,tokens:files.map(m => m.token),mentions:Resources.used(refs,text)};
  if (id === "whole") note.scope = "global";
  else Object.assign(note,{choice,sid:clip()?.id,time:at,box});
  field.readOnly = true;
  const ok = await send(note);
  field.readOnly = false;
  if (!ok) return statusFor(host,$("#toast").textContent || "保存失败，请重试。",true);
  files.forEach(m => Resources.forget(m.token));
  batches.delete(id);
  delete drafts[id];
  if (id === "whole") {
    const y = scrollY;
    $("dialog").close();
    header();
    scrollTo(scrollX, y);
    toast("全片意见已保存。全部标完后，点击底部「提交修改」。");
  } else {
    toast("意见已保存。全部标完后，点击底部「提交修改」。");
    refreshFeedback(host);
    if (tab === 2) {
      box = null;
      marking = false;
      mark();
    }
  }
};
// Restore local edits only within the tab and the exact project revision left.
const deskKey = "sixultra.editor:"+location.pathname;
function rememberDesk() {
  if (!p || busy || importing || submitting) return false;
  saveDraft();
  try {
    sessionStorage.setItem(deskKey, JSON.stringify({
      revision:p.revision,stage:p.stage,active:p.active,title:p.title,
      tab,idx,choice,at,box,filter,drafts,batches:[...batches],scroll:scrollY
    }));
    return true;
  } catch {
    return ![...Object.keys(drafts),...batches.keys()].some(dirty);
  }
}
Workspace.beforeLeave(()=>{
  if(rememberDesk()) return true;
  toast(busy || importing || submitting ? "正在保存，请稍后切换。" : "有未保存的批注，请先保存后切换。");
  return false;
});
window.addEventListener("pagehide",rememberDesk);
function resumeDesk() {
  try {
    const state = JSON.parse(sessionStorage.getItem(deskKey));
    sessionStorage.removeItem(deskKey);
    if (!state || state.title!==p.title || state.stage!==p.stage || state.active!==p.active ||
        state.revision!==p.revision || state.tab>latest() || location.hash==="#ideas" && state.tab!==0) return;
    ({tab,idx,choice,at,box,filter,drafts}=state);
    for (const [id,items] of state.batches) batches.set(id,items);
    if(state.scroll) requestAnimationFrame(()=>scrollTo(0,state.scroll));
  } catch { /* Unavailable storage should not block opening a project. */ }
}
async function loadProject() {
  try {
    p = await WorkUI.readStatus("project");
  } catch {
    const msg = document.createElement("p");
    msg.className = "hint";
    msg.textContent = "暂时无法读取项目，4 秒后重试。";
    $("main").replaceChildren(msg);
    setTimeout(loadProject,4000);
    return;
  }
  images = p.revision;
  tab = location.hash === "#ideas" && p.ideas.length ? 0 : latest();
  choice = p.selected ?? p.stageReturn?.choice ?? 0;
  resumeDesk();
  draw();
}
document.addEventListener("DOMContentLoaded",loadProject);

// Only follow a confirmed handoff. Never reset an editor or replace unsaved notes.
let following = false;
async function followProject() {
  if (
    following ||
    busy ||
    !p ||
    !(p.relayTask && tab === latest()) ||
    document.hidden ||
    ($("dialog").open && !submitted())
  )
    return;
  following = true;
  const before = p, beforeTab = tab;
  let latestState;
  try {
    latestState = await WorkUI.readStatus("project");
    if (
      busy ||
      p !== before ||
      tab !== beforeTab ||
      ($("dialog").open && !submitted()) ||
      latestState.title !== p.title ||
      latestState.revision < p.revision
    )
      return;
    if (latestState.revision === p.revision && latestState.relayStatus === p.relayStatus) {
      p.taskProgress = latestState.taskProgress;
      WorkUI.update($("main .projectProof"),p.taskProgress);
      const stalled = $("main .proofDisconnected");
      if (stalled) {
        stalled.classList.remove("proofDisconnected");
        stalled.querySelector(".proofStatus button")?.remove();
        stalled.querySelector(".proofStatus").firstChild.textContent = notice();
      }
      if (p.stage === "production" && latestState.stage === p.stage) {
        const wasShowing = showPackaging();
        p.productionProgress = latestState.productionProgress;
        if (wasShowing !== showPackaging()) draw();
        else updatePackaging(p.productionProgress);
      }
      return;
    }
    p = latestState;
    images = p.revision;
    if (beforeTab === 0 && before.ideaSubmission) {
      if ($("dialog").open) $("dialog").close();
      draw();
      if (!p.ideaSubmission) toast(pending().length ? "创意意见已恢复编辑。" : "提案修订 100% · 请确认创意。");
      return;
    }
    if (beforeTab === 1 && before.boardSubmission) {
      if ($("dialog").open) $("dialog").close();
      idx = Math.max(0,p.scenes.findIndex(s => s.id === before.scenes[idx]?.id));
      draw();
      if (!p.boardSubmission) toast(pending().length ? "本轮意见已恢复编辑。" : "分镜修订 100% · 请检查后确认。");
      return;
    }
    if (beforeTab === 2) {
      if ($("dialog").open) $("dialog").close();
      if (before.active !== p.active) {
        box = null;
        marking = false;
        draw();
        toast("审阅版修订 100% · 已保留审阅位置。");
      } else {
        header();
        inspector();
      }
      return;
    }
    if (before.stage === "production" && p.stage === "review" && p.active)
      toast("特效包装 100% · 审阅版已就绪");
    if (before.stage === "analysis" && p.stage === "ideas") toast("创意提案 100% · 请选择方案");
    if (before.stage === "directed" && p.stage === "board") toast("分镜设计 100% · 请确认分镜");
    tab = latest();
    idx = 0;
    choice = p.selected ?? p.stageReturn?.choice ?? 0;
    filter = 0;
    draw();
  } catch (error) {
    if (latestState) {
      console.error(error);
      toast("项目状态已收到，页面显示异常，请刷新。");
      return;
    }
    const panel = $("main .projectProof .proofPanel");
    if (panel && before === p && beforeTab === tab) {
      panel.classList.add("proofDisconnected");
      const status = panel.querySelector(".proofStatus");
      status.firstChild.textContent = "暂时无法同步进度，每 4 秒自动重试。";
      if (!status.querySelector("button")) {
        const retry = document.createElement("button");
        retry.type = "button";
        retry.textContent = "立即重试";
        retry.onclick = followProject;
        status.lastChild.before(retry);
      }
    }
  } finally {
    following = false;
  }
}
setInterval(followProject,4000);
window.addEventListener("online",followProject);
document.addEventListener("visibilitychange",followProject);
