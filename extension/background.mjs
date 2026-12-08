import { encodings, siteFor, rulesFor, selectedEncoding } from './encoding.mjs';

const rootMenu = 'charset';
const dnr = chrome.declarativeNetRequest;

chrome.action.onClicked.addListener(() => {
  void chrome.tabs.create({url:chrome.runtime.getURL('viewer.html')});
});
const check = '\u2714 ';
const choices = { default:'\u9084\u539f\u7db2\u7ad9\u9810\u8a2d', ...encodings };
const menuOptions = {contexts:['page','selection'], documentUrlPatterns:['http://*/*','https://*/*']};

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({id:rootMenu,title:'3wa 網頁編碼', ...menuOptions});
    chrome.contextMenus.create({id:'default', parentId:rootMenu,title:check + choices.default, ...menuOptions});
    for (const [id,title] of Object.entries(encodings)) {
      chrome.contextMenus.create({id, parentId:rootMenu, title, ...menuOptions});
    }
  });
});

async function refreshMenu() {
  const [tab] = await chrome.tabs.query({active:true,lastFocusedWindow:true});
  const code = selectedEncoding(await dnr.getSessionRules(),tab?.id,tab?.url);
  await Promise.all(Object.entries(choices).map(([id,title]) =>
    chrome.contextMenus.update(id,{title:(id === code ? check : '') + title})));
  return code;
}

function scheduleMenuRefresh() {
  void serialize(refreshMenu).catch(() => {});
}
chrome.tabs.onActivated.addListener(scheduleMenuRefresh);
chrome.tabs.onUpdated.addListener((_,change,tab) => {
  if (tab.active && (change.url || change.status === 'complete')) scheduleMenuRefresh();
});
chrome.windows.onFocusChanged.addListener(id => {
  if (id !== chrome.windows.WINDOW_ID_NONE) scheduleMenuRefresh();
});
chrome.permissions.onRemoved.addListener(scheduleMenuRefresh);

async function badge(tabId, value, title, color='#315A6C') {
  await Promise.allSettled([
    chrome.action.setTitle({tabId,title}),
    chrome.action.setBadgeBackgroundColor({tabId,color}),
    chrome.action.setBadgeText({tabId,text:value})
  ]);
}

let pending = Promise.resolve();
function serialize(task) {
  const result = pending.then(task);
  pending = result.catch(() => {});
  return result;
}

function tabRules(rules, tabId) {
  return rules.filter(r => r.condition.tabIds?.includes(tabId));
}

async function clearTab(tabId) {
  const rules = tabRules(await dnr.getSessionRules(), tabId);
  if (rules.length) await dnr.updateSessionRules({removeRuleIds:rules.map(r => r.id)});
}

function freeIds(rules, count) {
  const used = new Set(rules.map(r => r.id));
  const ids = [];
  for (let n = 1; ids.length < count; n++) if (!used.has(n)) ids.push(n);
  return ids;
}

export async function changeEncoding(info, tab) {
  const { menuItemId: encoding, pageUrl } = info;
  const tabId = tab?.id;
  if (!Number.isInteger(tabId) || encoding === rootMenu) return;
  const site = siteFor(pageUrl);
  if (!site || (encoding !== 'default' && !Object.hasOwn(encodings, encoding))) return;

  if (encoding !== 'default') {
    // Request during the context-menu gesture, before queuing browser operations.
    const granted = await chrome.permissions.request({origins:[site.permission]});
    if (!granted) {
      await badge(tabId,'!','未授權此網站，編碼未更動。','#9B3025');
      return;
    }
  }
  await serialize(async () => {
    const current = await chrome.tabs.get(tabId);
    if (current.url !== pageUrl || (current.pendingUrl && current.pendingUrl !== pageUrl)) {
      await badge(tabId,'!','頁面已切換，請在新頁面重新選擇。','#9B3025');
      return;
    }
    if (encoding === 'default') {
      await clearTab(tabId);
      await badge(tabId,'','3wa Character Encoding');
    } else {
      const all = await dnr.getSessionRules();
      const previous = tabRules(all, tabId);
      const addRules = rulesFor(tabId, encoding, site, freeIds(all, site.documentUrl ? 3 : 2));
      await dnr.updateSessionRules({removeRuleIds:previous.map(r => r.id),addRules});
      await badge(tabId,{'utf-8':'UTF8','shift_jis':'SJIS','gb18030':'GB','windows-1252':'1252'}[encoding] ?? encoding.toUpperCase(), '已選擇 ' + encodings[encoding] + '（此分頁、此來源）');
    }
    await refreshMenu().catch(() => {});
    await chrome.tabs.reload(tabId,{bypassCache:true});
  });
}

chrome.contextMenus.onClicked.addListener((info,tab) => {
  changeEncoding(info,tab).catch(() => {
    if (Number.isInteger(tab?.id)) void badge(tab.id,'!','無法切換或重載此頁，請再試一次。','#9B3025');
  });
});

chrome.tabs.onRemoved.addListener(tabId => {
  serialize(() => clearTab(tabId)).catch(() => {});
});

chrome.tabs.onReplaced.addListener((_,removedTabId) => {
  serialize(() => clearTab(removedTabId)).catch(() => {});
});
