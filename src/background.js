// Service worker. Receives lookup and batch requests from content scripts,
// runs the bidirectional lookup chain, caches results, sets the action badge,
// and stores per-tab state (including in-flight loading status) for the popup.

import { cacheGet, cacheSet, cacheClear } from "./lib/cache.js";
import { runLookupChain, runBatchLookup } from "./lib/lookup_chain.js";

const DEFAULT_EMAIL = "find.the.preprint@gmail.com";

async function getOptions() {
  const o = await chrome.storage.sync.get({
    email: DEFAULT_EMAIL,
    openAlexApiKey: "",
    proxyPrefix: "",
    bannerEnabled: true,
    retractionBannerEnabled: true,
    listBadgesEnabled: true,
  });
  return {
    email: (o.email && o.email.trim()) || DEFAULT_EMAIL,
    openAlexApiKey: (o.openAlexApiKey && o.openAlexApiKey.trim()) || "",
    proxyPrefix: (o.proxyPrefix && o.proxyPrefix.trim()) || "",
    bannerEnabled: !!o.bannerEnabled,
    retractionBannerEnabled: o.retractionBannerEnabled !== false,
    listBadgesEnabled: o.listBadgesEnabled !== false,
  };
}

// Per-tab cache of latest lookup state. Stored in chrome.storage.session so
// it survives service worker eviction and lets the popup react live via
// chrome.storage.onChanged when a lookup finishes.
const TAB_RESULT_PREFIX = "tab:";

async function setTabResult(tabId, value) {
  if (tabId == null) return;
  await chrome.storage.session.set({ [TAB_RESULT_PREFIX + tabId]: value });
}
async function getTabResult(tabId) {
  if (tabId == null) return null;
  const key = TAB_RESULT_PREFIX + tabId;
  const obj = await chrome.storage.session.get(key);
  return obj[key] || null;
}
async function clearTabResult(tabId) {
  if (tabId == null) return;
  await chrome.storage.session.remove(TAB_RESULT_PREFIX + tabId);
}

function setBadge(tabId, result, loading = false) {
  if (!tabId) return;
  let text = "";
  let color = "#888888";
  if (loading) {
    text = "…";
    color = "#78909c";
  } else if (!result) {
    text = "";
  } else if (result.integrity?.retracted) {
    // Retraction warning takes top priority on both articles and preprints.
    text = "RET";
    color = "#b71c1c";
  } else if (result.pageType === "preprint") {
    if (result.published) {
      text = "PUB";
      color = "#00796b";
    } else {
      text = "PRE";
      color = "#607d8b";
    }
  } else if (result.oa) {
    text = "OA";
    color = "#2e7d32";
  } else if (result.preprint) {
    text = "PP";
    color = "#1565c0";
  } else if (result.freeAccess) {
    text = "PDF";
    color = "#2e7d32";
  } else if (result.doi || result.pmid) {
    // Paywalled, no preprint or free copy found.
    text = "🔒";
    color = "#c62828";
  }
  chrome.action.setBadgeBackgroundColor({ color, tabId });
  chrome.action.setBadgeText({ text, tabId });
}

async function performLookup(tabId, article, pageUrl, forceRefresh = false) {
  const opts = await getOptions();
  if (tabId != null) {
    await setTabResult(tabId, {
      status: "loading",
      article,
      url: pageUrl,
      result: null,
    });
    setBadge(tabId, null, true);
  }

  const result = await runLookupChain(
    article,
    { ...opts, forceRefresh },
    {
      pageUrl,
      cache: { get: cacheGet, set: cacheSet },
    }
  );

  if (tabId != null) {
    await setTabResult(tabId, {
      status: "done",
      article,
      url: pageUrl,
      result,
    });
    setBadge(tabId, result);
  }
  return result;
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === "lookup") {
    const tabId = sender.tab?.id;
    const pageUrl = sender.tab?.url || msg.article?.pageUrl || null;
    performLookup(tabId, msg.article, pageUrl, Boolean(msg.forceRefresh))
      .then((result) => sendResponse({ ok: true, result }))
      .catch((err) => {
        if (tabId != null) setBadge(tabId, null);
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }

  if (msg?.type === "refresh-lookup") {
    const tabId = msg.tabId;
    getTabResult(tabId)
      .then(async (existing) => {
        if (!existing?.article) {
          sendResponse({ ok: false, error: "No article metadata cached for this tab." });
          return;
        }
        const result = await performLookup(tabId, existing.article, existing.url, true);
        sendResponse({ ok: true, result });
      })
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (msg?.type === "batch-lookup") {
    getOptions()
      .then((opts) =>
        runBatchLookup(msg.items || [], opts, {
          cache: { get: cacheGet, set: cacheSet },
        })
      )
      .then((results) => sendResponse({ ok: true, results }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (msg?.type === "popup-get-result") {
    getTabResult(msg.tabId).then((v) => sendResponse(v));
    return true;
  }

  if (msg?.type === "clear-cache") {
    cacheClear().then(() => sendResponse({ ok: true }));
    return true;
  }

  return false;
});

chrome.tabs.onRemoved.addListener((tabId) => clearTabResult(tabId));
chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (info.status === "loading") {
    clearTabResult(tabId);
    setBadge(tabId, null);
  }
});
