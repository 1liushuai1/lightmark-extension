// 侧边栏交互逻辑
// 数据模型（存在 chrome.storage.local）：
//   folders:   [{ id, name }]                     // 数组顺序 = 分类显示顺序
//   bookmarks: [{ id, title, url, folderId, note, createdAt, sortOrder? }]
//              sortOrder 用于拖动排序后的手动顺序（没有则按 createdAt）

const INBOX_ID = "inbox"; // 「未分类」文件夹固定 id，不能删除
const INBOX = { id: INBOX_ID, name: "未分类" };

// 所有界面状态都集中在这里，改完再调用 render() 重绘
const state = {
  folders: [],
  bookmarks: [],
  activeFolderId: "all", // "all" 或某个文件夹 id
  keyword: "",           // 搜索关键词
  editingId: null,       // 正在编辑的收藏 id（null = 新增）
};

// 拖动排序时记录"正在拖谁"
const dragState = { folderId: null, bookmarkId: null };

// 简写：按 id 取元素
const $ = (id) => document.getElementById(id);

// ===== 初始化 =====
init();

async function init() {
  // —— 绑定事件 ——
  $("btn-add-current").addEventListener("click", startSaveCurrent);
  $("btn-export").addEventListener("click", exportData);
  $("btn-import").addEventListener("click", () => $("import-file").click());
  $("import-file").addEventListener("change", importData);

  $("search").addEventListener("input", (e) => {
    state.keyword = e.target.value.trim();
    render();
  });

  $("f-save").addEventListener("click", submitForm);
  $("f-cancel").addEventListener("click", closeForm);

  // 卡片列表用事件委托：处理编辑/删除按钮
  $("bookmark-list").addEventListener("click", onCardClick);

  // —— 首次加载数据并渲染 ——
  await loadData();
  render();

  // 侧边栏开着时，如果右键菜单在后台加了收藏，实时刷新
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && (changes.folders || changes.bookmarks)) {
      loadData().then(render);
    }
  });
}

// ===== 数据读写 =====
async function loadData() {
  const data = await chrome.storage.local.get(["folders", "bookmarks"]);

  state.folders =
    Array.isArray(data.folders) && data.folders.length
      ? data.folders
      : [INBOX];
  state.bookmarks = Array.isArray(data.bookmarks) ? data.bookmarks : [];

  // 数据仓库还没初始化过（比如刚装上还没触发背景脚本）就补一份
  if (!data.folders) await saveData();
}

function saveData() {
  return chrome.storage.local.set({
    folders: state.folders,
    bookmarks: state.bookmarks,
  });
}

// 生成唯一 id
function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

// ===== 渲染 =====
function render() {
  renderFolders();
  renderBookmarks();
}

// 分类栏：全部 / 各文件夹 / 新建
function renderFolders() {
  const bar = $("folder-bar");
  bar.textContent = "";

  // 「全部」
  const allChip = document.createElement("button");
  allChip.type = "button";
  allChip.className = "chip" + (state.activeFolderId === "all" ? " active" : "");
  allChip.textContent = `全部 ${state.bookmarks.length}`;
  allChip.addEventListener("click", () => {
    state.activeFolderId = "all";
    render();
  });
  bar.appendChild(allChip);

  // 每个文件夹
  for (const folder of state.folders) {
    bar.appendChild(makeFolderChip(folder));
  }

  // 「＋」新建分类
  const addChip = document.createElement("button");
  addChip.type = "button";
  addChip.className = "chip chip-add";
  addChip.textContent = "＋";
  addChip.title = "新建分类";
  addChip.addEventListener("click", addFolder);
  bar.appendChild(addChip);
}

function makeFolderChip(folder) {
  const count = state.bookmarks.filter((b) => b.folderId === folder.id).length;

  const chip = document.createElement("button");
  chip.type = "button";
  chip.className = "chip" + (state.activeFolderId === folder.id ? " active" : "");
  chip.draggable = true; // 分类可拖动排序
  chip.title = "拖动排序，双击重命名";

  const label = document.createElement("span");
  label.textContent = `${folder.name}${count ? " " + count : ""}`;
  chip.appendChild(label);

  chip.addEventListener("click", () => {
    state.activeFolderId = folder.id;
    render();
  });

  // 双击重命名分类
  chip.addEventListener("dblclick", () => renameFolder(folder.id));

  // —— 拖动排序（分类之间）——
  chip.addEventListener("dragstart", (e) => {
    dragState.folderId = folder.id;
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", folder.id);
    chip.classList.add("dragging");
  });
  chip.addEventListener("dragend", () => {
    dragState.folderId = null;
    chip.classList.remove("dragging");
  });
  chip.addEventListener("dragover", (e) => {
    if (!dragState.folderId || dragState.folderId === folder.id) return;
    e.preventDefault();
    const rect = chip.getBoundingClientRect();
    const before = e.clientX < rect.left + rect.width / 2;
    chip.classList.toggle("drop-left", before);
    chip.classList.toggle("drop-right", !before);
  });
  chip.addEventListener("dragleave", () => {
    chip.classList.remove("drop-left", "drop-right");
  });
  chip.addEventListener("drop", async (e) => {
    e.preventDefault();
    chip.classList.remove("drop-left", "drop-right");
    const draggedId = dragState.folderId;
    if (!draggedId || draggedId === folder.id) return;

    const rect = chip.getBoundingClientRect();
    const before = e.clientX < rect.left + rect.width / 2;

    const from = state.folders.findIndex((f) => f.id === draggedId);
    if (from < 0) return;
    const [moved] = state.folders.splice(from, 1);
    const targetIndex = state.folders.findIndex((f) => f.id === folder.id);
    state.folders.splice(before ? targetIndex : targetIndex + 1, 0, moved);

    dragState.folderId = null;
    await saveData();
    render();
  });

  // 「未分类」不允许删除，其它分类带一个 ✕
  if (folder.id !== INBOX_ID) {
    const x = document.createElement("span");
    x.className = "chip-x";
    x.textContent = "✕";
    x.title = "删除分类";
    x.addEventListener("click", (e) => {
      e.stopPropagation(); // 别触发外面 chip 的点击
      deleteFolder(folder.id);
    });
    chip.appendChild(x);
  }

  return chip;
}

// 计算当前要显示的收藏列表（搜索 / 分类过滤 + 排序）
function getVisibleBookmarks() {
  const kw = state.keyword.toLowerCase();
  let list = state.bookmarks;

  if (kw) {
    // 有搜索词：在所有分类里搜
    list = list.filter((b) =>
      ((b.title || "") + " " + b.url + " " + (b.note || ""))
        .toLowerCase()
        .includes(kw)
    );
  } else if (state.activeFolderId !== "all") {
    // 没搜索词：只看当前分类
    list = list.filter((b) => b.folderId === state.activeFolderId);
  }

  // 搜索时按收藏时间；其余视图（含「全部」）支持手动排序
  if (!kw) return [...list].sort(compareByManual);
  return [...list].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

// 手动排序比较器：有 sortOrder 的按它排；没有的（新收藏）排最前、按时间倒序
function compareByManual(a, b) {
  const hasA = typeof a.sortOrder === "number";
  const hasB = typeof b.sortOrder === "number";
  if (hasA && hasB) {
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    return (b.createdAt || 0) - (a.createdAt || 0); // 序号相同按时间兜底
  }
  if (hasA) return 1;
  if (hasB) return -1;
  return (b.createdAt || 0) - (a.createdAt || 0);
}

// 收藏卡片列表
function renderBookmarks() {
  const listEl = $("bookmark-list");
  const emptyEl = $("empty");
  listEl.textContent = "";

  const kw = state.keyword.toLowerCase();
  const list = getVisibleBookmarks();

  if (!list.length) {
    emptyEl.hidden = false;
    emptyEl.textContent = kw
      ? "没有匹配的收藏。"
      : state.activeFolderId === "all"
        ? "还没有任何收藏，点击上方「收藏当前页」开始吧。"
        : "这个分类下还没有收藏。";
    return;
  }

  emptyEl.hidden = true;

  // 只要不是在搜索，都允许拖动排序（含「全部」视图）
  const canReorder = !kw;
  for (const b of list) listEl.appendChild(makeCard(b, canReorder));
}

function makeCard(b, canReorder) {
  const card = document.createElement("div");
  card.className = "bm-card";
  card.dataset.id = b.id;
  card.draggable = canReorder; // 可拖动重新排序

  if (canReorder) {
    // —— 拖动排序（收藏卡片之间）——
    card.addEventListener("dragstart", (e) => {
      dragState.bookmarkId = b.id;
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", b.id);
      card.classList.add("dragging");
    });
    card.addEventListener("dragend", () => {
      dragState.bookmarkId = null;
      card.classList.remove("dragging");
    });
    card.addEventListener("dragover", (e) => {
      if (!dragState.bookmarkId || dragState.bookmarkId === b.id) return;
      e.preventDefault();
      const rect = card.getBoundingClientRect();
      const before = e.clientY < rect.top + rect.height / 2;
      card.classList.toggle("drop-before", before);
      card.classList.toggle("drop-after", !before);
    });
    card.addEventListener("dragleave", () => {
      card.classList.remove("drop-before", "drop-after");
    });
    card.addEventListener("drop", async (e) => {
      e.preventDefault();
      card.classList.remove("drop-before", "drop-after");

      const draggedId = dragState.bookmarkId;
      if (!draggedId || draggedId === b.id) return;

      const rect = card.getBoundingClientRect();
      const before = e.clientY < rect.top + rect.height / 2;

      // 按当前可见顺序重排，再把顺序写入每条收藏的 sortOrder
      const order = getVisibleBookmarks().map((x) => x.id);
      const from = order.indexOf(draggedId);
      if (from < 0) return;
      order.splice(from, 1);
      const targetIndex = order.indexOf(b.id);
      order.splice(before ? targetIndex : targetIndex + 1, 0, draggedId);

      order.forEach((bookmarkId, index) => {
        const bookmark = state.bookmarks.find((x) => x.id === bookmarkId);
        if (bookmark) bookmark.sortOrder = index;
      });

      dragState.bookmarkId = null;
      await saveData();
      render();
    });
  }

  // 网站图标（拿不到就退化成首字母色块）
  card.appendChild(makeFavicon(b));

  const info = document.createElement("div");
  info.className = "bm-info";

  const title = document.createElement("a");
  title.className = "bm-title";
  title.href = b.url;
  title.target = "_blank";
  title.rel = "noopener";
  title.draggable = false; // 让整张卡片可以拖动，而不是只拖链接
  title.textContent = b.title || b.url;
  info.appendChild(title);

  if (b.note) {
    const note = document.createElement("div");
    note.className = "bm-note";
    note.textContent = b.note;
    info.appendChild(note);
  }

  const urlLine = document.createElement("div");
  urlLine.className = "bm-url";
  urlLine.textContent = prettyUrl(b.url);
  info.appendChild(urlLine);

  // 「全部」视图或搜索时，显示所属分类，方便定位
  if (state.activeFolderId === "all" || state.keyword) {
    const folder = state.folders.find((f) => f.id === b.folderId);
    if (folder) {
      const tag = document.createElement("span");
      tag.className = "bm-folder";
      tag.textContent = folder.name;
      info.appendChild(tag);
    }
  }

  card.appendChild(info);

  // 操作按钮：编辑 / 删除
  const actions = document.createElement("div");
  actions.className = "bm-actions";

  const editBtn = document.createElement("button");
  editBtn.type = "button";
  editBtn.className = "icon-btn";
  editBtn.dataset.action = "edit";
  editBtn.title = "编辑";
  editBtn.textContent = "✎";

  const delBtn = document.createElement("button");
  delBtn.type = "button";
  delBtn.className = "icon-btn";
  delBtn.dataset.action = "delete";
  delBtn.title = "删除";
  delBtn.textContent = "✕";

  actions.append(editBtn, delBtn);
  card.appendChild(actions);

  return card;
}

// 网站图标：用浏览器内置的 favicon 服务
function makeFavicon(b) {
  const img = document.createElement("img");
  img.className = "bm-favicon";
  img.alt = "";
  img.src = chrome.runtime.getURL(
    `_favicon/?pageUrl=${encodeURIComponent(b.url)}&size=32`
  );
  // 加载失败就换成首字母色块
  img.addEventListener("error", () => img.replaceWith(makeAvatar(b.title)), {
    once: true,
  });
  return img;
}

function makeAvatar(text) {
  const span = document.createElement("span");
  span.className = "bm-favicon bm-avatar";
  span.textContent = (text || "?").trim().charAt(0).toUpperCase();
  // 根据标题算一个稳定的颜色
  const hue = [...(text || "")].reduce((sum, c) => sum + c.charCodeAt(0), 0) % 360;
  span.style.background = `hsl(${hue} 70% 88%)`;
  span.style.color = `hsl(${hue} 55% 35%)`;
  return span;
}

// 只显示域名和路径，去掉协议头等
function prettyUrl(url) {
  return url.replace(/^https?:\/\//, "").replace(/\/$/, "");
}

// ===== 收藏当前页 =====
async function startSaveCurrent() {
  const [tab] = await chrome.tabs.query({
    active: true,
    lastFocusedWindow: true,
  });
  if (!tab) return;

  const url = tab.url || "";
  const title = tab.title || "";

  // 正在某个具体分类下浏览时，尊重用户的选择；
  // 在「全部」视图下则根据历史收藏自动推荐分类
  const usingActiveFolder = state.activeFolderId !== "all";
  const suggested = usingActiveFolder ? null : suggestFolderId(url, title);

  openForm({
    title,
    url,
    folderId: usingActiveFolder ? state.activeFolderId : suggested || INBOX_ID,
    note: "",
    hintedFolderId: suggested || null, // 用于在下拉框里标注「（推荐）」
  });
}

// 根据已有收藏自动推荐分类（纯本地规则，不联网）
// 1) 同一网站的历史归类  2) 分类名出现在标题/网址中  3) 最近使用的分类
function suggestFolderId(url, title) {
  let targetHost = "";
  try {
    targetHost = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch (e) {
    targetHost = "";
  }

  // 给每个分类累计得分
  const scores = new Map();
  const bump = (folderId, weight) => {
    if (!state.folders.some((f) => f.id === folderId)) return;
    scores.set(folderId, (scores.get(folderId) || 0) + weight);
  };

  // 1) 同一网站的旧收藏：完全同域名加 3 分，主/子域名弱相关加 1 分
  for (const b of state.bookmarks) {
    if (!b.url) continue;
    let host = "";
    try {
      host = new URL(b.url).hostname.toLowerCase().replace(/^www\./, "");
    } catch (e) {
      continue;
    }
    if (!targetHost || !host) continue;
    if (host === targetHost) bump(b.folderId, 3);
    else if (host.endsWith("." + targetHost) || targetHost.endsWith("." + host))
      bump(b.folderId, 1);
  }

  // 2) 分类名本身出现在网页标题或网址里（如分类叫「GitHub」「文档」）
  const haystack = (title + " " + url).toLowerCase();
  for (const f of state.folders) {
    if (f.id === INBOX_ID || f.name.length < 2) continue;
    if (haystack.includes(f.name.toLowerCase())) bump(f.id, 2);
  }

  // 取最高分的分类
  let bestId = null;
  let bestScore = 0;
  for (const [folderId, score] of scores) {
    if (score > bestScore) {
      bestScore = score;
      bestId = folderId;
    }
  }
  if (bestId) return bestId;

  // 3) 都没有匹配：沿用最近一次收藏所用的分类
  const latest = [...state.bookmarks].sort(
    (a, b) => (b.createdAt || 0) - (a.createdAt || 0)
  )[0];
  return latest ? latest.folderId : null;
}

// 打开表单（新增或编辑共用）
function openForm(values) {
  $("f-title").value = values.title || "";
  $("f-url").value = values.url || "";
  $("f-note").value = values.note || "";

  fillFolderSelect(values.folderId, values.hintedFolderId);

  $("f-save").textContent = state.editingId ? "保存修改" : "保存";
  $("save-form").hidden = false;
  $("f-title").focus();
}

// 填充分类下拉框；选中 selectedId 的分类
// （新建/删除分类时也会调用它，让已经打开的表单同步更新）
// hintedId：自动推荐的分类，对应选项会标注「（推荐）」
function fillFolderSelect(selectedId, hintedId) {
  const select = $("f-folder");
  select.textContent = "";
  for (const folder of state.folders) {
    const option = document.createElement("option");
    option.value = folder.id;
    option.textContent =
      folder.name + (folder.id === hintedId ? "（推荐）" : "");
    if (folder.id === selectedId) option.selected = true;
    select.appendChild(option);
  }
  // 目标分类不存在（比如文件夹被删了），兜底选「未分类」
  if (![...select.options].some((o) => o.selected)) {
    select.value = INBOX_ID;
  }
}

function closeForm() {
  $("save-form").hidden = true;
  state.editingId = null;
}

async function submitForm() {
  let title = $("f-title").value.trim();
  let url = $("f-url").value.trim();
  const folderId = $("f-folder").value;
  const note = $("f-note").value.trim();

  if (!url) {
    alert("网址不能为空。");
    return;
  }
  // 用户只输入了 example.com 这种，自动补上 https://
  if (!/^[a-zA-Z][\w+.-]*:/.test(url)) url = "https://" + url;
  if (!title) title = url;

  if (state.editingId) {
    // —— 编辑已有收藏 ——
    const bm = state.bookmarks.find((b) => b.id === state.editingId);
    if (bm) {
      bm.title = title;
      bm.url = url;
      bm.folderId = folderId;
      bm.note = note;
    }
  } else {
    // —— 新增 ——
    if (state.bookmarks.some((b) => b.url === url)) {
      alert("这个网址已经收藏过了。");
      return;
    }
    state.bookmarks.push({
      id: uid(),
      title,
      url,
      folderId,
      note,
      createdAt: Date.now(),
    });
  }

  await saveData();
  closeForm();
  render();
}

// ===== 卡片操作（事件委托）=====
function onCardClick(e) {
  const btn = e.target.closest("button[data-action]");
  if (!btn) return;

  const card = btn.closest(".bm-card");
  if (!card) return;
  const id = card.dataset.id;

  if (btn.dataset.action === "delete") {
    deleteBookmark(id);
  } else if (btn.dataset.action === "edit") {
    editBookmark(id);
  }
}

function editBookmark(id) {
  const bm = state.bookmarks.find((b) => b.id === id);
  if (!bm) return;

  state.editingId = id;
  openForm({
    title: bm.title,
    url: bm.url,
    folderId: bm.folderId,
    note: bm.note,
  });
  $("save-form").scrollIntoView({ behavior: "smooth", block: "nearest" });
}

async function deleteBookmark(id) {
  const bm = state.bookmarks.find((b) => b.id === id);
  if (!bm) return;
  if (!confirm(`删除收藏「${bm.title || bm.url}」？`)) return;

  state.bookmarks = state.bookmarks.filter((b) => b.id !== id);
  await saveData();
  render();
}

// ===== 分类管理 =====
function addFolder() {
  const name = prompt("新分类名称：");
  if (!name || !name.trim()) return;

  const trimmed = name.trim();
  if (state.folders.some((f) => f.name === trimmed)) {
    alert("这个分类已存在。");
    return;
  }

  const folder = { id: uid(), name: trimmed };
  state.folders.push(folder);
  saveData().then(() => {
    // 如果保存表单正开着，刷新下拉框并直接选中刚建好的分类
    if (!$("save-form").hidden) fillFolderSelect(folder.id);
    render();
  });
}

// 重命名分类（双击分类标签触发）
function renameFolder(id) {
  const folder = state.folders.find((f) => f.id === id);
  if (!folder) return;

  const name = prompt("重命名分类：", folder.name);
  if (name === null) return; // 点了取消

  const trimmed = name.trim();
  if (!trimmed) return; // 空名字不处理
  if (trimmed === folder.name) return; // 没变化

  // 不允许和别的分类重名
  if (state.folders.some((f) => f.id !== id && f.name === trimmed)) {
    alert("这个分类名已存在。");
    return;
  }

  folder.name = trimmed;
  saveData().then(() => {
    // 保存表单开着时同步下拉框里的分类名
    if (!$("save-form").hidden) fillFolderSelect($("f-folder").value);
    render();
  });
}

async function deleteFolder(id) {
  if (id === INBOX_ID) {
    alert("「未分类」不能删除。");
    return;
  }
  const folder = state.folders.find((f) => f.id === id);
  if (!folder) return;

  if (!confirm(`删除分类「${folder.name}」？其中的收藏会移动到「未分类」。`)) {
    return;
  }

  // 该分类下的收藏统一挪到「未分类」
  for (const b of state.bookmarks) {
    if (b.folderId === id) b.folderId = INBOX_ID;
  }
  state.folders = state.folders.filter((f) => f.id !== id);
  if (state.activeFolderId === id) state.activeFolderId = "all";

  await saveData();
  // 表单开着时同步下拉框：原选中项还在就保留，被删了就回到「未分类」
  if (!$("save-form").hidden) {
    const selected = $("f-folder").value;
    fillFolderSelect(
      state.folders.some((f) => f.id === selected) ? selected : INBOX_ID
    );
  }
  render();
}

// ===== 导出 / 导入 =====
function exportData() {
  const payload = {
    app: "轻盈收藏",
    version: 1,
    exportedAt: new Date().toISOString(),
    folders: state.folders,
    bookmarks: state.bookmarks,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: "application/json",
  });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `轻盈收藏-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
}

async function importData(e) {
  const file = e.target.files[0];
  e.target.value = ""; // 允许重复选同一个文件
  if (!file) return;

  try {
    const data = JSON.parse(await file.text());
    const folders = Array.isArray(data.folders) ? data.folders : [];
    const bookmarks = Array.isArray(data.bookmarks) ? data.bookmarks : [];

    // 合并文件夹（按 id 或名称去重）
    for (const f of folders) {
      if (!f || !f.name) continue;
      const exists = state.folders.some(
        (x) => x.id === f.id || x.name === f.name
      );
      if (!exists) {
        state.folders.push({ id: f.id || uid(), name: f.name });
      }
    }

    // 合并收藏（按网址去重）
    let added = 0;
    for (const b of bookmarks) {
      if (!b || !b.url) continue;
      if (state.bookmarks.some((x) => x.url === b.url)) continue;

      // 收藏指向的分类不存在就放进「未分类」
      const folderId = state.folders.some((f) => f.id === b.folderId)
        ? b.folderId
        : INBOX_ID;

      state.bookmarks.push({
        id: uid(),
        title: b.title || b.url,
        url: b.url,
        folderId,
        note: b.note || "",
        createdAt: b.createdAt || Date.now(),
      });
      added++;
    }

    // 保证「未分类」一定在
    if (!state.folders.some((f) => f.id === INBOX_ID)) {
      state.folders.unshift(INBOX);
    }

    await saveData();
    // 表单开着时同步下拉框（导入可能带来新分类）
    if (!$("save-form").hidden) {
      fillFolderSelect($("f-folder").value);
    }
    render();
    alert(`导入完成，新增 ${added} 条收藏。`);
  } catch (err) {
    alert("导入失败：文件不是有效的备份 JSON。");
  }
}
