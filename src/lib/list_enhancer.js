// Lightweight inline badges for scholarly list pages:
//   - PubMed search results (pubmed.ncbi.nlm.nih.gov/?term=...)
//   - Google Scholar results (scholar.google.com/scholar...)
//   - bioRxiv / medRxiv listings & search
//   - Article reference lists containing doi.org links
//
// Sends a single batched OpenAlex lookup per page (capped at 30 items) and
// appends unobtrusive inline pills next to each item.

import { isPreprintDoi } from "./preprint_hosts.js";
import { formatCompactNumber } from "./metrics.js";

const DOI_IN_HREF = /\b(10\.\d{4,9}\/[-._;()/:A-Z0-9]+)/i;
const MAX_BATCH = 30;

export function extractDoiFromHref(href) {
  if (!href) return null;
  let decoded = String(href);
  try {
    decoded = decodeURIComponent(decoded);
  } catch {
    // keep raw
  }
  const bx = decoded.match(/(?:bio|med)rxiv\.org\/content\/(?:early\/\d{4}\/\d{2}\/\d{2}\/)?(10\.\d{4,9}\/[^\s?#]+)/i);
  if (bx) {
    return bx[1]
      .replace(/v\d+(?:\.[a-z0-9-]+)*$/i, "")
      .replace(/[.,;)\]]+$/, "")
      .toLowerCase();
  }
  if (/doi\.org\/|\/doi\/|\/content\/10\./i.test(decoded)) {
    const m = decoded.match(DOI_IN_HREF);
    if (m) return m[1].replace(/[.,;)\]]+$/, "").toLowerCase();
  }
  return null;
}

function collectListItems(doc, loc) {
  const host = loc?.hostname || "";
  const pathname = loc?.pathname || "";
  const items = [];
  const seenKeys = new Set();

  const pushItem = (key, payload, anchorEl, context) => {
    if (!key || seenKeys.has(key) || !anchorEl) return;
    if (anchorEl.dataset?.fpEnhanced === "1") return;
    if (items.length >= MAX_BATCH) return;
    seenKeys.add(key);
    items.push({ key, payload, anchorEl, context });
  };

  // 1. PubMed search results.
  if (/(^|\.)pubmed\.ncbi\.nlm\.nih\.gov$/i.test(host)) {
    const cards = doc.querySelectorAll("article.full-docsum, .docsum-content");
    for (const card of cards) {
      const link = card.querySelector("a.docsum-title");
      const href = link?.getAttribute("href") || "";
      const m = href.match(/^\/(\d{5,10})\/?/);
      if (m) {
        pushItem(`pmid:${m[1]}`, { pmid: m[1] }, link, "pubmed");
      }
    }
    if (items.length) return items;
  }

  // 2. Google Scholar search results.
  if (/(^|\.)scholar\.google\./i.test(host)) {
    const results = doc.querySelectorAll(".gs_r.gs_or, .gs_ri");
    for (const row of results) {
      const titleLink = row.querySelector("h3.gs_rt a");
      if (!titleLink) continue;
      let doi = extractDoiFromHref(titleLink.href);
      if (!doi) {
        for (const a of row.querySelectorAll("a[href]")) {
          doi = extractDoiFromHref(a.href);
          if (doi) break;
        }
      }
      if (doi) {
        pushItem(`doi:${doi}`, { doi }, titleLink, "scholar");
      }
    }
    if (items.length) return items;
  }

  // 3. bioRxiv / medRxiv search & subject listing pages.
  if (/(^|\.)(?:bio|med)rxiv\.org$/i.test(host) && !/\/content\/10\./i.test(pathname)) {
    const links = doc.querySelectorAll(
      ".highwire-cite-title a[href*='/content/'], a.highwire-cite-linked-title[href*='/content/']"
    );
    for (const a of links) {
      const doi = extractDoiFromHref(a.href);
      if (doi) pushItem(`doi:${doi}`, { doi }, a, "preprint-list");
    }
    if (items.length) return items;
  }

  // 4. Article reference lists with doi.org links.
  const refContainers = doc.querySelectorAll(
    '#references, .references, ol.c-article-references, [data-test="references"], section[id*="ref" i], .ref-list'
  );
  if (refContainers.length) {
    for (const container of refContainers) {
      for (const a of container.querySelectorAll('a[href*="doi.org/10."]')) {
        const doi = extractDoiFromHref(a.href);
        if (doi) pushItem(`doi:${doi}`, { doi }, a, "references");
      }
    }
  }

  return items;
}

function makePill(doc, cls, text, href = null, title = "") {
  const safeUrl = href && /^https?:\/\//i.test(String(href)) ? String(href) : null;
  const el = doc.createElement(safeUrl ? "a" : "span");
  el.className = `fp-inline-pill ${cls}`;
  el.textContent = text;
  if (title) el.title = title;
  if (safeUrl) {
    el.href = safeUrl;
    el.target = "_blank";
    el.rel = "noopener noreferrer";
    el.addEventListener("click", (e) => e.stopPropagation());
  }
  return el;
}

export function renderItemPills(doc, item, info) {
  if (!info || !item?.anchorEl) return false;
  if (item.anchorEl.dataset?.fpEnhanced === "1") return false;

  const wrap = doc.createElement("span");
  wrap.className = "fp-inline-group";
  let count = 0;

  const isPreprintItem =
    item.context === "preprint-list" ||
    (item.payload.doi && isPreprintDoi(item.payload.doi));

  if (info.retracted) {
    wrap.appendChild(makePill(doc, "fp-pill-retracted", "Retracted", null, "Retraction recorded"));
    count++;
  }

  if (isPreprintItem) {
    if (info.publishedUrl) {
      const label = info.publishedJournal ? `Published · ${info.publishedJournal}` : "Published";
      wrap.appendChild(makePill(doc, "fp-pill-pub", label, info.publishedUrl, "Open peer-reviewed version"));
      count++;
    }
  } else {
    if (info.preprintUrl) {
      wrap.appendChild(
        makePill(
          doc,
          "fp-pill-preprint",
          info.preprintServer ? `Preprint (${info.preprintServer})` : "Preprint",
          info.preprintUrl,
          "Open freely available preprint"
        )
      );
      count++;
    } else if (!info.oa && info.freePdfUrl) {
      wrap.appendChild(
        makePill(
          doc,
          "fp-pill-oa",
          info.freeSource && /pmc/i.test(info.freeSource) ? "Free PMC" : "Free PDF",
          info.freePdfUrl,
          "Open free full text"
        )
      );
      count++;
    }
  }

  if (typeof info.citations === "number" && info.citations > 0) {
    wrap.appendChild(
      makePill(
        doc,
        "fp-pill-cites",
        `${formatCompactNumber(info.citations)} cites`,
        null,
        `${info.citations.toLocaleString()} citations (OpenAlex)`
      )
    );
    count++;
  }

  if (!count) return false;
  if (item.anchorEl.dataset) item.anchorEl.dataset.fpEnhanced = "1";
  item.anchorEl.insertAdjacentElement("afterend", wrap);
  return true;
}

export async function enhanceListPage(sendMessage, doc = globalThis.document, loc = globalThis.location) {
  const items = collectListItems(doc, loc);
  if (!items.length) return 0;

  let res;
  try {
    res = await sendMessage({
      type: "batch-lookup",
      items: items.map((i) => i.payload),
    });
  } catch {
    return 0;
  }
  if (!res?.ok || !res.results) return 0;

  let enhanced = 0;
  for (const item of items) {
    const info = res.results[item.key];
    if (info && renderItemPills(doc, item, info)) {
      enhanced++;
    }
  }
  return enhanced;
}

export const _internal = { collectListItems };
