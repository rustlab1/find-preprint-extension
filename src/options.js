const DEFAULTS = {
  email: "find.the.preprint@gmail.com",
  openAlexApiKey: "",
  proxyPrefix: "",
  bannerEnabled: true,
  retractionBannerEnabled: true,
  listBadgesEnabled: true,
};

let statusTimer = null;

function setStatus(msg, isError = false) {
  const s = document.getElementById("status");
  s.textContent = msg;
  s.className = isError ? "error" : "";
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => {
    s.textContent = "";
    s.className = "";
  }, 2200);
}

async function load() {
  const o = await chrome.storage.sync.get(DEFAULTS);
  document.getElementById("email").value = o.email || "";
  document.getElementById("openalex-key").value = o.openAlexApiKey || "";
  document.getElementById("proxy-prefix").value = o.proxyPrefix || "";
  document.getElementById("banner").checked = Boolean(o.bannerEnabled);
  document.getElementById("retraction-banner").checked = o.retractionBannerEnabled !== false;
  document.getElementById("list-badges").checked = o.listBadgesEnabled !== false;
}

async function save() {
  const email = document.getElementById("email").value.trim();
  const openAlexApiKey = document.getElementById("openalex-key").value.trim();
  const proxyPrefix = document.getElementById("proxy-prefix").value.trim();
  const bannerEnabled = document.getElementById("banner").checked;
  const retractionBannerEnabled = document.getElementById("retraction-banner").checked;
  const listBadgesEnabled = document.getElementById("list-badges").checked;

  if (proxyPrefix && !/^https?:\/\//i.test(proxyPrefix)) {
    setStatus("Library proxy URL must start with http:// or https://", true);
    return;
  }

  await chrome.storage.sync.set({
    email,
    openAlexApiKey,
    proxyPrefix,
    bannerEnabled,
    retractionBannerEnabled,
    listBadgesEnabled,
  });
  setStatus("Saved");
}

async function clearCache() {
  await new Promise((resolve) => {
    chrome.runtime.sendMessage({ type: "clear-cache" }, () => resolve());
  });
  setStatus("Cache cleared");
}

async function resetDismissed() {
  await chrome.storage.sync.set({ dismissed: {} });
  setStatus("Dismissed sites reset");
}

document.getElementById("save").addEventListener("click", save);
document.getElementById("clear-cache").addEventListener("click", clearCache);
document.getElementById("reset-dismissed").addEventListener("click", resetDismissed);
load();
