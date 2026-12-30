// Shared folder traversal, upload checks and inline references for the workbench.
window.Resources = (() => {
  const visual = ".jpg,.jpeg,.png,.webp,.gif,.mp4,.mov,.m4v,.webm,.mkv";
  const accept = visual + ",.mp3,.m4a,.wav,.aac,.flac,.ogg";
  const path = item => item.relativePath || item.name;
  const key = item => item.token || item.file;
  // Group only files from the same upload context. A folder reference is a
  // snapshot of its current members, never a request to read a local directory.
  function withFolders(items) {
    const groups = new Map();
    const visible = items.filter(item => !item.missing);
    for (const item of visible) {
      if (!item.relativePath) continue;
      const name = item.relativePath.split("/")[0] + "/";
      const id = JSON.stringify([item.group || item.source, name]);
      if (!groups.has(id)) groups.set(id,{name, source:item.source, members:[]});
      groups.get(id).members.push(key(item));
    }
    return [...groups.values(), ...visible];
  }
  const type = {image:"图片", video:"视频", audio:"音频"};
  function entriesOf(transfer) {
    const entries = Array.from(transfer.items || [], i => i.webkitGetAsEntry?.()).filter(Boolean);
    return entries.some(x => x.isDirectory) ? entries : null;
  }
  async function droppedMaterial(entries, canLoad) {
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
  async function collect(files, entries, current, allowed = accept) {
    const types = new Set(allowed.split(","));
    const canLoad = name => types.has(name.slice(name.lastIndexOf(".")).toLowerCase());
    const list = entries ? await droppedMaterial(entries, canLoad) :
      files.map(file => ({file, relative: file.webkitRelativePath || ""}));
    const existing = new Set(current.map(m => m.relativePath).filter(Boolean));
    const chosen = list.filter(({file, relative}) => {
      if (!canLoad(file.name) || relative.split("/").some(p => p.startsWith("."))) return false;
      if (relative && existing.has(relative)) return false;
      if (relative) existing.add(relative);
      return true;
    });
    if (!chosen.length) throw Error("没有可新增的素材，请检查文件格式或是否已添加同路径素材。");
    if (chosen.length + current.length > 200) throw Error("每组最多 200 份素材，请选择较小的子目录。");
    if (chosen.some(x => x.relative))
      chosen.sort((a,b) => (a.relative || a.file.name).localeCompare(b.relative || b.file.name, "zh", {numeric:true}));
    return {chosen, skipped: list.length - chosen.length};
  }
  async function stage(file, relative, {cover = false} = {}) {
    if (!file.size || file.size > 1024 ** 3) throw Error("文件为空或超过 1 GB");
    const query = new URLSearchParams({file:file.name, relative});
    if (cover) query.set("cover","1");
    const res = await fetch("/stage-reference?" + query, {method:"POST", body:file});
    const item = await res.json();
    if (!res.ok) throw Error(item.error || "上传失败");
    return item;
  }
  function forget(token) {
    fetch("/forget", {method:"POST", body:JSON.stringify({token}), keepalive:true}).catch(() => {});
  }
  const used = (refs, text) => Object.fromEntries(Object.entries(refs).filter(([label]) => text.includes(label)));
  function remove(refs, items, fields) {
    const keys = new Set(items.map(key));
    for (const [label, id] of Object.entries(refs)) {
      if (Array.isArray(id)) {
        refs[label] = id.filter(k => !keys.has(k));
        if (refs[label].length) continue;
      } else if (!keys.has(id)) continue;
      delete refs[label];
      for (const field of fields) {
        if (!field.value.includes(label)) continue;
        field.value = field.value.replaceAll(label, "");
        field.dispatchEvent(new Event("input", {bubbles:true}));
      }
    }
  }

  // Keep focus and selection in the actual textarea, including inside modal dialogs.
  function install(selector, config) {
    let field, options, index, start, end;
    const menu = document.createElement("div");
    menu.className = "resource-menu";
    menu.id = "resource-menu";
    menu.setAttribute("role","listbox");
    menu.setAttribute("aria-label","引用素材");
    function close() {
      field?.removeAttribute("aria-activedescendant");
      field?.removeAttribute("aria-controls");
      menu.remove();
      field = null;
    }
    function position() {
      if (!field?.isConnected) return close();
      const r = field.getBoundingClientRect();
      const top = r.top > innerHeight - r.bottom;
      const w = Math.min(400, innerWidth - 24);
      Object.assign(menu.style, {
        width:w + "px", left:Math.max(12,Math.min(r.left,innerWidth-w-12)) + "px",
        top:top ? "auto" : r.bottom + 6 + "px",
        bottom:top ? innerHeight - r.top + 6 + "px" : "auto",
        maxHeight:Math.min(304, Math.max(90,(top ? r.top : innerHeight-r.bottom)-20)) + "px",
      });
    }
    function highlight(i) {
      if (!options.length) return;
      menu.children[index]?.setAttribute("aria-selected","false");
      index = (i+options.length)%options.length;
      const row = menu.children[index];
      row.setAttribute("aria-selected","true");
      field.setAttribute("aria-activedescendant",row.id);
      if (row.offsetTop < menu.scrollTop) menu.scrollTop = row.offsetTop;
      else if (row.offsetTop+row.offsetHeight > menu.scrollTop+menu.clientHeight)
        menu.scrollTop = row.offsetTop+row.offsetHeight-menu.clientHeight;
    }
    function choose(i) {
      const area = field, item = options[i];
      if (!area || !item) return;
      const {refs, library} = config(area);
      const text = item.library ? "@" : item.label + " ";
      if (area.value.length + text.length - (end-start) > area.maxLength) {
        menu.textContent = "已达字数限制，请精简文字再引用";
        options = [];
        return;
      }
      if (!item.library) refs[item.label] = item.members || key(item);
      close();
      area.setRangeText(text, start, end, "end");
      area.dispatchEvent(new Event("input",{bubbles:true}));
      if (item.library) library();
      else area.focus();
    }
    function show(area, button = false) {
      const caret = area.selectionStart;
      const match = area.value.slice(0,caret).match(/[@＠]([^@＠【】\n]{0,150})$/u);
      if (!match && !button) return close();
      field = area;
      start = match ? caret-match[0].length : caret;
      end = area.selectionEnd;
      const query = (match?.[1] || "").trim().toLowerCase();
      const {items, refs, library} = config(area);
      const labels = new Map(Object.entries(refs).map(([label,id]) => [label,JSON.stringify(id)]));
      const assigned = new Map([...labels].map(([label,id]) => [id,label]));
      options = [];
      for (const item of withFolders(items)) {
        const id = JSON.stringify(item.members || key(item));
        const name = path(item).replace(/[\r\n]/g," ").replaceAll("】","］");
        let label = assigned.get(id) || "@【" + name + "】";
        for (let n = 2; labels.has(label) && labels.get(label) !== id; n++)
          label = "@【" + name + " · " + n + "】";
        labels.set(label,id);
        if ((label + " " + (item.source || "") + " " + (item.members ? "文件夹" : type[item.kind])).toLowerCase().includes(query))
          options.push({...item,label});
      }
      if (library && "导演灵感库".includes(query)) options.unshift({library:true});
      menu.replaceChildren();
      for (const [i,item] of options.entries()) {
        const row = document.createElement("div");
        row.id = "asset-option-" + i;
        row.setAttribute("role","option");
        const title = document.createElement("b"), sub = document.createElement("small");
        title.textContent = item.library ? "引用导演灵感库" : item.label.slice(2,-1);
        sub.textContent = item.library ? "创意案例" : [item.source,item.members ? "文件夹 · " + item.members.length + " 份" : item.projectClip ? "" : type[item.kind] || "素材"].filter(Boolean).join(" · ");
        row.title = title.textContent;
        if (item.token && !item.projectClip && item.kind !== "audio") {
          const thumb = new Image();
          thumb.loading = "lazy";
          thumb.alt = "";
          thumb.src = item.thumb || "/staged-reference/" + encodeURIComponent(item.token) + "/thumb";
          row.append(thumb);
        }
        row.append(title,sub);
        row.onclick = () => choose(i);
        menu.append(row);
      }
      if (!options.length) menu.textContent = query ? "没有匹配的素材" : "请先上传文件或添加文件夹";
      (area.closest("dialog") || document.body).append(menu);
      area.setAttribute("aria-controls",menu.id);
      menu.scrollTop = 0;
      index = 0;
      position();
      highlight(0);
    }
    menu.onmousedown = e => e.preventDefault();
    document.addEventListener("input", e => {
      if (e.target.matches(selector) && !e.isComposing && e.isTrusted) show(e.target);
    });
    document.addEventListener("compositionend", e => {
      if (e.target.matches(selector)) show(e.target);
    });
    document.addEventListener("keydown", e => {
      if (!field || e.target !== field || e.isComposing) return;
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
      else if (e.key === "Enter" && options.length) { e.preventDefault(); choose(index); }
      else if (["ArrowUp","ArrowDown"].includes(e.key)) {
        e.preventDefault(); highlight(index + (e.key === "ArrowUp" ? -1 : 1));
      } else if (["ArrowLeft","ArrowRight","Home","End","Tab","Enter"].includes(e.key)) close();
    },true);
    document.addEventListener("focusout",e => { if (e.target === field) close(); });
    document.addEventListener("pointerdown",e => { if (!menu.contains(e.target)) close(); },true);
    document.addEventListener("scroll",e => { if (field && e.target !== menu) position(); },true);
    window.addEventListener("resize",() => { if (field) position(); });
    return area => { area.focus(); show(area,true); };
  }
  return {install, path, key, used, remove, entriesOf, collect, stage, forget, visual, accept};
})();
