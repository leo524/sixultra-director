const $ = (s) => document.querySelector(s);
const E = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const icons = {
  library: "M3 4h18v16H3zM3 17l5-5 4 4 3-3 6 6M16 9a1.6 1.6 0 1 1-3.2 0 1.6 1.6 0 1 1 3.2 0",
  cut: "M9 6a3 3 0 1 0-6 0 3 3 0 1 0 6 0 M9 18a3 3 0 1 0-6 0 3 3 0 1 0 6 0 M8.2 8.2 20 20 M8.2 15.8 20 4",
  download: "M12 3v12m-5-5 5 5 5-5M3 16v5h18v-5",
  folder: "M2 6h8l2 2h10v12H2z M2 6V4h8l2 2",
  upload: "M12 16V3m-5 5 5-5 5 5M3 14v6h18v-6",
  pen: "M3 21l5-1L21 7l-4-4L4 16z M14 6l4 4",
  arrow: "M3 12h17m-6-6 6 6-6 6",
  mic: "M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0zM5 10v2a7 7 0 0 0 14 0v-2M12 19v3m-4 0h8",
  news: "M3 6h17v15H3zM6 3h16v14M7 10h9m-9 4h9m-9 4h6",
  mouse: "M4 3l16 9-7 1 4 7-3 2-4-7-5 5z",
  box: "M12 2l9 5v10l-9 5-9-5V7zM3 7l9 5 9-5m-9 5v10",
  film: "M2 4h20v16H2zM6 4v16M18 4v16M2 9h4m-4 6h4m12-6h4m-4 6h4",
  cc: "M2 5h20v14H2zM10 10a3 3 0 1 0 0 4m8-4a3 3 0 1 0 0 4",
  swap: "M3 7h17l-4-4m5 14H4l4 4",
  zoom: "M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0M16 16l6 6M7 10h6m-3-3v6",
  ok: "M4 13l5 5L20 6",
};
const icon = (k) =>
  '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.7"><path d="' +
  icons[k] +
  '"/></svg>';
document
  .querySelectorAll("[data-i]")
  .forEach((i) => (i.innerHTML = icon(i.dataset.i)));
const categories = ["智能导演", "口播", "资讯", "实操", "产品展示"],
  typeHints = [
    "让 AI 按内容安排真人、动画和演示镜头",
    "保留真人讲解，用贴片和图解突出观点",
    "梳理事件脉络，结合信源与数据对照",
    "放大关键操作，展示步骤和结果",
    "产品宣传片，用真实演示突出差异",
  ];
const listing = location.pathname === "/library",
  dlg = $("dialog"),
  brief = $("#brief");
const fresh = () => ({
  category: "智能导演",
  strategy: null,
  packaging: "auto",
  title: "",
  ids: [],
  brief: "",
  proposalText: "",
  materials: [],
  mentions: {},
  srt: "",
  videoName: "",
  voice: null, ratio: "9:16", keepOriginal: false,
  capName: "",
});
const storage = "sixultra.settings.v2";
const savedDraft = JSON.parse(localStorage.getItem(storage) || "null");
if (savedDraft?.category === "自定义") savedDraft.category = "智能导演";
let s = { ...fresh(), ...savedDraft },
  db = { projects: [], cases: [] },
  posting = false,
  uploading = false,
  addingMaterials = false,
  restoring = false;
// Recover an unfinished single-video draft from earlier workbenches.
s.videos ??= s.token ? [{ ...s.meta, token:s.token, filename:s.videoName }] : [];
let pos = s.brief.length,
  kind = "全部",
  query = "",
  picker = false,
  timed,
  studyTimer;
const caseBy = (id) => db.cases.find((c) => c.id === id);
const ms = (t) =>
  Math.floor(t / 60) + ":" + String(Math.floor(t % 60)).padStart(2, "0");
const label = (text, cls = "") => {
  $("#save").className = cls;
  $("#save").textContent = text;
};
function hint(text) {
  if (dlg.open) {
    let el = $("#feedback");
    if (!el) {
      el = document.createElement("p");
      el.id = "feedback";
      el.className = "tip";
      $("#modal").prepend(el);
    }
    el.textContent = text;
    dlg.scrollTop = 0;
    return;
  }
  $("#toast").textContent = text;
  clearTimeout(timed);
  timed = setTimeout(() => ($("#toast").textContent = ""), 4300);
}
const modal = (h) => {
  $("#modal").innerHTML = h;
  if (!dlg.open) dlg.showModal();
  dlg.scrollTop = 0;
};
const close = () => dlg.close();
$("#close").onclick = close;
dlg.onclose = () => {
  $("#modal").innerHTML = "";
  clearInterval(studyTimer);
};
async function api(url, body) {
  const r = await fetch(
    url,
    body === undefined
      ? {}
      : {
          method: "POST",
          body: body instanceof File ? body : JSON.stringify(body),
        },
  );
  const v = await r.json();
  if (!r.ok) throw Error(v.error || "请求未完成");
  return v;
}
async function refresh() {
  db = await api("/studio");
  Workspace.sync(db);
}
function save() {
  delete s.mode; // Retire the old style selector in saved drafts.
  s.title = $("#name").value;
  s.brief = brief.value;
  s.proposalText = $("#proposalText").value;
  s.aliases = Object.fromEntries(
    s.ids.map((id) => [id, caseBy(id)?.name || s.aliases?.[id]]),
  );
  try {
    localStorage.setItem(storage, JSON.stringify(s));
    if (!uploading && !posting && !addingMaterials) label("草稿已保存在本机", "ok");
  } catch {
    label("草稿空间不足，请保留此页面", "error");
  }
}
function busy() {
  $("#generate").disabled = posting || uploading || restoring || addingMaterials || s.materials.some(m => m.missing);
  document
    .querySelectorAll(
      "#create button:not(#generate), #create input,#create textarea,#create select",
    )
    .forEach((b) => (b.disabled = posting));
  if (uploading || restoring || addingMaterials)
    document.querySelectorAll("#media :is(input,button), #voiceRow :is(button,select), #capRow button, .proposalPick .popupBody button").forEach(el=>el.disabled=true);
  $("#cancel").disabled = posting || uploading || addingMaterials;
  $("#materialDrop").disabled = $("#addFolder").disabled = $("#addMaterial").disabled =
    posting || uploading || addingMaterials || restoring || s.materials.length >= 200;
}
function paint() {
  let a = E(brief.value) + "\n";
  const names = s.ids
    .map(caseBy)
    .filter(Boolean)
    .map((c) => E("@" + c.name))
    .sort((a, b) => b.length - a.length);
  if (names.length)
    a = a.replace(
      new RegExp(
        names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"),
        "g",
      ),
      (x) => "<mark>" + x + "</mark>",
    );
  $("#paint").innerHTML = a;
  $("#paint").scrollTop = brief.scrollTop;
}
function refs() {
  $("#refs").innerHTML =
    s.ids
      .map(caseBy)
      .filter(Boolean)
      .map(
        (c) =>
          `<div class="thumb"><button class="see" data-show="${c.id}"><img src="/library/${c.id}/3.jpg" alt=""><span class="caseName">${E(c.name)}</span></button><button class="remove" aria-label="移除 ${E(c.name)}" data-remove="${c.id}">×</button></div>`,
      )
      .join("") ||
    '<span class="muted">输入 @ 引用项目视频、灵感或补充素材。</span>';
  paint();
}
const packagingStyles = [
  {key: "auto", label: "图形动效", image: "/pack-graphic.webp"},
  {key: "miniature", label: "微缩景观", image: "/pack-miniature.webp"},
];
function packagingChoice(name, selected = "auto") {
  if (!db.packaging?.includes("miniature")) return "";
  return `<div class="packStyle"><h2>包装风格</h2>
    <div class="packOptions" role="radiogroup" aria-label="包装风格">
    ${packagingStyles.map(({key, label, image}) => `
      <div class="packCard">
        <button type="button" class="packZoom" aria-haspopup="dialog" aria-label="放大${label}示意图">
          <img src="${image}" alt="${label}" width="72" height="96">
          <i>${icon("zoom")}</i>
        </button>
        <label>
          <input type="radio" value="${key}" name="${name}" ${key === selected ? "checked" : ""}>
          <b>${label}</b><i>${icon("ok")}</i>
          ${key === "miniature" ? `<small>耗时更长，Token 消耗更高</small>
          <small>推荐 GPT-6.3 Astra 或<br>Claude Opus 5.5 / 5.6</small>` : ""}
        </label>
      </div>`).join("")}
    </div></div>`;
}
dlg.addEventListener("click", e => {
  if (e.target === dlg && $("#modal .packLarge")) close();
});
document.addEventListener("change", e => {
  if (e.target.matches('.packOptions input[name="packaging"]')) {
    s.packaging = e.target.value;
    save();
  }
});
function settings() {
  if(!db.packaging?.includes(s.packaging)) s.packaging="auto";
  const choice=$("#packagingChoice");
  choice.innerHTML=packagingChoice("packaging",s.packaging);
  choice.hidden=!choice.innerHTML;
  const picker = $("#directionPicker");
  const ready = !!(window.StrategyPicker && db.strategies);
  // Older listeners may still be draining a task during an upgrade.
  picker.hidden = !ready;
  $(".typeHeading").hidden = $("#types").hidden = ready;
  if (!ready) {
    s.strategy = null;
    const hints=typeHints.slice();
    if(s.voice && !s.videos.length) hints[1]="跟随旁白节奏，用素材和动画讲清重点";
    $("#types").innerHTML = categories
      .map(
        (type, i) =>
          `<button class="${type === s.category ? "active" : ""}" aria-pressed="${type === s.category}" data-type="${type}">${icon(["film", "mic", "news", "mouse", "box"][i])}<span>${type}</span><small>${hints[i]}</small></button>`,
      )
      .join("");
    $("#typeHint").textContent = hints[categories.indexOf(s.category)];
  } else {
    if (s.strategy && !Object.hasOwn(db.strategies,s.strategy)) s.strategy = "智能导演";
    const legacy = !s.strategy;
    StrategyPicker.mount(picker, {
      legacy, value:s.strategy || s.category, solo:s.voice && !s.videos.length, modal, close,
      onMode(byCategory) {
        if (byCategory) s.lastStrategy = s.strategy;
        s.strategy = byCategory ? null : (s.lastStrategy || "智能导演");
        settings();
        save();
      },
      onChange(name) {
        if (legacy) s.category = name;
        else s.strategy = name;
        updateBrief();
        save();
      }
    });
  }
  updateBrief();
}
function category() {
  return s.strategy ? db.strategies?.[s.strategy] : s.category;
}
function updateBrief() {
  const auto = category() === "智能导演";
  const withBrief = auto && !!(brief.value || s.ids.length);
  $("#writing").hidden = !withBrief;
  $("#startBrief").hidden = !auto || withBrief;
  $("#proposalText").placeholder = [
    "输入 @ 引用项目视频或补充素材，说明开场节奏和素材用法。",
    s.voice && !s.videos.length ? "例如，开场用成品特写，按旁白逐步展示做法。" : "例如，开场保留真人，讲到增长时用上传的图表，重点放大最后一段曲线。",
    "例如，先放报道原图，再放大关键数字。保留来源和日期。",
    "例如，开头先看成果，演示时放大鼠标附近的操作。参考视频只借鉴节奏。",
    "例如，开场让一条原片展开成整套分镜。用录屏演示操作，停在修改前后对比。参考片只借鉴节奏。",
  ][categories.indexOf(category())] || (s.strategy === "视觉叙事"
      ? "例如，让观众跟着同一个物件看完整个变化过程。"
      : "可以写下想突出的内容、开场节奏或素材用法。");
  if (withBrief) {
    brief.placeholder =
      "描述你想要的画面和节奏，也可以输入 @ 引用灵感或素材。\n例如，开场让十张卡片飞入，演示时放大操作区，人物移至左侧。";
    refs();
  }
}
function remove(id) {
  const item = caseBy(id);
  s.ids = s.ids.filter((k) => k !== id);
  if (item) brief.value = brief.value.replaceAll("@" + item.name, "");
  pos = brief.selectionStart;
  refs();
  save();
}
function choose(id) {
  const c = caseBy(id);
  if (!c) return hint("该案例已更新，请重新加载");
  if (!s.ids.includes(id) && s.ids.length >= 12)
    return hint("最多引用 12 个案例");
  if (category() !== "智能导演") {
    if (s.strategy) s.lastStrategy = s.strategy;
    s.strategy = null;
    s.category = "智能导演";
  }
  if (!s.ids.includes(id)) s.ids.push(id);
  const end = Math.min(brief.value.length, pos),
    start = brief.value[end - 1] === "@" ? end - 1 : end;
  brief.setRangeText("@" + c.name + " ", start, end, "end");
  pos = brief.selectionStart;
  refs();
  save();
  close();
  if (listing) location.href = "/new";
  else { updateBrief(); brief.focus(); }
}
brief.onselect =
  brief.onkeyup =
  brief.onclick =
    () => (pos = brief.selectionStart);
brief.oninput = (e) => {
  pos = brief.selectionStart;
  if (!e.isComposing)
    s.ids = s.ids.filter((id) => {
      const c = caseBy(id);
      return (
        !c ||
        !s.brief.includes("@" + c.name) ||
        brief.value.includes("@" + c.name)
      );
    });
  refs();
  save();

};
brief.onscroll = () => ($("#paint").scrollTop = brief.scrollTop);
$("#name").oninput = () => {
  resize();
  save();
};
function resize() {
  const el = $("#name");
  el.style.width =
    Math.max(
      el.value ? 4 : 13,
      Math.min(
        50,
        [...el.value].reduce(
          (n, x) => n + (x.charCodeAt(0) > 255 ? 1.8 : 1),
          1,
        ),
      ),
    ) + "ch";
}
const videoFile = file => /\.(mov|mp4|m4v|mkv|webm)$/i.test(file.name);
const stem = name => name.replace(/\.[^.]+$/, "").slice(0, 96);
const totalTime = parts => ms(parts.reduce((n, v) => n + v.duration, 0));
function uploadPart(file, progress, route = "/stage-video") {
  return new Promise((resolve, reject) => {
    const req = new XMLHttpRequest();
    req.open("POST", route + "?file=" + encodeURIComponent(file.name));
    req.responseType = "json";
    req.upload.onprogress = e => { if (e.lengthComputable) progress(e.loaded); };
    req.onerror = () => reject(Error("连接中断，请重试"));
    req.onload = () => req.status === 200 && req.response?.token
      ? resolve({ ...req.response, filename: file.name })
      : reject(Error(req.response?.error || "无法读取媒体文件"));
    req.send(file);
  });
}
async function stageVideos(files, rough, report) {
  const parts = [];
  const total = files.reduce((n, f) => n + f.size, 0);
  let loaded = 0;
  for (const file of files) {
    if (!videoFile(file) || !file.size || file.size > 32 * 1024 ** 3)
      throw Error(file.name + " 不是有效视频，单段最大 32 GB");
  }
  for (const file of files) {
    try {
      const progress = bytes => report(file.name, parts.length + 1, Math.round(100 * (bytes + loaded) / total));
      progress(0);
      const part = await uploadPart(file, progress);
      parts.push(part);
      if (rough && !part.audio) throw Error("没有音轨，请选择带人声的原片");
      loaded += file.size;
    } catch (error) {
      parts.forEach(p => forget(p.token));
      throw Error(file.name + " · " + error.message);
    }
  }
  return parts;
}

// The visible order is the edit order. Keep the selected preview tied to its token.
function sequenceList(el, parts, active, change, play, rough) {
  const scroll = el.scrollTop;
  el.ondragstart = el.ondragend = el.ondragleave = el.ondragover = el.ondrop = null;
  el.className = "sequenceList";
  el.innerHTML = parts.map((v, i) => {
    const action = (key, name, mark) =>
      `<button data-move="${key}" title="${name}" aria-label="${name}第 ${i+1} 段">${mark}</button>`;
    const draggable = !rough && parts.length > 1;
    return `<div class="sequenceItem" data-index="${i}" ${draggable ? 'draggable="true"' : ""}>
      ${draggable ? '<span class="clipGrip" title="拖动排序" aria-hidden="true">⠿</span>' : ""}
      <button class="clipSelect" data-move="play" aria-pressed="${active === v.token}" title="预览 ${E(v.filename)}">
        <span>${String(i+1).padStart(2, "0")}</span>
        <b>${E(v.filename)}</b><small>${ms(v.duration)}</small>
      </button>
      ${i ? action("up","上移","↑") : ""}
      ${i+1 < parts.length ? action("down","下移","↓") : ""}
      ${!rough || parts.length > 1 ? action("remove","移除","×") : ""}
    </div>`;
  }).join("");
  el.scrollTop = scroll;
  const blocked = () => rough ? cutWorking : posting || restoring || uploading || addingMaterials;
  function move(from, to) {
    const next = parts.slice();
    const [part] = next.splice(from, 1);
    if (to !== null) next.splice(to, 0, part);
    change(next);
    if (!rough && to !== null) {
      const list = $("#packParts");
      const row = list.children[to];
      if (row) row.scrollIntoView({block:"nearest"});
    }
  }
  if (!rough && parts.length > 1) {
    let from = -1;
    const clear = () => {
      el.querySelectorAll(".dropBefore,.dropAfter").forEach(row=>row.classList.remove("dropBefore","dropAfter"));
    };
    el.ondragstart = e => {
      const row = e.target.closest(".sequenceItem");
      if (blocked() || !row) return e.preventDefault();
      from = Number(row.dataset.index);
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", String(from));
    };
    el.ondragend = () => { from = -1; clear(); };
    el.ondragleave = e => { if (!el.contains(e.relatedTarget)) clear(); };
    el.ondragover = el.ondrop = e => {
      if (from < 0) return;
      e.preventDefault();
      e.stopPropagation();
      clear();
      const row = e.target.closest(".sequenceItem");
      if (blocked() || !row) return;
      const to = Number(row.dataset.index);
      if (from === to) return;
      if (e.type === "drop") {
        move(from, to);
        from = -1;
      } else {
        row.classList.add(to < from ? "dropBefore" : "dropAfter");
      }
    };
  }
  el.onclick = e => {
    const b = e.target.closest("[data-move]");
    if (!b || b.disabled || blocked()) return;
    const i = Number(b.parentNode.dataset.index);
    const op = b.dataset.move;
    if (op === "play") {
      el.querySelectorAll(".clipSelect").forEach(btn => btn.setAttribute("aria-pressed", String(btn === b)));
      play(parts[i].token);
      return;
    }
    move(i, op === "remove" ? null : i + (op === "up" ? -1 : 1));
  };
}
let selectedVideo = "";
function previewVideo(token) {
  selectedVideo = token;
  showVideo(token ? "/staged/" + token : "");
}
function setVideos(parts) {
  const old = s.videos;
  const first = parts[0];
  if (!$("#name").value.trim() || $("#name").value === stem(s.videoName))
    $("#name").value = stem(first?.filename || s.voice?.name || "");
  s.videos = parts;
  s.token = first?.token;
  s.videoName = first?.filename || s.voice?.name || "";
  s.meta = first;
  if (!parts.some(v => v.token === selectedVideo)) previewVideo(s.token);
  const removed = old.filter(v => !parts.some(p => p.token === v.token));
  if (removed.length) unlinkMaterials(removed);
  removed.forEach(v => forget(v.token));
  resize();
  settings();
  media();
  save();
}
function voicePanel() {
  const v = s.voice;
  $("#voiceRow").hidden = !v;
  $("#addVoice").textContent = v ? "替换全片配音" : "添加全片配音";
  if (!v) {
    $("#voiceRow").replaceChildren();
    return;
  }
  const name = E(v.name);
  const sub = v.missing ? "录音已过期，请替换或移除" : "全片配音 · " + v.duration.toFixed(1) + " 秒";
  $("#voiceRow").innerHTML = `<div class="fileLine"><i>${icon("mic")}</i>
    <div><b title="${name}">${name}</b><small>${sub}</small></div>
    <button data-pick="voice" aria-label="替换配音" title="替换配音">${icon("swap")}</button>
    <button id="clearVoice" aria-label="移除配音">×</button></div>`;
  $("#clearVoice").onclick = () => {
    s.voice = null;
    s.keepOriginal = false;
    setVideos(s.videos);
    if (!v.missing) forget(v.token);
  };
  if (v.missing) return;
  const options = s.videos.some(v=>v.audio) ?
    `<label>配音方式<select id="voiceMix"><option value="replace">替换视频原声</option>
    <option value="mix" ${s.keepOriginal?"selected":""}>保留 20% 视频原声</option></select></label>` : "";
  $("#voiceRow").insertAdjacentHTML("beforeend", `<div class="voiceOptions">
    <audio controls preload="metadata" aria-label="试听音频" src="/staged-reference/${encodeURIComponent(v.token)}/voice"></audio>
    ${options}</div>`);
  const player = $("#voiceRow audio");
  player.onplay = () => $("#watch").pause();
  player.onerror = () => label("音频预览不可用，请重新上传", "error");
  if (options) $("#voiceRow select").onchange = e => {
    s.keepOriginal = e.target.value === "mix";
    save();
  };
}
$("#watch").onplay = () => $("#voiceRow audio")?.pause();
function excessVoice() {
  return s.voice && s.videos.length && s.voice.duration > s.videos.reduce((n,v)=>n+v.duration,0)+.05;
}
function media() {
  const parts = s.videos;
  const first = parts[0];
  $("#choose").innerHTML = icon("upload") + (first ? "追加视频" : "添加视频");
  const row = $("#videoRow");
  row.hidden = !first;
  if (first) {
    if (!$("#packParts")) {
      row.innerHTML = `<div class="sequenceHead"><b></b>
        <button id="replaceAll">全部替换</button></div><div id="packParts"></div>`;
      $("#replaceAll").onclick = () => $("#replacePick").click();
    }
    row.querySelector("b").textContent = `${parts.length} 段 · ${totalTime(parts)} · ${first.width} × ${first.height}`;
    sequenceList($("#packParts"), parts, selectedVideo, setVideos, previewVideo, false);
  } else row.replaceChildren();
  voicePanel();
  const name = s.capName;
  const cc = s.srt ? s.srt.split("-->").length - 1 : 0;
  $("#capRow").hidden = !cc;
  $("#addCap").textContent = cc ? "替换 SRT 字幕" : "添加 SRT 字幕";
  $("#capRow").innerHTML = cc ? `<div class="fileLine"><i>${icon("cc")}</i>
    <div><b title="${E(name)}">${E(name)}</b><small>全片字幕 · ${cc} 条</small></div>
    <button data-pick="cap" title="替换字幕" aria-label="替换字幕">${icon("swap")}</button>
    <button id="clearCap" aria-label="移除字幕">×</button></div>` : "";
  $("#mediaHint").textContent = [
    parts.length > 1 ? "拖动或点击箭头排序，按首段画幅合并。" : "",
    excessVoice() ? "配音超过视频总时长，请缩短配音或追加视频。" :
      s.srt ? "请确认字幕与全片时间一致。" : "未添加字幕时，将在本机自动识别。",
  ].join("");
}
function showVideo(url) {
  const watch = $("#watch");
  watch.hidden = !url;
  $("#pick").hidden = !!url;
  $("#unsupported").hidden = true;
  watch.onerror = () => {
    if (url) {
      watch.hidden = true;
      $("#unsupported").hidden = false;
    }
  };
  if (url) watch.src = url;
  else {
    watch.removeAttribute("src");
    watch.load();
  }
}
async function upload(files, replace = false, extra = false) {
  if (uploading || posting || restoring || addingMaterials || !files.length) return;
  const list = Array.from(files);
  const cap = list.find(x => /\.srt$/i.test(x.name));
  const videos = list.filter(videoFile);
  const voice = list.find(x => /\.(mp3|wav|m4a|aac|flac|ogg)$/i.test(x.name));
  if (!extra && videos.length !== list.length)
    return hint("这里只添加项目视频，其他文件请放入「提案建议」。");
  if (extra && (list.length !== 1 || !(voice || cap))) return hint("请添加一条配音或一份 SRT 字幕");
  if (voice && (!voice.size || voice.size > 1024**3)) return hint("请上传 1 GB 以内的非空音频");
  let recorded;
  uploading = true;
  busy();
  const uploadStatus = (text,percent) => {
    label(text);
    WorkUI.meter($("#save"),extra ? "导入配音或字幕" : "导入视频",percent,100);
  };
  try {
    let text;
    uploadStatus("正在读取素材…");
    if (cap) text = await readCaptions(cap);
    if (voice) {
      recorded = await uploadPart(voice, n => {
        const percent = Math.round(n/voice.size*100);
        uploadStatus("正在上传音频",percent);
      }, "/stage-audio");
    }
    const parts = await stageVideos(videos, false, (name,i,pct) =>
      uploadStatus(`正在上传第 ${i}/${videos.length} 段`,pct));
    if (recorded) {
      if (s.voice && !s.voice.missing) forget(s.voice.token);
      s.voice = recorded;
    }
    if (cap) {
      s.srt = text;
      s.capName = cap.name;
    }
    uploading = false;
    setVideos(replace ? parts : [...s.videos, ...parts]);
    $("#save .taskMeter")?.remove();
  } catch (e) {
    if (recorded && recorded !== s.voice) forget(recorded.token);
    label(e.message, "error");
  } finally {
    uploading = false;
    busy();
  }
}
async function readCaptions(file) {
  if (file.size > 4000000) throw Error("字幕文件太大");
  const text = new TextDecoder("utf-8", {fatal:true}).decode(await file.arrayBuffer());
  if (!text.includes("-->")) throw Error("请选择有效的 SRT 字幕");
  return text;
}
for (const id of ["files", "replacePick", "voicePick", "capPick"])
  $("#" + id).onchange = e => {
    upload(e.target.files, id === "replacePick", id === "voicePick" || id === "capPick");
    e.target.value = "";
  };
$("#choose").onclick = $("#pick").onclick = () => $("#files").click();
const area = $("#media");
area.ondragover = (e) => {
  e.preventDefault();
  if (e.dataTransfer.types.includes("Files")) area.classList.add("dragging");
};
area.ondragleave = () => area.classList.remove("dragging");
area.ondrop = (e) => {
  e.preventDefault();
  area.classList.remove("dragging");
  upload(e.dataTransfer.files);
};
const materialArea = $("#proposal");
const materialURL = m => "/staged-reference/" + encodeURIComponent(m.token);
const materialKinds = { image: "图片", video: "视频", audio: "音频" };
function materialStatus(text, error = false) {
  const el = $("#materialStatus");
  el.hidden = !text;
  el.textContent = text;
  el.className = error ? "error" : "muted";
}
const folderOf = m => m.relativePath?.split("/")[0];
function showMaterials() {
  const top = $("#materialList").scrollTop;
  const groups = new Map();
  for (const m of s.materials) {
    const folder = folderOf(m);
    if (folder) groups.set(folder, (groups.get(folder) || 0) + 1);
  }
  $("#folderList").innerHTML = Array.from(groups, ([folder, count]) =>
    `<div class="proposalFolder">${icon("folder")}<b title="${E(folder)}">${E(folder)}</b><span>${count} 份</span>
       <button data-remove-folder="${E(folder)}" aria-label="移除文件夹 ${E(folder)}">移除</button></div>`).join("");

  $("#materialDrop").hidden = !!s.materials.length;
  $("#materialList").innerHTML = s.materials.map((m, i) => {
    const name = E(m.relativePath || m.name), size = m.size < 1048576
      ? Math.ceil(m.size / 1024) + " KB" : (m.size / 1048576).toFixed(1) + " MB";
    const thumb = m.missing || m.kind === "audio"
      ? '<i>' + icon(m.missing ? "folder" : "mic") + '</i>'
      : '<img alt="" src="' + materialURL(m) + '/thumb">';
    return `<div class="material">
      <button type="button" data-view-material="${i}" title="${name}" aria-label="预览 ${name}">
        ${thumb}<span><b>${name}</b><small>${m.missing ? "已过期，请移除后重传" : materialKinds[m.kind] + " · " + size}</small></span>
      </button>
      <button type="button" data-delete-material="${i}" aria-label="移除 ${name}">×</button>
    </div>`;
  }).join("");
  $("#materialList").scrollTop = top;
  const missing = s.materials.some(m => m.missing);
  materialStatus(missing ? "有素材已失效。请移除后重新上传。" :
    s.materials.length ? `已添加 ${s.materials.length} / 200 份素材 · 点击预览，可继续拖入或粘贴` : "", missing);
  busy();
}
const forget = Resources.forget;
const citeMaterial = Resources.install("#brief,#proposalText", field => ({
  items:[
    ...s.videos.map((v,i) => ({token:v.token, name:v.filename, kind:"video", projectClip:true,
      source:"项目视频 " + String(i+1).padStart(2,"0") + " · " + ms(v.duration)})),
    ...s.materials.map(m => ({...m, source:"提案素材"})),
  ], refs:s.mentions, library:field === brief ? openPicker : null,
}));
$("#citeMaterial").onclick = () => citeMaterial($("#proposalText"));
function unlinkMaterials(items) {
  Resources.remove(s.mentions, items, [brief, $("#proposalText")]);
}
$("#materialList").onclick = (e) => {
  const b = e.target.closest("button");
  if (!b || posting || restoring || addingMaterials) return;
  const i = Number(b.dataset.viewMaterial ?? b.dataset.deleteMaterial);
  const m = s.materials[i];
  if (!m) return;
  if (b.dataset.deleteMaterial !== undefined) {
    unlinkMaterials([m]);
    s.materials.splice(i, 1);
    save();
    showMaterials();
    forget(m.token);
    return;
  }
  if (m.missing) return hint("请移除这份素材后重新上传");
  const src = materialURL(m);
  $("#watch").pause();
  const content = m.kind === "image" ? `<img src="${src}" alt="${E(m.name)}">` :
    m.kind === "video" ? `<video controls playsinline src="${src}" poster="${src}/thumb"></video>` :
      `<audio controls src="${src}"></audio>`;
  modal(`<div class="materialPreview"><h3>${E(m.name)}</h3>${content}</div>`);
  $(".materialPreview :is(img,video,audio)").onerror = () =>
    hint("浏览器无法预览该格式，请检查文件或转换格式。");
};
$("#folderList").onclick = e => {
  const folder = e.target.closest("button")?.dataset.removeFolder;
  if (!folder || posting || restoring || addingMaterials) return;
  const removed = s.materials.filter(m => folderOf(m) === folder);
  unlinkMaterials(removed);
  s.materials = s.materials.filter(m => folderOf(m) !== folder);
  showMaterials();
  save();
  removed.forEach(m => forget(m.token));
};
async function addMaterials(files, entries) {
  if (posting || uploading || restoring || addingMaterials || !files.length && !entries?.length) return;
  addingMaterials = true;
  busy();
  const errors = [];
  let note = "";
  try {
    materialStatus("正在整理本地素材…");
    WorkUI.meter($("#materialStatus"),"整理素材");
    const {chosen, skipped} = await Resources.collect(files, entries, s.materials, Resources.accept + ",.srt");
    const captions = chosen.filter(m => /\.srt$/i.test(m.file.name));
    if (captions.length > 1) errors.push("仅支持一份全片 SRT，请单独添加需要的字幕");
    for (const [i, {file, relative}] of chosen.entries()) {
      materialStatus(`正在导入 ${i + 1} / ${chosen.length} · ${relative || file.name}`);
      WorkUI.meter($("#materialStatus"),"导入素材",i,chosen.length);
      try {
        if (/\.srt$/i.test(file.name)) {
          if (captions.length > 1) continue;
          if (s.srt && !confirm("用「" + file.name + "」替换现有全片字幕？")) continue;
          s.srt = await readCaptions(file);
          s.capName = file.name;
          media();
          save();
          continue;
        }
        const item = await Resources.stage(file, relative);
        s.materials.push(item);
        save();
      } catch (e) {
        errors.push((relative || file.name) + " · " + e.message);
      }
    }
    if (skipped) note = `已添加 ${s.materials.length} 份素材，跳过 ${skipped} 个重复、隐藏或不支持的文件。`;
  } catch (e) {
    errors.push(e.message || "无法读取此文件夹，请重新选择。");
  } finally {
    addingMaterials = false;
    showMaterials();
    save();
    if (errors.length) materialStatus(errors.slice(0,3).join("，") + (errors.length > 3 ? `，共 ${errors.length} 项未添加` : ""), true);
    else if (note) materialStatus(note);
  }
}
$("#proposalText").oninput = save;
$("#addMaterial").onclick = $("#materialDrop").onclick = () => $("#materialFiles").click();
$("#addFolder").onclick = () => $("#materialFolder").click();
for (const picker of [$("#materialFiles"), $("#materialFolder")]) {
  picker.onchange = e => {
    addMaterials(Array.from(e.target.files));
    e.target.value = "";
  };
}
materialArea.ondragover = e => {
  if (!e.dataTransfer.types.includes("Files")) return;
  e.preventDefault();
  materialArea.classList.add("dragging");
};
materialArea.ondragleave = e => {
  if (!materialArea.contains(e.relatedTarget)) materialArea.classList.remove("dragging");
};
materialArea.ondrop = e => {
  materialArea.classList.remove("dragging");
  e.preventDefault();
  addMaterials(Array.from(e.dataTransfer.files), Resources.entriesOf(e.dataTransfer));
};
document.addEventListener("paste", e => {
  if ($("#create").hidden || dlg.open || !e.clipboardData?.files.length) return;
  e.preventDefault();
  addMaterials(Array.from(e.clipboardData.files));
});
$("#generate").onclick = async () => {
  if (posting || uploading || addingMaterials || restoring || s.materials.some(m => m.missing)) return;
  if (!s.videos.length) return label("请先添加项目视频", "error");
  if (s.voice?.missing) return label("请替换或移除已过期的音频", "error");
  if (excessVoice()) return label("配音超过视频总时长，请调整后再生成", "error");
  if (!$("#name").value.trim()) return $("#name").focus();
  save();
  posting = true;
  busy();
  $("#watch").pause();
  $("#voiceRow audio")?.pause();
  label(
    s.voice ? (s.srt ? "正在核对录音与字幕…" : "正在本机识别录音…") :
    s.videos.length > 1 ? "正在按顺序合并视频并核对全片字幕…" : s.srt
      ? "正在核对字幕、截取画面并创建项目…"
      : "正在本机识别字幕，长视频需要一些时间…",
  );
  try {
    WorkUI.meter($("#save"),"创建项目并核对字幕");
    // Keep the unfinished custom draft local when a preset is selected.
    const { token, title, srt } = s;
    const selectedCategory = category();
    const payload = { token, tokens:s.videos.map(v => v.token), title, category:selectedCategory, packaging:s.packaging, srt, notify:true };
    if (s.strategy || selectedCategory === "智能导演") payload.strategy = s.strategy || selectedCategory;
    if (s.voice) Object.assign(payload,{voiceToken:s.voice.token,keepOriginal:s.keepOriginal});
    const mentions = Resources.used(s.mentions, s.proposalText + "\n" + (selectedCategory === "智能导演" ? s.brief : ""));
    if (s.proposalText.trim() || s.materials.length || Object.keys(mentions).length)
      payload.proposal = {
        text:s.proposalText.trim(), tokens:s.materials.map(m => m.token),
        mentions,
      };
    if (selectedCategory === "智能导演")
      Object.assign(payload, { brief: s.brief, ids: s.ids });
    const res = await api("/create", payload);
    localStorage.removeItem(storage);
    location.href = res.url;
  } catch (e) {
    posting = false;
    busy();
    label(e.message, "error");
  }
};
$("#cancel").onclick = () => {
  if (!confirm("清空新建草稿、暂存音视频和提案素材？已创建的项目不会受影响。")) return;
  s.videos.forEach(v => forget(v.token));
  if (s.voice) forget(s.voice.token);
  s.materials.forEach(m => forget(m.token));
  localStorage.removeItem(storage);
  location.href = "/new";
};
const cutStages = {
  pending: "等待确认",
  chat: "等待助手接手",
  local: "等待助手领取",
  audition: "等待你试听",
  editing: "核对重录和字幕",
  checking: "复核剪后文稿与音频接缝",
  installing: "导入剪映草稿",
  queued: "准备粗剪",
  paused: "已暂停 · 可续剪",
  transcribing: "识别口播字幕",
  reading: "本机语义审稿 · 识别口误和重录",
  reviewing: "复审剪后文稿 · 检查漏剪和误删",
  cutting: "整理字幕和剪点",
  drafting: "写入剪映草稿",
  ready: "草稿已生成",
  error: "粗剪未完成",
};
const cutPage =
  !listing && new URLSearchParams(location.search).get("task") === "rough";
const cutUrl = "/new?task=rough";
let cutId = new URLSearchParams(location.search).get("id");
let cutWorking = false;
const stages = {
  analysis: "准备提案",
  ideas: "创意提案",
  directed: "准备分镜",
  board: "分镜设计",
  production: "制作中",
  review: "成片审阅",
  ...Object.fromEntries(
    Object.entries(cutStages).map(([key, val]) => ["cut-" + key, val]),
  ),
};
// The view is optional. A missing asset or an unsupported codec must not
// interrupt confirmation, polling, installation or downloads.
let roughPanel, roughKey = "", roughTicket = 0;
function closeRoughView() {
  roughTicket++;
  roughPanel?.destroy();
  roughPanel = null;
  roughKey = "";
}
async function openRoughView(v) {
  const ticket = ++roughTicket;
  try {
    const view = await import("/rough-view.js");
    if (ticket === roughTicket && cutId === v.id) roughPanel = view.mount($("#cutState"), v);
  } catch {
    // Keep the normal text status and draft actions usable.
  }
}
// Percent of completed workflow steps. ASR reports actual source time;
// the model has no per-word counter, so never advance it on a timer.
function roughProgress(v) {
  const stages = ["transcribing", "editing", "checking", "drafting"];
  if (v.autoInstall) stages.push("installing");
  if (v.stage === "chat")
    return [relayMessage(v.relayStatus, "等待开始粗剪。"), 0];
  const step = stages.indexOf(v.stage);
  const asr = v.stage === "transcribing";
  if (v.engine !== "chat" || step < 0)
    return [cutStages[v.stage], v.totalPercent ?? (asr ? v.percent : 0)];
  const part = asr ? Math.min(99, Math.max(0, v.percent || 0)) / 100 : 0;
  let msg = cutStages[v.stage];
  if (asr) msg += " · 识别到约 " + Math.floor(v.seconds * part) + " 秒";
  if (v.stage === "checking" && v.editorial)
    msg += " · 内容删剪 " + v.editorial.edits + " 处，校正 " + v.editorial.fixes + " 处";
  return [msg, v.totalPercent ?? Math.floor((step + part) * 100 / stages.length)];
}
function progressView(v) {
  const previewPhase = v.preview && ["checking", "drafting", "installing"].includes(v.stage);
  const sourcePhase = ["chat", "transcribing"].includes(v.stage);
  const key = v.id + "/" + (sourcePhase ? "source" : previewPhase ? "preview/" + v.preview : v.stage);
  const [label, pct] = roughProgress(v);
  const msg = v.error || label;
  if (roughKey !== key) {
    cutProgress(displayProjectTitle(v.title), msg, pct);
    roughKey = key;
    if (v.engine === "chat" && (previewPhase || sourcePhase || v.stage === "editing"))
      openRoughView(v);
    return;
  }
  const progress = $("#cutState progress");
  progress.setAttribute("aria-label", msg);
  $("#cutState .split span").textContent = msg;
  if (pct != null) {
    progress.value = pct;
    $("#cutState .split span:last-child").textContent = "总进度 " + pct + "%";
  }
  if (v.stage !== "chat") $("#cutHint").textContent = "可离开此页，稍后从「最近项目」查看进度。";
  roughPanel?.update(v);
}
function showCut(html, message) {
  closeRoughView();
  $("#cutDrop").hidden = true;
  $("#cutState").hidden = false;
  $("#cutState").innerHTML = html;
  $("#cutHint").textContent = message;
}
const another = '<a class="cutAgain" href="/new?task=rough">再剪一个</a>';
function failCut(text, retry = false) {
  showCut(
    `<h2>粗剪未完成</h2><p>${E(text)}</p><a class="cutAction" href="${retry ? E(location.href) : cutUrl}">${retry ? "刷新进度" : "重新选择视频"}</a>`,
    retry ? "刷新只查看原任务，不会重复粗剪。" : "请使用含清晰人声的原片。",
  );
}
function cutProgress(title, text, percent, uploading = false) {
  showCut(
    `<h2>${E(title)}</h2><div class="row split"><span>${E(text)}</span><span>${percent == null ? "" : (uploading ? "上传 " : "总进度 ") + percent + "%"}</span></div><progress max="100" ${percent == null ? "" : 'value="' + percent + '"'} aria-label="${E(text)}"></progress>`,
    uploading
      ? "正在上传到本机，请保持页面打开。"
      : "可离开此页，稍后从「最近项目」查看进度。",
  );
}
function pendingCut(v, draft) {
  pendingGroup = v.parts ? v : null;
  const rawId = /^[a-f\d-]{32,36}$/i.test(v.title);
  const title = rawId
    ? new Date().toLocaleDateString("zh-CN", {
        month: "long",
        day: "numeric",
      }) + " 口播粗剪"
    : v.title.slice(0, 43) + " · 粗剪";
  showCut(
    `<div class="cutReview">
    <div class="cutVideo"><video id="reviewRaw" controls playsinline preload="metadata" ${v.parts ? "" : `src="/staged/${v.id}"`}></video><small hidden>当前编码无法预览，可继续粗剪</small></div>
    <section><div class="row cutDone"><i>${icon("ok")}</i>已上传，等待确认</div>
    ${v.parts ? `<div class="sequenceHead"><b>${v.parts.length} 段 · ${totalTime(v.parts)}</b>
      <button id="appendRaw" class="textAction">＋ 追加视频</button></div>
      <div id="rawParts"></div><div class="cutFacts">按列表顺序合为一条，画幅以首段为准。</div>` :
      `<h2>${E(v.filename)}</h2><div class="cutFacts">${ms(v.duration)}　·　${v.width} × ${v.height}</div>`}
    <label for="cutName">剪映草稿名称</label>
    <input id="cutName" maxlength="48" value="${E(title)}" />
    <div class="cutBriefHead">
      <label for="cutBrief">粗剪需求补充 <span>选填</span></label>
      <span id="cutBriefCount"></span>
    </div>
    <textarea id="cutBrief" rows="3" maxlength="2000" aria-describedby="cutBriefCount"
      placeholder="例如，保留完整操作和现场声，重复讲解只留最后一遍，结尾多留两秒。"></textarea>
    <div class="row cutLinks"><button id="confirmCut" class="cutAction">${icon("cut")}确认粗剪</button><button id="discardCut">重新选择</button></div></section></div>`,
    "确认后提交给助手粗剪并复核。" +
      (db.canInstall ? "先检查剪映目录的草稿格式，再尝试写入。" : "未找到本机剪映目录，将保留草稿 ZIP。"),
  );
  const preview = $("#reviewRaw");
  const briefBox = $("#cutBrief"), draftKey = "sixultra.roughBrief." + v.id;
  function saveBrief(value) {
    try {
      if (value) sessionStorage.setItem(draftKey, value);
      else sessionStorage.removeItem(draftKey);
    } catch { /* Keep the form usable when browser storage is unavailable. */ }
  }
  function countBrief() {
    $("#cutBriefCount").textContent = briefBox.value.length + " / " + briefBox.maxLength;
  }
  if (draft !== undefined) briefBox.value = draft;
  else {
    try { briefBox.value = sessionStorage.getItem(draftKey) || ""; } catch {}
  }
  countBrief();
  briefBox.oninput = () => {
    countBrief();
    saveBrief(briefBox.value);
  };
  preview.onerror = () => {
    preview.hidden = true;
    preview.nextElementSibling.hidden = false;
  };
  if (v.parts) {
    v.message = $("#cutHint").textContent;
    $("#appendRaw").onclick = () => $("#cutFile").click();
    const play = token => {
      selectedRaw = token;
      preview.hidden = false;
      preview.nextElementSibling.hidden = true;
      preview.src = "/staged/" + v.id + "/" + token;
    };
    play(v.parts.some(p => p.token === selectedRaw) ? selectedRaw : v.parts[0].token);
    sequenceList($("#rawParts"), v.parts, selectedRaw, async parts => {
      lockCut(true);
      try { await updateCut(parts); }
      catch (e) { hint(e.message); }
      finally { lockCut(false); }
    }, play, true);
  }
  if (preview.error) preview.onerror();
  const confirm = $("#confirmCut"),
    discard = $("#discardCut");
  async function submit(start) {
    if (confirm.disabled) return;
    if (start && !$("#cutName").value.trim()) return $("#cutName").focus();
    lockCut(true);
    preview.pause();
    const meter = WorkUI.meter($("#cutState"),v.parts?.length>1 ? "合并视频" : "提交粗剪");
    try {
      if (!start) {
        await api("/forget", { token: v.id, revision:v.revision });
        saveBrief("");
        return location.replace(cutUrl);
      }
      confirm.textContent = v.parts?.length > 1 ? "正在合并并提交…" : "正在提交…";
      await api("/rough-confirm", {
        id: v.id,
        confirmed: true,
        revision: v.revision,
        title: $("#cutName").value.trim(),
        roughBrief: briefBox.value.trim(),
      });
      saveBrief("");
      pendingGroup = null;
      await monitorCut();
    } catch (e) {
      meter.remove();
      confirm.textContent = "确认粗剪";
      lockCut(false);
      hint(e.message);
    }
  }
  confirm.onclick = () => submit(true);
  discard.onclick = () => submit(false);
}
function showCutRelay(v) {
  const sent = v.relayStatus;
  if (canSend(sent)) {
    showCut(
      `<h2>${E(displayProjectTitle(v.title))}</h2><p>${E(v.canResume ? "粗剪已暂停。转写结果已保留，尚未生成草稿。" : relayMessage(sent, ""))}</p>
      <div class="row cutLinks"><button id="retryCut" class="cutAction">${v.canResume ? "从上次进度继续" : "重新提交给助手"}</button>${another}</div>`,
      v.canResume ? "无需重新上传或转写。助手将听原声、复听剪后接缝，通过后生成草稿。" : "视频已保留。重试只发送这次粗剪任务，无需重新上传。",
    );
    const retry = $("#retryCut");
    retry.onclick = async () => {
      if (retry.disabled) return;
      retry.disabled = true;
      retry.textContent = "正在发送…";
      WorkUI.meter($("#cutState"),"重新提交粗剪");
      try {
        await api("/rough-confirm", {id: v.id, confirmed: true, retryAttempt: v.relayAttempt,
          ...(v.canResume ? {resumeStage:v.stage} : {})});
      } catch (e) {
        hint(e.message);
      }
      await monitorCut();
    };
    return;
  }
  if (!v.error && ["queued", "waiting"].includes(sent)) progressView(v);
  else cutProgress(displayProjectTitle(v.title), v.error || relayMessage(sent, "等待开始粗剪。"), 0);
  if (sent === "waiting" || sent === "unknown")
    $("#cutHint").textContent = "可以回到启动工作台的对话查看队列，无需复制指令或重复提交。";
  setTimeout(monitorCut, 2200);
}
function showAudition(v) {
  const url = name => "/rough/" + v.id + "/" + name + "?v=" + v.manualReview;
  const jumps = (v.joins || []).map((j, i) =>
    `<button type="button" data-join="${i}">剪后 ${j.target.toFixed(1)}s</button>`).join("");
  const flags = (v.editorial?.points || []).map(p =>
    `<button type="button" data-at="${E(p.time)}">${E(p.time)}　${E(p.text)}</button>`).join("");
  showCut(`<section class="listenCheck">
    <h2>请试听这版粗剪</h2><p>当前助手未能听取音频。请对照原声和剪后效果，核对断句、接缝和字幕。</p>
    <label>原声<audio id="beforeCut" controls preload="metadata" src="${url("original.wav")}"></audio></label>
    <label>剪后<audio id="afterCut" controls preload="metadata" src="${url("listen.wav")}"></audio></label>
    ${flags ? '<strong>待核位置</strong><div class="jumpList">'+flags+'</div>' : ""}
    ${jumps ? '<details><summary>定位接缝 · '+v.joins.length+' 处</summary><div class="jumpList">'+jumps+'</div></details>' : ""}
    <a href="${url("preview.srt")}" download>下载剪后字幕核对</a>
    <button class="cutAction" id="approveAudio" disabled>已试听并确认，生成草稿</button>
    </section>`, "请先播放两段音频。如需修改，把时间和问题告诉原助手，修改后刷新此页重新试听。");
  const before = $("#beforeCut"), after = $("#afterCut"), button = $("#approveAudio");
  for (const a of [before, after]) {
    a.onplay = () => (a === before ? after : before).pause();
    a.ontimeupdate = () => {
      if (a.played.length) a.dataset.played = "yes";
      if (before.dataset.played && after.dataset.played && !button.dataset.sending) button.disabled = false;
    };
  }
  document.querySelectorAll(".jumpList button").forEach(b => b.onclick = () => {
    let at;
    if (b.dataset.join !== undefined) {
      const j = v.joins[Number(b.dataset.join)];
      before.pause();
      before.currentTime = Math.max(0, j.source - 1.5);
      at = j.target;
    } else at = b.dataset.at.split(":").reduce((s, n) => 60*s + Number(n), 0);
    after.currentTime = Math.max(0, at - 1.5);
    after.play().catch(() => hint("音频已更新，请刷新后试听。"));
  });
  button.onclick = async () => {
    before.pause(); after.pause();
    button.dataset.sending = "1"; button.disabled = true;
    button.textContent = "正在生成草稿…";
    try {
      await api("/rough-approve", {id:v.id, preview:v.preview, token:v.manualReview, confirmed:true});
      await monitorCut();
    } catch (e) {
      hint(e.message);
      await monitorCut();
    }
  };
}
function showResult(v) {
  const seconds = (x) => Number(x.toFixed(2)) + " 秒";
  const report = v.editorial;
  const review = !report ? "" : report.mode === "basic"
    ? "本机语义审稿未完成，仅执行基础粗剪。请复核口误和重录。"
    : [
        v.reviewMode === "user" ? "助手已复核文稿 · 用户已确认试听" : v.audioReview ? "已听原声和剪后接缝 · 复核 " + v.audioReview.round + " 轮" : report.mode === "chat" ? "对话模型已粗剪并复核" :
          report.mode === "partial" ? "部分语义判断未完成" : `语义审稿完成，剪后复审 ${report.rounds} 轮`,
        report.mode === "chat" ? `内容删剪 ${report.edits} 处` : `剪去重录 ${report.retakes} 处`,
        report.fixes ? `校正字幕 ${report.fixes} 处` : "",
        report.flagged ? `保留待核 ${report.flagged} 处` : "",
      ].filter(Boolean).join(" · ");
  const installed = !!v.installedName;
  const btn = !installed && v.destination
    ? `<button class="cutSecondary" id="installDraft">导入剪映</button>`
    : "";
  const check = v.draftCompatibility || {};
  const detail = installed
    ? "请在剪映首页检查同名工程。若未显示或打不开，可使用兼容下载。"
    : check.warning || v.installError ||
      (v.destination
        ? "可将这份草稿导入本机剪映。"
        : "解压后将整个文件夹放入剪映草稿目录。");
  showCut(
    `<div class="row cutDone"><i>${icon("ok")}</i>${installed ? "已写入剪映草稿目录" : "剪映草稿已生成"} · 100%</div><h2>${E(v.installedName || displayProjectTitle(v.title))}</h2>
  <dl>${[
    ["原片时长", seconds(v.seconds)],
    ["粗剪时长", seconds(v.duration)],
    ["精简", v.cuts + " 处"],
    ["字幕", v.captions + " 条"],
  ]
    .map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`)
    .join("")}</dl>
  ${review ? `<p class="cutFacts">${E(review)}</p>` : ""}
  ${report?.points?.length ? `<details class="cutFacts"><summary>查看待核位置（剪映时间）</summary>
    ${report.points.map(p => `<div>${E(p.time)}　${E(p.text)}</div>`).join("")}</details>` : ""}
  <details class="cutFacts compatibleCut" ${check.warning && !installed ? "open" : ""}>
    <summary>兼容下载 · MP4 和独立字幕${check.version ? " · 检测到剪映 "+E(check.version) : ""}</summary>
    <p>${E(detail)}</p>
    <p>在剪映新建工程，将视频放到时间轴起点，再导入 SRT。字幕可编辑，视频已合并，无法直接调整原剪点。</p>
    <div class="row cutLinks"><button id="compatibleVideo" class="cutSecondary">生成并下载 MP4</button>
    <a class="cutSecondary" href="/rough/${v.id}/rough.srt" download>下载 SRT</a></div>
  </details>
  <div class="cutNext">
    ${!v.packageUrl && db.strategies && window.StrategyPicker ? '<div id="cutDirection"></div>' : ""}
    ${v.packageUrl ? "" : packagingChoice("cutPackaging")}
    <div class="row cutLinks">
      ${v.packageUrl
        ? `<a class="cutAction" href="${E(v.packageUrl)}">打开包装项目 ${icon("arrow")}</a>`
        : `<button class="cutAction" id="packageCut">进入特效包装 ${icon("arrow")}</button>`}
      ${btn}<a id="getDraft" class="cutSecondary" download="${E(v.filename)}" href="/rough/${v.id}/draft.zip">${icon("download")}下载草稿 ZIP</a>${another}
    </div>
    <div id="packageHint" aria-live="polite">${v.packageUrl
      ? "已关联包装项目，可继续上次的进度。"
      : "将用工作台粗剪版和校对字幕新建项目，自动生成创意提案。不含剪映里的后续修改。"}</div>
  </div>`,
    (check.warning && !installed ? "" : detail + " ") + "草稿引用工作台的原片副本，请保留该文件。",
  );
  $("#compatibleVideo").onclick = async function () {
    this.disabled = true;
    this.textContent = "正在生成无硬字幕视频…";
    try {
      await api("/rough-compatible", {id:v.id, preview:v.preview});
      const link = document.createElement("a");
      link.href = "/rough/" + v.id + "/rough.mp4";
      link.download = "rough.mp4"; link.className = "cutSecondary";
      link.textContent = "下载 MP4";
      this.replaceWith(link); link.click();
    } catch (e) {
      this.textContent = "重试生成 MP4"; this.disabled = false; hint(e.message);
    }
  };
  // A completed project only replays the illustration on an explicit deep link.
  if (v.engine === "chat" && v.preview && location.hash === "#cuts") openRoughView(v);
  const install = $("#installDraft");
  const pack = $("#packageCut");
  const direction = $("#cutDirection");
  let cutStrategy;
  if (direction) {
    cutStrategy = "智能导演";
    StrategyPicker.mount(direction, {value:cutStrategy, modal, close,
      onChange(name) { cutStrategy = name; }});
  }
  if (pack) pack.onclick = async () => {
    if (pack.disabled) return;
    const note = $("#packageHint");
    pack.disabled = true;
    const options=pack.closest(".cutNext").querySelectorAll(".packStyle input,.packStyle button,#cutDirection button");
    options.forEach(item=>item.disabled=true);
    if (install) install.disabled = true;
    pack.setAttribute("aria-busy", "true");
    pack.textContent = "正在准备视频…";
    note.textContent = "正在本机按剪点合成视频和原声，并带入校对字幕。完成后自动进入创意提案。";
    WorkUI.meter(note,"准备包装素材");
    try {
      const result = await api("/rough-package", {id:v.id, preview:v.preview, strategy:cutStrategy,
        packaging:$('input[name="cutPackaging"]:checked')?.value || "auto"});
      if (cutId === v.id && pack.isConnected) location.assign(result.url);
    } catch (e) {
      pack.removeAttribute("aria-busy");
      pack.innerHTML = "进入特效包装 " + icon("arrow");
      pack.disabled = false;
      options.forEach(item=>item.disabled=false);
      if (install) install.disabled = false;
      note.textContent = e.message || "项目创建未完成，粗剪草稿已保留。";
    }
  };
  if (!install) return;
  install.onclick = async () => {
    install.disabled = true;
    const progress = WorkUI.meter($("#cutState"),"导入草稿");
    if (pack) pack.disabled = true;
    try {
      const result = await api("/rough-jianying", { id: v.id, action: "install" });
      showResult({...result, packageUrl:v.packageUrl});
    } catch (e) {
      hint(e.message);
      progress.remove();
      install.disabled = false;
      if (pack) pack.disabled = false;
    }
  };
}
// Browser back/forward caching can restore the disabled loading button.
window.addEventListener("pageshow", e => {
  if (e.persisted && $("#packageCut")) monitorCut();
});
async function monitorCut() {
  if (!/^[a-f0-9]{32}$/.test(cutId)) return failCut("粗剪编号无效");
  try {
    const id = cutId;
    const v = await api("/rough/" + id + "/status");
    if (id !== cutId) return;
    if (v.id !== id) return failCut("任务已变化，请刷新后查看。", true);
    if (v.stage === "pending") return pendingCut(v);
    if (v.stage === "checking" && v.manualReview) return showAudition(v);
    if (v.stage === "chat" || v.canResume) return showCutRelay(v);
    if (["editing","checking"].includes(v.stage) && v.relayStatus === "unknown")
      return failCut("暂时无法确认助手是否还在处理，已保留进度。", true);
    if (v.stage === "ready") return showResult(v);
    if (v.stage === "error") return failCut(v.error);
    progressView(v);
    setTimeout(monitorCut, 1500);
  } catch {
    failCut("暂时无法读取任务，请检查工作台是否正在运行。", true);
  }
}
let pendingGroup = null, selectedRaw = "";
async function updateCut(parts) {
  const group = pendingGroup;
  const result = await api("/rough-sequence", {
    tokens: parts.map(p => p.token),
    ...(group ? {id:group.id, revision:group.revision} : {}),
  });
  if (!group) {
    history.replaceState(null, "", cutUrl + "&id=" + result.id);
    cutId = result.id;
    pendingCut(result);
    return;
  }
  const title = $("#cutName").value;
  pendingCut(result, $("#cutBrief").value);
  $("#cutName").value = title;
}
function lockCut(locked) {
  cutWorking = locked;
  $("#cutState").querySelectorAll("button,input,textarea").forEach(b => b.disabled = locked);
}
async function uploadCut(files) {
  if (cutWorking || !files.length) return;
  const batch = Array.from(files);
  lockCut(true);
  try {
    const parts = await stageVideos(batch, true, (name,i,pct) => {
      const msg = `正在上传第 ${i}/${batch.length} 段`;
      if (pendingGroup) $("#cutHint").textContent = msg + " · " + pct + "%";
      else cutProgress(name, msg, pct, true);
    });
    try {
      await updateCut([...(pendingGroup?.parts || []), ...parts]);
    } catch (e) {
      parts.forEach(p => forget(p.token));
      throw e;
    }
  } catch (error) {
    if (!pendingGroup) {
      $("#cutDrop").hidden = false;
      $("#cutState").hidden = true;
    }
    hint(error.message);
  } finally {
    lockCut(false);
    $("#cutHint").textContent = pendingGroup ? pendingGroup.message : "上传仅在本机暂存。点击「确认粗剪」才开始处理。";
  }
}
function initCut() {
  document.title = "视频粗剪 · SixUltra";
  $("#cutPage").hidden = false;
  // During a rolling upgrade the old loopback service may still own a paused job.
  // Only navigate on an explicit rough-cut visit, before any file selection.
  if (!db.roughChat && location.port === "5294")
    return location.replace("http://127.0.0.1:5295" + cutUrl + (cutId ? "&id=" + encodeURIComponent(cutId) : ""));
  if (!db.roughChat)
    return failCut("当前工作台服务尚未更新，请打开新版工作台。", true);
  $("#cutFile").onchange = e => {
    uploadCut(e.target.files);
    e.target.value = "";
  };
  $("#cutState").ondragover = e => { if (pendingGroup) e.preventDefault(); };
  $("#cutState").ondrop = e => {
    if (!pendingGroup) return;
    e.preventDefault();
    uploadCut(e.dataTransfer.files);
  };
  if (cutId) {
    $("#cutDrop").hidden = true;
    return monitorCut();
  }
  const drop = $("#cutDrop");
  drop.onclick = () => $("#cutFile").click();

  drop.ondragover = (e) => {
    e.preventDefault();
    drop.classList.add("dragging");
  };
  drop.ondragleave = () => drop.classList.remove("dragging");
  drop.ondrop = (e) => {
    e.preventDefault();
    drop.classList.remove("dragging");
    uploadCut(e.dataTransfer.files);
  };
}
Workspace.beforeLeave(() => {
  if (cutWorking || posting || uploading || addingMaterials || $("#packageCut[aria-busy]")) {
    hint("正在处理素材，请稍后切换。");
    return false;
  }
  return true;
});
function cards() {
  const q = query.toLowerCase().trim(),
    list = db.cases.filter(
      (c) =>
        (kind === "全部" || c.kind === kind) &&
        [c.name, c.category, ...c.tags].join(" ").toLowerCase().includes(q),
    );
  const scope = picker ? $("#modal") : $("#library");
  scope.querySelector(".caseGrid").innerHTML =
    list
      .map(
        (c) =>
          `<article><button data-show="${c.id}" class="cardBtn"><img src="/library/${c.id}/3.jpg" loading="lazy" alt=""><span class="caseName">${E(c.name)}</span><span class="fact">${E([c.kind, c.category, ms(c.duration)].filter(Boolean).join(" · "))}</span></button><div class="row split"><span class="muted">${E(c.status)}</span><button data-use="${c.id}" class="textAction">${picker ? "引用" : "用于新项目"} ↗</button></div></article>`,
      )
      .join("") ||
    `<div class="empty"><h2>${db.cases.length ? "没有匹配的灵感" : "收藏第一条灵感"}</h2><p>上传喜欢的视频，或在成片审阅中把这次包装存为模板。</p><button class="outline" data-ingest>采集参考视频</button></div>`;
}
function library() {
  const html = `<div class="row split"><h2>导演灵感库</h2><button class="primary" data-ingest>＋ 采集视频</button></div><div class="caseTools"><div class="choiceTabs">${["全部", "参考视频", "成片模板"].map((k) => `<button class="${kind === k ? "active" : "outline"}" data-kind="${k}">${k}</button>`).join("")}</div><input type="search" aria-label="搜索灵感" placeholder="搜索名称、类型或标签" value="${E(query)}"></div><section class="caseGrid"></section>`;
  if (picker) modal('<div class="picking">' + html + "</div>");
  else $("#library").innerHTML = html;
  (picker ? $("#modal") : $("#library")).querySelector("input").oninput = (
    e,
  ) => {
    query = e.target.value;
    cards();
  };
  cards();
}
async function openPicker() {
  picker = true;
  kind = "全部";
  query = "";
  await refresh();
  library();
}
$("#startBrief").onclick = $("#cite").onclick = $("#addCase").onclick = openPicker;
function ingest() {
  modal(
    `<div class="compact"><h2>采集参考视频</h2><p class="muted">本机提取八张关键帧和节奏特征，保存带声音的预览副本。</p><form id="ingest"><label>视频<input class="formfield" type="file" required accept=".mov,.mp4,.m4v,.webm,.mkv"></label><label>灵感名称<input class="formfield" maxlength="48" placeholder="留空按画面特征命名"></label><label>适用类型<select class="formfield"><option value="">不限</option>${categories.map((c) => "<option>" + c + "</option>").join("")}</select></label><label>特别想学的地方<textarea class="formfield" maxlength="1600" placeholder="选填，例如开场的剪切和运镜"></textarea></label><button class="primary">分析并收录</button>${db.canRelay ? '<label class="learn"><input type="checkbox" id="deep" checked> 同时提交助手精读并命名</label>' : ""}</form></div>`,
  );
  $("#ingest").onsubmit = async (e) => {
    e.preventDefault();
    const form = e.target,
      [file, name, category, note, go] = form.elements;
    go.disabled = true;
    go.textContent = "正在提取画面与声音…";
    const progress = WorkUI.meter(form,"采集参考视频");
    try {
      const learn = !!$("#deep")?.checked;
      const v = await api(
        "/collect?" +
          new URLSearchParams({
            file: file.files[0].name,
            name: name.value,
            category: category.value,
            note: note.value,
          }),
        file.files[0],
      );
      await refresh();
      if (!form.isConnected) {
        if (listing) library();
        return;
      }
      if (listing) library();
      detail(v.item);
      if (v.duplicate) hint("同一视频已经收录，已打开原案例。");
      else if (learn) $("[data-study]").click();
    } catch (e) {
      hint(e.message);
      progress.remove();
      go.disabled = false;
      go.textContent = "重新分析";
    }
  };
}
function componentList(recipe) {
  return `<section class="savedComponents"><h3>公共组件 · ${recipe.components.length}</h3>
    <p class="muted">点击时间可回看对应片段。新项目沿用组件参数和复用说明。</p>
    ${recipe.components.map(c => {
      const x=recipe.examples[c.id];
      return `<div><button class="textAction" data-at="${x.start}">${icon("film")} ${ms(x.start)}</button>
       <div><b>${E(c.name)}</b><p>${E(c.rule)}</p><small>可替换 · ${E(c.slots.join("、"))}</small></div></div>`;
    }).join("")}</section>`;
}
function detail(c) {
  const path = "/library/" + c.id + "/", reviewed = c.recipe?.schema === 2;
  modal(`<div class="caseDetail"><h2>${E(c.name)}</h2><p class="muted">${E([c.kind, c.status, ...c.tags].join(" · "))}</p>
 <video src="${path}preview.mp4" controls playsinline></video><div class="stills">${c.metrics.times.map((t, i) => `<button data-at="${t}"><img src="${path}${i}.jpg" alt="">${t.toFixed(1)}s</button>`).join("")}</div>
 <div class="row split"><button data-back>← 返回灵感库</button><div class="row">${reviewed ? "" : `<button data-study="${c.id}" class="outline">导演精读</button>`}<button class="primary" data-use="${c.id}">${listing ? "用于新项目" : "引用案例"}</button></div></div>
 ${c.note ? '<div class="tip">' + E(c.note) + "</div>" : ""}
 <p class="fact">${reviewed ? "来自审阅版 " + E(c.recipe.version) : c.recipe ? "来自审阅版 " + E(c.recipe.version) + " · " + c.recipe.sequence.length + " 镜" : c.status === "本机初析" ? "本机初析依据画面变化和音量提出建议。导演精读会结合实际内容修订。" : "导演分析"}</p>
 ${reviewed ? componentList(c.recipe) : c.recipe ? '<details class="sequence"><summary>逐镜节奏 · 点选镜头播放</summary>' + c.recipe.sequence.map((s, i) => `<button class="shotTime" data-at="${s.start}"><time>${ms(s.start)}</time><span>${E(s.kind)} · ${E(s.framing)}</span><small>${(s.end - s.start).toFixed(1)} 秒　${s.beats.length} 个动作　${s.accents.length} 个音效</small></button>`).join("") + "</details>" : ""}
 ${Object.entries(c.methods)
   .map(([k, v]) => `<div class="method"><b>${E(k)}</b><p>${E(v)}</p></div>`)
   .join("")}</div>`);
  $("#modal video").poster = path + "0.jpg";
  $("#modal video").onplay = () => $("#watch").pause();
  if (reviewed) return;
  $("[data-study]").onclick = async (e) => {
    const button = e.currentTarget;
    button.disabled = true;
    button.textContent = "正在发送…";
    const study = document.createElement("div");
    button.closest(".caseDetail").querySelector(".stills").after(study);
    WorkUI.meter(study,"提交精读");
    try {
      const r = await api("/study", { id: c.id, revision: c.revision });
      if (!button.isConnected) return;
      hint(relayMessage(r.status, "精读完成后自动更新。"));
      if (WorkUI.active(r.status)) {
        WorkUI.show(study,"导演精读",c.metrics.times.map((_,i)=>({src:path+i+".jpg"})),
          "参考视频 · 校样示意","等待精读结果",3/4,{progress:{percent:10,estimated:true,label:"参考视频已提交"}});
      } else study.remove();
      if (canSend(r.status)) {
        button.disabled = false;
        button.textContent = "重试发送";
        return;
      }
      button.textContent = "等待精读";
      clearInterval(studyTimer);
      studyTimer = setInterval(async () => {
        if (!$("[data-study]") || $("[data-study]").dataset.study !== c.id)
          return clearInterval(studyTimer);
        const next = await api("/case?id=" + c.id);
        if (next.revision !== c.revision) {
          clearInterval(studyTimer);
          hint("导演精读 100% · 已更新案例");
          await refresh();
          if (listing) library();
          if (dlg.open && $("[data-study]")?.dataset.study === c.id)
            detail(next);
        }
      }, 4500);
    } catch (e) {
      study.remove();
      if (!button.isConnected) return;
      button.disabled = false;
      button.textContent = "重试发送";
      hint(e.message);
    }
  };
}
document.addEventListener("click", async (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  const d = b.dataset;
  try {
    if (b.classList.contains("packZoom")) {
      const {src, alt} = b.querySelector("img");
      modal(`<button class="packLarge" type="button" aria-label="关闭${E(alt)}大图"><img src="${E(src)}" alt="${E(alt)}"></button>`);
      return;
    }
    if (b.classList.contains("packLarge")) return close();
    if (d.type) {
      s.category = d.type;
      settings();
      save();
    }
    if (d.pick) {
      const popup = b.closest("details");
      if (popup) popup.open = false;
      $("#" + d.pick + "Pick").click();
    }
    if (b.id === "clearCap") {
      s.capName = s.srt = "";
      media();
      save();
    }
    if (d.kind) {
      kind = d.kind;
      library();
    }
    if (d.ingest !== undefined) ingest();
    if (d.at) {
      const v = $("#modal video");
      v.currentTime = +d.at;
      if (b.classList.contains("shotTime") || b.closest(".savedComponents")) {
        v.play().catch(() => {});
        v.scrollIntoView({ block: "nearest" });
      }
    }
    if (d.show) {
      if (!listing) picker = true;
      detail(await api("/case?id=" + d.show));
    }
    if (d.back !== undefined) {
      if (!picker) close();
      await refresh();
      library();
    }
    if (d.use) choose(d.use);
    if (d.remove) remove(d.remove);
  } catch (ex) {
    hint(ex.message);
  }
});
(async () => {
  $("#create").hidden = listing || cutPage;
  $("#library").hidden = !listing;
  $("#name").value = s.title;
  brief.value = s.brief;
  $("#proposalText").value = s.proposalText;
  resize();
  restoring = true;
  busy();
  if (!cutPage && !listing) {
    label("正在读取工作台…");
    WorkUI.meter($("#save"),"读取工作台");
  }
  await refresh();
  if (cutPage) return initCut();
  for (const [id, previous] of Object.entries(s.aliases || {})) {
    const current = caseBy(id)?.name;
    if (current && previous && current !== previous)
      brief.value = brief.value.replaceAll("@" + previous, () => "@" + current);
  }
  s.brief = brief.value;
  pos = brief.value.length;
  if (listing) {
    document.title = "SixUltra · 导演灵感库";
    library();
    const selected = new URLSearchParams(location.search).get("id");
    if (selected && caseBy(selected)) detail(await api("/case?id=" + selected));
    return;
  }
  if (s.voice) {
    const [track] = await api("/staged-references", {tokens:[s.voice.token]});
    s.voice = track?.narration ? track : {...s.voice, missing:true};
  }
  settings();
  media();
  if (s.materials.length) {
    const tokens = s.materials.map(m => m.token);
    const items = await api("/staged-references", { tokens });
    s.materials = items.map((m, i) => m || { ...s.materials[i], missing: true });
  }
  showMaterials();
  if (s.videos.length) {
    const restored = [];
    for (const part of s.videos) {
      try {
        const meta = await api("/staged", { token: part.token });
        restored.push({ ...part, ...meta });
      } catch (e) {
        if (!e.message.includes("请重新上传视频")) throw e;
      }
    }
    const lost = restored.length !== s.videos.length;
    setVideos(restored);
    if (lost) label("部分视频暂存已过期，请补传并核对顺序", "error");
    else label("已恢复本机草稿", "ok");
  } else
    label(s.title || s.brief || s.proposalText || s.materials.length ? "已恢复本机草稿" : "草稿自动保存在本机", "ok");
  restoring = false;
  busy();
  if(s.voice?.missing) label("音频已过期，请重新上传或移除", "error");
})().catch((e) => {
  if (!cutPage && !listing) label("工作台加载失败", "error");
  hint(e.message);
});
