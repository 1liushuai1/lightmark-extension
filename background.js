// 后台脚本（service worker）：没有界面，负责常驻监听浏览器事件
// 这里只做两件事：1) 点工具栏图标直接打开侧边栏  2) 右键菜单「收藏此页」

const INBOX_ID = "inbox"; // 「未分类」文件夹的固定 id
const INBOX = { id: INBOX_ID, name: "未分类" };

// 让点击工具栏图标时直接打开侧边栏（而不是弹小窗）
chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: true })
  .catch(() => {}); // 老版本浏览器不支持时静默忽略

// 生成一个足够唯一的 id（时间戳 + 随机串）
function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

// 首次安装 / 更新扩展时执行
chrome.runtime.onInstalled.addListener(async () => {
  // 如果还没有数据，初始化一个空的收藏库
  const data = await chrome.storage.local.get(["folders", "bookmarks"]);
  if (!data.folders) {
    await chrome.storage.local.set({ folders: [INBOX], bookmarks: [] });
  }

  // 创建右键菜单项（先 removeAll 避免重复创建报错）
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: "save-page",
      title: "收藏此页到「轻盈收藏」",
      contexts: ["page"],
    });
  });
});

// 右键菜单被点击
chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== "save-page" || !tab || !tab.url) return;
  await quickSave({ url: tab.url, title: tab.title || tab.url });
});

// 静默收藏：直接放进「未分类」，不打扰用户
async function quickSave({ url, title }) {
  const data = await chrome.storage.local.get(["folders", "bookmarks"]);
  const folders = data.folders && data.folders.length ? data.folders : [INBOX];
  const bookmarks = data.bookmarks || [];

  // 同一个网址已经收藏过就跳过
  if (bookmarks.some((b) => b.url === url)) return;

  bookmarks.push({
    id: uid(),
    title,
    url,
    folderId: INBOX_ID,
    note: "",
    createdAt: Date.now(),
  });

  await chrome.storage.local.set({ folders, bookmarks });
}
