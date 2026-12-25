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
  ok: "M4 13l5 5L20 6",
};
const icon = (k) =>
  '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.7"><path d="' +
  icons[k] +
  '"/></svg>';
document
  .querySelectorAll("[data-i]")
  .forEach((i) => (i.innerHTML = icon(i.dataset.i)));
const categories = ["口播", "资讯", "实操", "产品展示", "自定义"],
  typeHints = [
    "保留真人讲解，用贴片和图解突出观点",
    "梳理事件脉络，结合信源与数据对照",
    "放大关键操作，展示步骤和结果",
    "产品宣传片，用真实演示突出差异",
    "自己写创意说明，可引用灵感库案例",
  ];
const listing = location.pathname === "/library",
  dlg = $("dialog"),
  brief = $("#brief");
const fresh = () => ({
  category: "口播",
  title: "",
  ids: [],
  brief: "",
  proposalText: "",
  materials: [],
  srt: "",
  videoName: "",
  capName: "",
});
const storage = "sixultra.settings.v2";
let s = { ...fresh(), ...JSON.parse(localStorage.getItem(storage) || "null") },
  db = { projects: [], cases: [] },
  posting = false,
  uploading = false,
  addingMaterials = false,
  restoring = false;
let pos = s.brief.length,
  kind = "全部",
  query = "",
  picker = false,
  timed,
  objectURL = "",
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
      "#create button:not(#generate), #create input,#create textarea",
    )
    .forEach((b) => (b.disabled = posting));
  $("#cancel").disabled = posting || uploading || addingMaterials;
  $("#materialDrop").disabled = $("#addFolder").disabled = $("#addMaterial").disabled =
    posting || addingMaterials || restoring || s.materials.length >= 200;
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
    '<span class="muted">写下创意，或输入 @ 从灵感库选择参考。</span>';
  paint();
}
function settings() {
  const custom = s.category === "自定义";
  $("#types").innerHTML = categories
    .map(
      (type, i) =>
        `<button class="${type === s.category ? "active" : ""}" aria-pressed="${type === s.category}" data-type="${type}">${icon(["mic", "news", "mouse", "box", "pen"][i])}<span>${type}</span><small>${typeHints[i]}</small></button>`,
    )
    .join("");
  $("#writing").hidden = !custom;
  $("#typeHint").textContent = typeHints[categories.indexOf(s.category)];
  $("#proposalText").placeholder = [
    "例如，开场保留真人，讲到增长时用上传的图表，重点放大最后一段曲线。",
    "例如，先放报道原图，再放大关键数字。保留来源和日期。",
    "例如，开头先看成果，演示时放大鼠标附近的操作。参考视频只借鉴节奏。",
    "例如，开场让一条原片展开成整套分镜。用录屏演示操作，停在修改前后对比。参考片只借鉴节奏。",
    "补充素材的具体用法，例如，首图用作开场，视频只参考转场节奏。",
  ][categories.indexOf(s.category)];
  if (custom) {
    brief.placeholder =
      "描述你想要的画面和节奏，也可以输入 @ 引用灵感。\n例如，开场让十张卡片飞入，演示时放大操作区，人物移至左侧。";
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
  s.category = "自定义";
  if (!s.ids.includes(id)) s.ids.push(id);
  const end = Math.min(brief.value.length, pos),
    start = brief.value[end - 1] === "@" ? end - 1 : end;
  brief.setRangeText("@" + c.name + " ", start, end, "end");
  pos = brief.selectionStart;
  refs();
  save();
  close();
  if (listing) location.href = "/new";
  else brief.focus();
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
  if (e.data === "@" && !e.isComposing) openPicker();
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
function media() {
  const ratio = (a, b) => (b ? ratio(b, a % b) : a),
    m = s.meta,
    r = m && ratio(m.width, m.height),
    cc = s.srt ? s.srt.split("-->").length - 1 : 0;
  for (const [selector, key, ico, none, details] of [
    [
      "videoRow",
      "video",
      "film",
      "选择视频",
      m
        ? `${m.width} × ${m.height}　·　${m.width / r}:${m.height / r}　·　${+m.fps
            .split("/")
            .reduce((a, b) => a / b)
            .toFixed(2)} fps`
        : "作为包装底片",
    ],
    ["capRow", "cap", "cc", "添加字幕", cc ? cc + " 条字幕" : "SRT · 可选"],
  ]) {
    let name = s[key + "Name"];
    $("#" + selector).innerHTML =
      `<div class="fileLine"><i>${icon(ico)}</i><div><b title="${E(name)}">${E(name || none)}</b><small>${details}</small></div>${name ? '<i class="good">' + icon("ok") + "</i>" : ""}<button data-pick="${key}" title="${name ? "替换" : "添加"}${key === "video" ? "视频" : "字幕"}">${name ? icon("swap") : icon("upload")}</button>${key === "cap" && name ? '<button id="clearCap" aria-label="移除字幕">×</button>' : ""}</div>`;
  }
  $("#mediaHint").textContent = s.srt
    ? "生成提案前会校验字幕顺序和视频时长。"
    : "未上传字幕时，将在本机自动识别。";
}
function showVideo(url) {
  if (objectURL) URL.revokeObjectURL(objectURL);
  objectURL = url.startsWith("blob:") ? url : "";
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
async function upload(files) {
  if (uploading || posting || restoring) return;
  const list = Array.from(files),
    cap = list.find((x) => /\.srt$/i.test(x.name)),
    vid = list.find((x) => /\.(mov|mp4|m4v|webm|mkv)$/i.test(x.name));
  if (!list.length) return;
  if (list.length !== Number(!!cap) + Number(!!vid))
    return hint("一次请选择一个视频和一份可选的 SRT");
  uploading = true;
  busy();
  try {
    let text;
    if (cap) {
      if (cap.size > 4000000) throw Error("字幕文件太大");
      text = new TextDecoder("utf-8", { fatal: true }).decode(
        await cap.arrayBuffer(),
      );
      if (!text.includes("-->")) throw Error("请选择有效的 SRT 字幕");
    }
    if (vid) {
      label("正在读取视频…");
      const old = s.token;
      const meta = await api(
        "/stage-video?file=" + encodeURIComponent(vid.name),
        vid,
      );
      if (
        !$("#name").value.trim() ||
        $("#name").value === s.videoName.replace(/\.[^.]+$/, "")
      )
        $("#name").value = vid.name.replace(/\.[^.]+$/, "").slice(0, 96);
      s.meta = meta;
      s.videoName = vid.name;
      s.token = meta.token;
      showVideo(URL.createObjectURL(vid));
      if (old) api("/forget", { token: old }).catch(() => {});
    }
    if (cap) {
      s.srt = text;
      s.capName = cap.name;
    }
    uploading = false;
    resize();
    media();
    save();
  } catch (e) {
    label(e.message, "error");
  } finally {
    uploading = false;
    busy();
  }
}
for (const id of ["files", "videoPick", "capPick"])
  $("#" + id).onchange = (e) => {
    upload(e.target.files);
    e.target.value = "";
  };
$("#choose").onclick = $("#pick").onclick = () => $("#files").click();
const area = $("#media");
area.ondragover = (e) => {
  e.preventDefault();
  area.classList.add("dragging");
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
  const missing = s.materials.some(m => m.missing);
  materialStatus(missing ? "有素材已失效。请移除后重新上传。" :
    s.materials.length ? `已添加 ${s.materials.length} / 200 份素材 · 点击预览，可继续拖入或粘贴` : "", missing);
  busy();
}
function forget(token) {
  fetch("/forget", {method: "POST", body: JSON.stringify({token}), keepalive: true}).catch(() => {});
}
$("#materialList").onclick = (e) => {
  const b = e.target.closest("button");
  if (!b || posting || restoring || addingMaterials) return;
  const i = Number(b.dataset.viewMaterial ?? b.dataset.deleteMaterial);
  const m = s.materials[i];
  if (!m) return;
  if (b.dataset.deleteMaterial !== undefined) {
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
  s.materials = s.materials.filter(m => folderOf(m) !== folder);
  showMaterials();
  save();
  removed.forEach(m => forget(m.token));
};
const materialTypes = new Set($("#materialFiles").accept.split(","));
const canLoad = name => materialTypes.has(name.slice(name.lastIndexOf(".")).toLowerCase());
async function droppedMaterial(entries) {
  const result = [];
  async function walk(entry, prefix) {
    if (entry.name.startsWith(".")) return;
    if (entry.isFile) {
      if (!canLoad(entry.name)) return;
      const file = await new Promise((resolve, reject) => entry.file(resolve, reject));
      result.push({file, relative: prefix ? prefix + entry.name : ""});
      if (result.length > 200) throw Error("素材超过 200 份，请选择较小的子目录。");
    } else if (entry.isDirectory) {
      const reader = entry.createReader();
      while (true) {
        const page = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
        if (!page.length) break;
        for (const child of page) await walk(child, prefix + entry.name + "/");
      }
    }
  }
  for (const entry of entries) await walk(entry, "");
  return result;
}
async function addMaterials(files, entries) {
  if (posting || restoring || addingMaterials || !files.length && !entries?.length) return;
  addingMaterials = true;
  busy();
  const errors = [];
  let note = "";
  try {
    materialStatus("正在整理本地素材…");
    const list = entries ? await droppedMaterial(entries) :
      files.map(file => ({file, relative: file.webkitRelativePath || ""}));
    const existing = new Set(s.materials.map(m => m.relativePath).filter(Boolean));
    const chosen = list.filter(({file, relative}) => {
      if (!canLoad(file.name) || relative.split("/").some(part => part.startsWith("."))) return false;
      if (relative && existing.has(relative)) return false;
      if (relative) existing.add(relative);
      return true;
    });
    if (!chosen.length) throw Error("没有可新增的图片、视频或音频。已添加的同路径素材会跳过。");
    if (chosen.some(x => x.relative))
      chosen.sort((a,b) => (a.relative || a.file.name).localeCompare(b.relative || b.file.name, "zh", {numeric:true}));
    if (chosen.length + s.materials.length > 200)
      throw Error(`找到 ${chosen.length} 份新素材，超出 200 份上限。请选择较小的子目录。`);
    const skipped = list.length - chosen.length;
    for (const [i, {file, relative}] of chosen.entries()) {
      materialStatus(`正在导入 ${i + 1} / ${chosen.length} · ${relative || file.name}`);
      try {
        if (!file.size || file.size > 1024 ** 3) throw Error("文件为空或超过 1 GB");
        const query = new URLSearchParams({file: file.name, relative});
        const item = await api("/stage-reference?" + query, file);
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
  const entries = Array.from(e.dataTransfer.items || [], item => item.webkitGetAsEntry?.()).filter(Boolean);
  addMaterials(Array.from(e.dataTransfer.files), entries.some(x => x.isDirectory) ? entries : null);
};
document.addEventListener("paste", e => {
  if ($("#create").hidden || dlg.open || !e.clipboardData?.files.length) return;
  e.preventDefault();
  addMaterials(Array.from(e.clipboardData.files));
});
$("#generate").onclick = async () => {
  if (posting || uploading || addingMaterials || restoring || s.materials.some(m => m.missing)) return;
  if (!s.token) return label("请先上传剪辑好的视频", "error");
  if (!$("#name").value.trim()) return $("#name").focus();
  if (s.category === "自定义" && !brief.value.trim() && !s.proposalText.trim() && !s.materials.length) {
    label("请填写创意说明或提供提案建议", "error");
    return brief.focus();
  }
  save();
  posting = true;
  busy();
  $("#watch").pause();
  label(
    s.srt
      ? "正在核对字幕、截取画面并创建项目…"
      : "正在本机识别字幕，长视频需要一些时间…",
  );
  try {
    // Keep the unfinished custom draft local when a preset is selected.
    const { token, title, category, srt } = s;
    const payload = { token, title, category, srt, notify: true };
    if (s.proposalText.trim() || s.materials.length)
      payload.proposal = { text: s.proposalText.trim(), tokens: s.materials.map(m => m.token) };
    if (category === "自定义")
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
  if (!confirm("清空新建草稿、暂存视频和提案素材？已创建的项目不会受影响。")) return;
  if (s.token) forget(s.token);
  s.materials.forEach(m => forget(m.token));
  localStorage.removeItem(storage);
  location.href = "/new";
};
const cutStages = {
  pending: "等待确认",
  chat: "等待对话接手",
  editing: "大模型审读原稿、处理重录和字幕",
  checking: "复核剪后文稿与音频接缝",
  installing: "导入剪映草稿",
  queued: "准备初剪",
  transcribing: "识别口播字幕",
  reading: "本机语义审稿 · 识别口误和重录",
  reviewing: "复审剪后文稿 · 检查漏剪和误删",
  cutting: "整理字幕和剪点",
  drafting: "写入剪映草稿",
  ready: "草稿已生成",
  error: "初剪未完成",
};
const cutPage =
  !listing && new URLSearchParams(location.search).get("task") === "rough";
const cutUrl = "/new?task=rough";
const cutId = new URLSearchParams(location.search).get("id");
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
function projectRow(p) {
  return `<a href="${E(p.url)}" class="caseRow"><span>${E(p.title)}<small>${E(p.category)} · ${new Date(p.updated * 1000).toLocaleDateString()}</small></span><b>${E(stages[p.stage])} →</b></a>`;
}
function cutHistory() {
  const rows = db.projects
    .filter((p) => p.stage.startsWith("cut-") && !p.url.endsWith("id=" + cutId))
    .slice(0, 4);
  $("#cutList").innerHTML = rows.map(projectRow).join("");
  $("#cutHistory").hidden = !rows.length;
}
function showCut(html, message) {
  $("#cutDrop").hidden = true;
  $("#cutState").hidden = false;
  $("#cutState").innerHTML = html;
  $("#cutHint").textContent = message;
}
const another = '<a class="cutAgain" href="/new?task=rough">再剪一个</a>';
function failCut(text, retry = false) {
  showCut(
    `<h2>初剪未完成</h2><p>${E(text)}</p><a class="cutAction" href="${retry ? E(location.href) : cutUrl}">${retry ? "刷新进度" : "重新选择视频"}</a>`,
    retry ? "刷新只查看原任务，不会重复初剪。" : "请使用含清晰人声的原片。",
  );
}
function cutProgress(title, text, percent) {
  showCut(
    `<h2>${E(title)}</h2><div class="row split"><span>${E(text)}</span><span>${percent == null ? "" : percent + "%"}</span></div><progress max="100" ${percent == null ? "" : 'value="' + percent + '"'} aria-label="${E(text)}"></progress>`,
    cutWorking
      ? "正在上传到本机，请保持页面打开。"
      : "可离开此页，稍后从「最近项目」查看进度。",
  );
}
function pendingCut(v) {
  const rawId = /^[a-f\d-]{32,36}$/i.test(v.title);
  const title = rawId
    ? new Date().toLocaleDateString("zh-CN", {
        month: "long",
        day: "numeric",
      }) + " 口播初剪"
    : v.title.slice(0, 43) + " · 初剪";
  showCut(
    `<div class="cutReview">
    <div class="cutVideo"><video id="reviewRaw" controls playsinline preload="metadata" src="/staged/${v.id}"></video><small hidden>当前编码无法预览，可继续初剪</small></div>
    <section><div class="row cutDone"><i>${icon("ok")}</i>已上传，等待确认</div>
    <h2>${E(v.filename)}</h2><div class="cutFacts">${ms(v.duration)}　·　${v.width} × ${v.height}</div>
    <label for="cutName">剪映草稿名称</label>
    <input id="cutName" maxlength="48" value="${E(title)}" />
    <div class="row cutLinks"><button id="confirmCut" class="cutAction">${icon("cut")}确认初剪</button><button id="discardCut">重新选择</button></div></section></div>`,
    "确认后自动发送到原对话，由大模型初剪并复核。" +
      (db.canInstall ? "完成后自动导入剪映。" : "未找到本机剪映目录，将保留草稿 ZIP。"),
  );
  const preview = $("#reviewRaw");
  preview.onerror = () => {
    preview.hidden = true;
    preview.nextElementSibling.hidden = false;
  };
  if (preview.error) preview.onerror();
  const confirm = $("#confirmCut"),
    discard = $("#discardCut");
  async function submit(start) {
    if (confirm.disabled) return;
    if (start && !$("#cutName").value.trim()) return $("#cutName").focus();
    confirm.disabled = discard.disabled = true;
    preview.pause();
    try {
      if (!start) {
        await api("/forget", { token: v.id });
        return location.replace(cutUrl);
      }
      confirm.textContent = "正在发送到对话…";
      await api("/rough-confirm", {
        id: v.id,
        confirmed: true,
        title: $("#cutName").value.trim(),
      });
      await monitorCut();
    } catch (e) {
      confirm.textContent = "确认初剪";
      confirm.disabled = discard.disabled = false;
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
      `<h2>${E(v.title)}</h2><p>${E(relayMessage(sent, ""))}</p>
      <div class="row cutLinks"><button id="retryCut" class="cutAction">重新发送到对话</button>${another}</div>`,
      "视频已保留。重试只发送这次初剪任务，无需重新上传。",
    );
    const retry = $("#retryCut");
    retry.onclick = async () => {
      if (retry.disabled) return;
      retry.disabled = true;
      retry.textContent = "正在发送…";
      try {
        await api("/rough-confirm", {id: v.id, confirmed: true, retryAttempt: v.relayAttempt});
      } catch (e) {
        hint(e.message);
      }
      await monitorCut();
    };
    return;
  }
  cutProgress(v.title, v.error || relayMessage(sent, "等待大模型接手初剪。"));
  if (sent === "waiting" || sent === "unknown")
    $("#cutHint").textContent = "可以回到启动工作台的对话查看队列，无需复制指令或重复提交。";
  setTimeout(monitorCut, 2200);
}
function showResult(v) {
  const seconds = (x) => Number(x.toFixed(2)) + " 秒";
  const report = v.editorial;
  const review = !report ? "" : report.mode === "basic"
    ? "本机语义审稿未完成，仅执行基础初剪。请复核口误和重录。"
    : [
        report.mode === "chat" ? "对话模型已初剪并复核" :
          report.mode === "partial" ? "部分语义判断未完成" : `语义审稿完成，剪后复审 ${report.rounds} 轮`,
        report.mode === "chat" ? `内容删剪 ${report.edits} 处` : `剪去重录 ${report.retakes} 处`,
        report.fixes ? `校正字幕 ${report.fixes} 处` : "",
        report.flagged ? `保留待核 ${report.flagged} 处` : "",
      ].filter(Boolean).join(" · ");
  const installed = !!v.installedName;
  const btn = !installed && v.destination
    ? `<button class="cutAction" id="installDraft">${icon("download")}导入剪映</button>`
    : "";
  const detail = installed
    ? "在剪映首页的「本地草稿」中选择上方同名工程即可打开。"
    : v.installError ||
      (v.destination
        ? "可将这份草稿导入本机剪映。"
        : "解压后将整个文件夹放入剪映草稿目录。");
  showCut(
    `<div class="row cutDone"><i>${icon("ok")}</i>${installed ? "已导入剪映 · 本地草稿" : "剪映草稿已生成"}</div><h2>${E(v.installedName || v.title)}</h2>
  <dl>${[
    ["原片时长", seconds(v.seconds)],
    ["初剪时长", seconds(v.duration)],
    ["精简", v.cuts + " 处"],
    ["字幕", v.captions + " 条"],
  ]
    .map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`)
    .join("")}</dl>
  ${review ? `<p class="cutFacts">${E(review)}</p>` : ""}
  ${report?.points?.length ? `<details class="cutFacts"><summary>查看待核位置（剪映时间）</summary>
    ${report.points.map(p => `<div>${E(p.time)}　${E(p.text)}</div>`).join("")}</details>` : ""}
  <div class="row cutLinks">${btn}<a id="getDraft" class="${btn ? "cutSecondary" : "cutAction"}" download="${E(v.filename)}" href="/rough/${v.id}/draft.zip">${icon("download")}下载草稿 ZIP</a>${another}</div>`,
    detail + " 草稿引用工作台的原片副本，请保留该文件。",
  );
  const install = $("#installDraft");
  if (!install) return;
  install.onclick = async () => {
    install.disabled = true;
    try {
      const result = await api("/rough-jianying", { id: v.id, action: "install" });
      showResult(result);
    } catch (e) {
      hint(e.message);
      install.disabled = false;
    }
  };
}
async function monitorCut() {
  if (!/^[a-f0-9]{32}$/.test(cutId)) return failCut("初剪编号无效");
  try {
    const v = await api("/rough/" + cutId + "/status");
    if (v.stage === "pending") return pendingCut(v);
    if (v.stage === "chat") return showCutRelay(v);
    if (v.stage === "ready") return showResult(v);
    if (v.stage === "error") return failCut(v.error);
    cutProgress(
      v.title,
      v.error || cutStages[v.stage],
      v.stage === "transcribing" ? v.percent : null,
    );
    setTimeout(monitorCut, 1500);
  } catch {
    failCut("暂时无法读取任务，请检查工作台是否正在运行。", true);
  }
}
function uploadCut(files) {
  if (cutWorking || !files.length) return;
  const file = files[0];
  if (
    files.length !== 1 ||
    !/.+\.(mov|mp4|m4v|mkv|webm)$/i.test(file.name) ||
    !file.size ||
    file.size > 32 * 1024 ** 3
  )
    return hint("请选择一段 32 GB 以内的视频。");
  cutWorking = true;
  cutProgress(file.name, "正在上传", 0);
  const req = new XMLHttpRequest();
  req.open("POST", "/rough-upload?file=" + encodeURIComponent(file.name));
  req.responseType = "json";
  req.upload.onprogress = (e) => {
    if (e.lengthComputable)
      cutProgress(
        file.name,
        "正在上传",
        Math.round((e.loaded / e.total) * 100),
      );
  };
  req.onerror = () => {
    cutWorking = false;
    failCut("连接中断，请在最近项目中核对任务状态。");
  };
  req.onload = () => {
    cutWorking = false;
    if (req.status !== 200 || !req.response?.id)
      return failCut(req.response?.error || "未能读取原片。");
    location.replace(cutUrl + "&id=" + req.response.id);
  };
  req.send(file);
}
function initCut() {
  document.title = "视频初剪 · SIXULTRA";
  $("#cutPage").hidden = false;
  $("#new").classList.remove("cur");
  $("#cutTab").classList.add("cur");
  $("#cutTab").setAttribute("aria-current", "page");
  $("#allCuts").onclick = () => $("#recent").click();
  cutHistory();
  // During a rolling upgrade the old loopback service may still own a paused job.
  // Only navigate on an explicit rough-cut visit, before any file selection.
  if (!db.roughChat && location.port === "5294")
    return location.replace("http://127.0.0.1:5295" + cutUrl + (cutId ? "&id=" + encodeURIComponent(cutId) : ""));
  if (!db.roughChat)
    return failCut("当前工作台服务尚未更新，请打开新版工作台。", true);
  if (cutId) {
    $("#cutDrop").hidden = true;
    return monitorCut();
  }
  const drop = $("#cutDrop");
  drop.onclick = () => $("#cutFile").click();
  $("#cutFile").onchange = (e) => uploadCut(e.target.files);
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
$("#cutTab").onclick = () => {
  if (!cutWorking) location.href = cutUrl;
};

$("#recent").onclick = async () => {
  await refresh();
  modal(
    "<h2>最近项目</h2>" +
      db.projects.map(projectRow).join("") +
      '<p class="tip">选择项目继续处理，或查看已生成的初剪草稿。</p>',
  );
};
$("#new").onclick = () => (location.href = "/new");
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
$("#cite").onclick = $("#addCase").onclick = openPicker;
function ingest() {
  modal(
    `<div class="compact"><h2>采集参考视频</h2><p class="muted">本机提取八张关键帧和节奏特征，保存带声音的预览副本。</p><form id="ingest"><label>视频<input class="formfield" type="file" required accept=".mov,.mp4,.m4v,.webm,.mkv"></label><label>灵感名称<input class="formfield" maxlength="48" placeholder="留空按画面特征命名"></label><label>适用类型<select class="formfield"><option value="">不限</option>${categories.map((c) => "<option>" + c + "</option>").join("")}</select></label><label>特别想学的地方<textarea class="formfield" maxlength="1600" placeholder="选填，例如开场的剪切和运镜"></textarea></label><button class="primary">分析并收录</button>${db.canRelay ? '<label class="learn"><input type="checkbox" id="deep" checked> 同时发回原对话，由导演精读并命名</label>' : ""}</form></div>`,
  );
  $("#ingest").onsubmit = async (e) => {
    e.preventDefault();
    const form = e.target,
      [file, name, category, note, go] = form.elements;
    go.disabled = true;
    go.textContent = "正在提取画面与声音…";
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
    try {
      const r = await api("/study", { id: c.id, revision: c.revision });
      if (!button.isConnected) return;
      hint(relayMessage(r.status, "精读完成后自动更新。"));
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
          await refresh();
          if (listing) library();
          if (dlg.open && $("[data-study]")?.dataset.study === c.id)
            detail(next);
        }
      }, 4500);
    } catch (e) {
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
    if (d.type) {
      s.category = d.type;
      settings();
      save();
    }
    if (d.pick) $("#" + d.pick + "Pick").click();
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
    document.title = "SIXULTRA · 导演灵感库";
    $("#new").classList.remove("cur");
    $(".liblink").setAttribute("aria-current", "page");
    library();
    const selected = new URLSearchParams(location.search).get("id");
    if (selected && caseBy(selected)) detail(await api("/case?id=" + selected));
    return;
  }
  settings();
  media();
  if (s.materials.length) {
    const tokens = s.materials.map(m => m.token);
    const items = await api("/staged-references", { tokens });
    s.materials = items.map((m, i) => m || { ...s.materials[i], missing: true });
  }
  showMaterials();
  if (s.token) {
    try {
      await api("/staged", { token: s.token });
      showVideo("/staged/" + s.token);
      label("已恢复本机草稿", "ok");
    } catch {
      delete s.token;
      delete s.meta;
      s.videoName = "";
      media();
      label("已恢复草稿，请重新上传视频", "error");
    }
  } else
    label(s.title || s.brief || s.proposalText || s.materials.length ? "已恢复本机草稿" : "草稿自动保存在本机", "ok");
  restoring = false;
  busy();
})().catch((e) => hint(e.message));
