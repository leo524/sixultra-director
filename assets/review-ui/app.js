const $ = (q) => document.querySelector(q),
  $$ = (q) => [...document.querySelectorAll(q)];
const path = {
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
const img = (url, alt = "") =>
  '<img alt="' +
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
  ? btn("retryRelay", p.relayStatus ? "重试发送" : "发送到对话 · " + taskName(), "primary")
  : "";
function refreshBatch() {
  if (tab !== 2) return draw();
  header();
  inspector();
}
function notice() {
  if (submitting) return "正在提交到原对话…";
  const result = {
    analysis: "提案就绪后本页自动更新。",
    ideas: "修改完成后在这里重新选择创意。",
    directed: "分镜完成后本页自动更新。",
    board: "修改完成后仍需你确认分镜。",
    production: "审阅版完成后本页自动更新。",
    review: "新版会自动载入，当前仍可播放。",
  }[p.relayTask];
  return relayMessage(p.relayStatus, result || "本页将自动更新。");
}
function batchPanel() {
  vid()?.pause();
  const notes = pending();
  modal('<section class="whole"><h2>' + (submitted() ? "已提交" : "待提交") +
    '的意见 · ' + notes.length + '</h2><p>' +
    (submitted() ? esc(notice()) : tab === 0 ? "一起提交两套方案的修改意见，完成后再选择创意。" : "全片和逐镜意见将一起发回原对话，锁定镜头保持不变。") +
    '</p>' + notes.map(n => '<div class="note"><b>' +
    (n.stage === "ideas" ? "方案 " + (n.choice ? "B" : "A") : n.scope === "global" ? "全片" : "场景 " + esc(n.sid) + (n.time == null ? "" : " · " + tm(n.time)) + (n.box ? " · 已圈选" : "")) +
    '</b><p>' + esc(n.text) + '</p></div>').join("") +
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
function form(placeholder) {
  return (
    '<form><textarea rows="2" aria-label="修改意见" maxlength="3000" placeholder="' +
    esc(placeholder) +
    '" required>' +
    esc(drafts[slot()] || "") +
    '</textarea><button title="保存意见" aria-label="保存意见">' +
    "保存" +
    "</button></form>"
  );
}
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
      : '<form id="whole-form"><textarea maxlength="3000" rows="4" required aria-label="全片修改意见" placeholder="例如，减少连续推近，讲故事时多保留人物手势。">' +
        esc(drafts.whole || "") +
        '</textarea><button class="primary">保存全片意见</button></form>') +
    notes
      .map(
        (n) =>
          '<div class="note"><div class="row split"><b>' +
          (n.handled ? "已处理" : "待处理") +
          "</b>" +
          (n.handled ? "" : btn("withdraw:" + n.id, "撤回", "muted")) +
          "</div><p>" +
          esc(n.text) +
          "</p></div>",
      )
      .join("") +
    "</section>";
  if ($("dialog").open) $("#modal").innerHTML = body;
  else modal(body);
  $("#whole-form textarea")?.focus();
}
document.addEventListener("input", (e) => {
  if (e.target.closest("#whole-form")) drafts.whole = e.target.value;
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
function cameraPanel(s, large = false) {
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
        (large
          ? "<small>+" + f.at.toFixed(2) + "s　" + position + "</small>"
          : "") +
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
  if (large)
    return (
      '<section class="camLarge">' +
      details +
      '<div class="camStrip">' +
      frames +
      '</div><p class="muted">只看人物底片。位移以画面宽高为基准，贴片保持独立。</p></section>'
    );
  return (
    '<div class="camPanel">' +
    details +
    btn("camera", frames, "camStrip", "放大查看人物运镜") +
    "</div>"
  );
}
function comments() {
  return pending()
    .filter((n) => (tab === 0 ? n.choice === choice : n.sid === clip().id))
    .map(
      (n) =>
        '<div class="note"><div class="row split">' +
        (n.time != null
          ? btn("jump:" + n.id, tm(n.time) + " · 定位", "when")
          : "待修改") +
        (submitted() ? "" : btn("discard:" + n.id, "撤回", "muted")) +
        "</div><p>" +
        esc(n.text) +
        "</p></div>",
    )
    .join("");
}
async function send(data, url = "action") {
  if (busy) return false;
  busy = true;
  const controls = $$("#action button:not(:disabled), #subtitleSwitch:not(:disabled)");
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
    busy = false;
    controls.forEach(b => b.disabled = false);
  }
}
function header() {
  $("#title").textContent = p.title;
  $('nav').innerHTML = sections
    .map(
      (s, i) =>
        '<button data-act="tab:' +
        i +
        '" class="' +
        (tab === i ? "cur" : "") +
        '" ' +
        (i > latest() ? "disabled" : "") +
        ">" +
        s +
        "</button>",
    )
    .join("");
  let actions =
    canEdit() && tab > 0
      ? btn(
          "global",
          "全片意见" + (globalCount() ? " · " + globalCount() : ""),
          globalCount() ? "active" : "outline",
        )
      : '<span class="saved muted">' + ic("save") + " 已保存</span>";
  if (submitted()) {
    actions = btn("batch", "本轮意见 · " + pending().length, "outline") +
      (retryButton() || '<span class="batch-state" role="status">' +
        (submitting ? "正在提交…" : ({
          queued: "已发送 · 等待更新", waiting: "已排队 · 待唤醒", sending: "正在发送…",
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
        btn(submitOps[tab], ic("send") + "统一提交修改", "primary", "统一提交修改");
    } else if (tab === 0) {
      actions += btn("choose", "确认创意，生成分镜", "primary");
    } else if (tab === 1) {
      actions += btn("approve", "确认分镜，开始制作", "primary");
    } else {
      actions += '<button type="button" data-act="submitReview" class="primary" title="先保存全片意见或画面批注" disabled>' +
        ic("send") + "统一提交修改</button>";
    }
  } else if (tab === latest() && p.relayTask && p.stage !== "analysis") {
    actions = retryButton() || '<span class="batch-state" role="status">' + esc(taskName()) + " · " +
      (p.relayStatus === "sending" ? "发送中" : p.relayStatus === "unknown" ? "待确认" : "已排队") + "</span>";
  } else if (tab < latest())
    actions += btn(
      "tab:" + latest(),
      "返回" + sections[latest()] + " →",
      "outline",
    );
  $("#action").innerHTML = actions;
  if(tab===2 && $('[data-act="template"]'))$('[data-act="template"]').disabled=templateBlocked();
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
    (submitted() ? '<div class="hint" role="status">' + esc(notice()) + '</div>' : '') +
    '<section class="ideas" data-size="' + ideaSize +
    '" style="--frame-ratio:' + (p.width / p.height) + '">' +
    '<div class="intro"><div><h1>' + (canEdit() ? "选择创意方向" : "创意提案") +
    '</h1><span class="muted">' +
    esc(p.category) +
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
    p.ideas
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
      .join("") +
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
    (canEdit()
      ? comments() + (submitted() ? "" :
        form(
          "给「" +
            p.ideas[choice].name +
            "」提修改意见，或说明想借用另一套的哪些元素",
        ))
      : "") +
    "</section>"
  );
}
const lock = (s) =>
  btn(
    "lock",
    ic("lock") + (s.locked ? "已锁定" : "锁定"),
    s.locked ? "active" : "outline",
  );
function subtitleHelp() {
  return p.burnSubtitles
    ? "试制和成片会显示字幕。原片已有字幕时建议关闭。"
    : "不额外叠加字幕，仍可单独下载 SRT。";
}
function subtitleSetting() {
  return `<div class="subtitleSetting">
    <div><b id="subtitleLabel">生成字幕</b><small id="subtitleHint">${subtitleHelp()}</small></div>
    <button type="button" role="switch" id="subtitleSwitch" data-act="setSubtitles"
      aria-labelledby="subtitleLabel" aria-describedby="subtitleHint" aria-checked="${!!p.burnSubtitles}"
      ${canEdit() && !submitted() ? "" : "disabled"}></button>
  </div>`;
}
function board() {
  if (!p.scenes.length)
    return wait("已确认「" + esc(p.ideas[choice].name) + "」", notice());
  const s = clip(),
    missing = (a) => a.need && !a.assets.length,
    editable = canEdit() && !s.locked && !submitted();
  let rows = p.scenes
    .map((a, i) => {
      if ((filter === 1 && !missing(a)) || (filter === 2 && !a.locked))
        return "";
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
        a.kind +
        "</span></div><p>" +
        esc(a.text) +
        "</p>" +
        (a.camera
          ? '<div class="camLine">' +
            esc(a.camera.label) +
            "　" +
            zoomRange(a.camera) +
            "</div>"
          : "") +
        "</div>" +
        (a.locked
          ? ic("lock")
          : missing(a)
            ? '<span class="amber">◷</span>'
            : pending().some((n) => n.sid === a.id)
              ? '<b class="amber">●</b>'
              : "<b></b>") +
        "</div>"
      );
    })
    .join("");
  return (
    (submitted() ? '<div class="hint">' + esc(notice()) + "</div>" : "") +
    (p.stage === "production"
      ? '<div class="hint">' + esc(notice()) + "</div>"
      : "") +
    '<section class="board"><div class="shots"><div class="row split tools"><div class="row"><h2>分镜脚本</h2><small>' +
    p.scenes.length +
    ' 个场景</small></div><div class="row">' +
    ["全部", "待补素材", "已锁定"]
      .map((x, i) => btn("filter:" + i, x, i === filter ? "active" : "outline"))
      .join("") +
    "</div></div>" +
    subtitleSetting() +
    (rows || wait("暂无匹配分镜", "")) +
    '</div><aside><div class="row split"><h2>场景 ' +
    esc(s.id) +
    "</h2>" +
    (canEdit() && !submitted() ? lock(s) : "") +
    "</div>" +
    btn("enlarge", img(s.image), "image") +
    (canEdit() && !submitted() ? btn("trial",ic("play")+" 动态分镜预演","outline") : "") +
    cameraPanel(s) +
    "<div><h3>画面设计</h3><p>" +
    esc(s.description) +
    "</p></div><div>" +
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
    "</div><hr><h3>补充素材</h3>" +
    (s.need
      ? '<p class="' +
        (missing(s) ? "amber" : "green") +
        '">' +
        esc(s.need) +
        "</p>"
      : "") +
    s.assets
      .map(
        (a, i) =>
          '<div class="row split"><a href="' +
          esc(a.file) +
          '" target="_blank" rel="noopener">' +
          esc(a.name) +
          " ↗</a>" +
          (editable ? btn("detach:" + i, "移除") : "") +
          "</div>",
      )
      .join("") +
    (editable
      ? '<label class="upload">＋ 添加图片或视频<input hidden type="file" accept="image/png,image/jpeg,image/webp,video/mp4,video/quicktime,video/webm"></label>' +
        comments() +
        form("修改这个分镜…")
      : submitted() ? comments() : "") +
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
    "</div><time>" +
    tm(s.start) +
    " – " +
    tm(s.end) +
    "</time><hr><div><h3>对应口播</h3><p>" +
    esc(s.text) +
    "</p></div>" + composition(s) + "<hr><h3>画面批注　<small>" +
    notes.length +
    "</small></h3>" +
    comments() +
    (submitted()
      ? '<div class="batch-message" role="status">' + notice() + '</div>'
      : s.locked
      ? '<p class="muted">如需修改，请先解锁。</p>'
      : form("暂停后输入意见，可圈选画面…"));
  $('[data-act="pen"]').disabled = submitted();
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
  $("#seek").value = at;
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
    reviewTools(v) + '<section class="review"><div class="player"><div class="wall"><div class="screen" style="--screen-ratio:' + p.width / p.height + ';width:min(100%,calc((100vh - 355px) * ' +
    p.width / p.height +
    "));aspect-ratio:" +
    p.width +
    "/" +
    p.height +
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
    $("textarea")?.focus();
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
  header();
  if (tab === 2) return review();
  $("main").innerHTML = tab === 0 ? ideas() : board();
}
async function act(action) {
  const [k, id, j] = action.split(":"),
    s = clip();
  if (k === "ideaSize") return setIdeaSize(id);
  saveDraft();
  if (busy || submitting) return;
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
    toast("正在发送到原对话…");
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
  const advancing = ["choose", "approve", "restore"].includes(k);
  if (advancing || submitOps.includes(k)) {
    if (!canEdit() || submitted()) return;
    vid()?.pause();
    if (tab > 0 && drafts.whole?.trim()) {
      globalPanel();
      return toast("有未保存的全片意见，请先保存或清空。");
    }
    const draft = (tab ? p.scenes : p.ideas).findIndex((v,i) => drafts[tab + "-" + (tab ? v.id : i)]?.trim());
    if (draft >= 0) {
      $("dialog").close();
      if (tab === 2) seek(p.scenes[draft].start);
      else {
        if (tab === 1) { filter = 0; idx = draft; }
        else choice = draft;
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
    if (ok && batchFor(p)) toast(notice());
    return;
  }
  if (k === "global") return globalPanel();
  if (k === "camera") return modal(cameraPanel(s, true));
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
    choice = +id;
    return draw();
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
    return draw();
  }
  if (k === "shot") {
    idx = +id;
    return draw();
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
  if (notify) toast("正在保存并发送到原对话…");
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
  if (k === "choose") {
    tab = 1;
    scrollTo(0, 0);
  }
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
document.onchange = async (e) => {
  if (e.target.type !== "file" || !e.target.files.length) return;
  const f = e.target.files[0];
  toast("正在添加素材…");
  if (
    await send(
      f,
      "upload?sid=" + clip().id + "&name=" + encodeURIComponent(f.name),
    )
  ) {
    saveDraft();
    draw();
    toast("已关联到分镜");
  }
};
document.onsubmit = async (e) => {
  e.preventDefault();
  vid()?.pause();
  const text = e.target.querySelector("textarea").value.trim();
  if (e.target.id === "whole-form") {
    if (text && (await send({ op: "note", scope: "global", text }))) {
      delete drafts.whole;
      header();
      $("dialog").close();
      toast("全片意见已保存。全部标完后，点击「统一提交修改」。");
    }
    return;
  }
  if (
    text &&
    (await send({ op: "note", choice, sid: clip()?.id, time: at, box, text }))
  ) {
    delete drafts[slot()];
    toast("意见已保存。全部标完后，点击「统一提交修改」。");
    if (tab === 2) {
      header();
      inspector();
      box = null;
      marking = false;
      mark();
    } else draw();
  }
};
document.addEventListener("DOMContentLoaded", () => {
  fetch("project")
  .then((r) => r.json())
  .then((o) => {
    p = o;
    images = p.revision;
    tab = location.hash === "#ideas" && p.ideas.length ? 0 : latest();
    choice = p.selected ?? 0;
    draw();
  })
  .catch((e) => toast(e.message));
});

// Only follow a confirmed handoff. Never reset an editor or replace unsaved notes.
let following = false;
setInterval(async () => {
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
  try {
    const res = await fetch("project", { cache: "no-store" });
    if (!res.ok) return;
    const latestState = await res.json();
    if (
      busy ||
      p !== before ||
      tab !== beforeTab ||
      ($("dialog").open && !submitted()) ||
      latestState.title !== p.title ||
      latestState.revision < p.revision ||
      (latestState.revision === p.revision &&
        latestState.relayStatus === p.relayStatus)
    )
      return;
    p = latestState;
    images = p.revision;
    if (beforeTab === 0 && before.ideaSubmission) {
      if ($("dialog").open) $("dialog").close();
      draw();
      if (!p.ideaSubmission) toast(pending().length ? "创意意见已恢复编辑。" : "两套提案已更新，请确认创意。");
      return;
    }
    if (beforeTab === 1 && before.boardSubmission) {
      if ($("dialog").open) $("dialog").close();
      idx = Math.max(0,p.scenes.findIndex(s => s.id === before.scenes[idx]?.id));
      draw();
      if (!p.boardSubmission) toast(pending().length ? "本轮意见已恢复编辑。" : "分镜已更新，请检查后确认。");
      return;
    }
    if (beforeTab === 2) {
      if ($("dialog").open) $("dialog").close();
      if (before.active !== p.active) {
        box = null;
        marking = false;
        draw();
        toast("新版已就绪，已保留审阅位置。");
      } else {
        header();
        inspector();
      }
      return;
    }
    tab = latest();
    idx = 0;
    choice = p.selected ?? 0;
    filter = 0;
    draw();
  } catch {
    /* transient server restart */
  } finally {
    following = false;
  }
}, 4000);
