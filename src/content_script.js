// Content script. Runs on every page; bails fast if the page isn't a
// scholarly article, preprint, or scholarly search/list page. Supports SPA
// navigation and delayed metadata hydration (e.g. ScienceDirect, PubMed).

(() => {
  let lastUrl = null;
  let lastLookupKey = null;
  let cssInjected = { banner: false, list: false };

  function ensureStylesheet(kind, path) {
    if (cssInjected[kind]) return;
    cssInjected[kind] = true;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = chrome.runtime.getURL(path);
    (document.head || document.documentElement).appendChild(link);
  }

  function removeBanner() {
    document.getElementById("find-preprint-banner")?.remove();
  }

  function looksLikeScholarlyPage(href) {
    return Boolean(
      document.querySelector('meta[name="citation_doi" i]') ||
        document.querySelector('meta[name="citation_arxiv_id" i]') ||
        document.querySelector('meta[name="citation_pmid" i]') ||
        document.querySelector('meta[name="DC.Identifier" i]') ||
        document.querySelector('meta[name="prism.doi" i]') ||
        /\/doi\/|doi\.org\/|\/articles\/|pubmed\.ncbi\.nlm\.nih\.gov\/\d+|arxiv\.org\/(?:abs|html|pdf)\/|(?:bio|med)rxiv\.org\/content\/|researchsquare\.com\/article\/|europepmc\.org\/article\/ppr\/|sciencedirect\.com\/science\/article/i.test(
          href
        ) ||
        document.querySelector('script[type="application/ld+json"]')
    );
  }

  function looksLikeListPage(href) {
    return Boolean(
      /(?:pubmed\.ncbi\.nlm\.nih\.gov\/(?:\?|$)|scholar\.google\.[^/]+\/scholar|(?:bio|med)rxiv\.org\/(?:search|collection|content\/(?:early|current)))/i.test(
        href
      ) ||
        document.querySelector(
          '#references a[href*="doi.org/10."], .references a[href*="doi.org/10."], ol.c-article-references a[href*="doi.org/10."], [data-test="references"] a[href*="doi.org/10."]'
        )
    );
  }

  async function maybeEnhanceList(href) {
    if (!looksLikeListPage(href)) return;
    const opts = await chrome.storage.sync.get({ listBadgesEnabled: true });
    if (opts.listBadgesEnabled === false) return;
    try {
      const mod = await import(chrome.runtime.getURL("src/lib/list_enhancer.js"));
      ensureStylesheet("list", "src/list_badges.css");
      await mod.enhanceListPage((msg) => chrome.runtime.sendMessage(msg));
    } catch {
      // ignore list enhancement errors
    }
  }

  async function runDetection(isRetry = false) {
    const href = location.href;
    if (href !== lastUrl) {
      removeBanner();
      lastUrl = href;
      lastLookupKey = null;
    }

    if (!looksLikeScholarlyPage(href)) {
      await maybeEnhanceList(href);
      return;
    }

    let extractor;
    try {
      extractor = await import(chrome.runtime.getURL("src/lib/doi_extractor.js"));
    } catch {
      return;
    }

    const article = extractor.extractArticle();
    if (!article || (!article.doi && !article.arxivId && !article.pmid && !article.title)) {
      // Retry once shortly after load for React/SPA publisher pages whose
      // metadata tags hydrate asynchronously.
      if (!isRetry) {
        setTimeout(() => runDetection(true), 1500);
      }
      await maybeEnhanceList(href);
      return;
    }

    const lookupKey = `${href}|${article.doi || ""}|${article.arxivId || ""}|${article.pmid || ""}`;
    if (lookupKey === lastLookupKey) return;
    lastLookupKey = lookupKey;

    let response;
    try {
      response = await chrome.runtime.sendMessage({ type: "lookup", article });
    } catch {
      return;
    }
    if (!response?.ok || !response.result) return;
    const result = response.result;

    await maybeInjectBanner(result);
    await maybeEnhanceList(href);
  }

  async function maybeInjectBanner(result) {
    const opts = await chrome.storage.sync.get({
      bannerEnabled: true,
      retractionBannerEnabled: true,
      dismissed: {},
    });

    const dismissedAt = opts.dismissed?.[location.hostname];
    const isDismissed = Boolean(
      dismissedAt && Date.now() - dismissedAt < 30 * 24 * 60 * 60 * 1000
    );

    // 1. Retraction warning banner (shown even on OA or preprint pages unless
    // disabled in Settings).
    if (result.integrity?.retracted && opts.retractionBannerEnabled !== false) {
      const notice = (result.integrity.notices || []).find((n) => n.kind === "retraction");
      injectBanner({
        variant: "fpb-retracted",
        label: "Retraction notice recorded for this paper",
        linkHref: notice?.url || null,
        linkText: notice?.url ? "View retraction notice" : null,
      });
      return;
    }

    // Never inject free-copy banners on preprint pages or open-access pages.
    if (result.pageType === "preprint" || result.oa) return;
    if (!opts.bannerEnabled || isDismissed) return;

    // 2. Paywalled + preprint found.
    if (result.preprint) {
      injectBanner({
        variant: "",
        label: "Preprint available",
        linkHref: result.preprint.url,
        linkText: `Open on ${result.preprint.server}`,
        tag: result.preprint.confidence === "likely" ? "likely match" : null,
      });
      return;
    }

    // 3. Paywalled + no preprint + green OA PDF / PMC full text found.
    if (result.freeAccess) {
      const targetUrl = result.freeAccess.pdfUrl || result.freeAccess.url;
      injectBanner({
        variant: "fpb-oa",
        label: "Free full text available",
        linkHref: targetUrl,
        linkText: result.freeAccess.pdfUrl
          ? `Open PDF (${result.freeAccess.source})`
          : `Open on ${result.freeAccess.source}`,
      });
    }
  }

  function injectBanner({ variant = "", label: labelText, linkHref, linkText, tag = null }) {
    if (document.getElementById("find-preprint-banner")) return;
    ensureStylesheet("banner", "src/banner.css");

    const bar = document.createElement("div");
    bar.id = "find-preprint-banner";
    if (variant) bar.className = variant;

    const label = document.createElement("span");
    label.className = "fpb-label";
    label.textContent = labelText;
    bar.appendChild(label);

    if (linkHref && linkText && /^https?:\/\//i.test(String(linkHref))) {
      const link2 = document.createElement("a");
      link2.href = linkHref;
      link2.target = "_blank";
      link2.rel = "noopener noreferrer";
      link2.className = "fpb-link";
      link2.textContent = linkText;
      bar.appendChild(link2);
    }

    if (tag) {
      const tagEl = document.createElement("span");
      tagEl.className = "fpb-tag";
      tagEl.textContent = tag;
      bar.appendChild(tagEl);
    }

    const close = document.createElement("button");
    close.className = "fpb-close";
    close.textContent = "×";
    close.title =
      variant === "fpb-retracted"
        ? "Dismiss warning for this page"
        : "Hide for this site for 30 days";
    close.addEventListener("click", async () => {
      bar.remove();
      if (variant !== "fpb-retracted") {
        const { dismissed = {} } = await chrome.storage.sync.get({ dismissed: {} });
        dismissed[location.hostname] = Date.now();
        await chrome.storage.sync.set({ dismissed });
      }
    });
    bar.appendChild(close);
    document.documentElement.appendChild(bar);
  }

  // Watch for SPA URL transitions (pushState/replaceState/popstate).
  let watchedHref = location.href;
  const checkUrlChange = () => {
    if (location.href !== watchedHref) {
      watchedHref = location.href;
      setTimeout(() => runDetection(false), 350);
    }
  };
  window.addEventListener("popstate", checkUrlChange);
  setInterval(checkUrlChange, 1200);

  runDetection(false);
})();
