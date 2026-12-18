// Extract DOI / arXiv ID and minimal article metadata from a scholarly page.
// DOI (or arXiv ID on arXiv pages) is the reliable handle. Title/authors are
// kept as a fallback for fuzzy lookups and for display in the popup.

const DOI_REGEX = /\b10\.\d{4,9}\/[-._;()/:A-Z0-9]+/i;
const ARXIV_ID_REGEX = /^([a-z-]+(?:\.[a-z-]+)?\/\d{7}|\d{4}\.\d{4,5})(?:v\d+)?$/i;

function cleanDoi(raw) {
  if (!raw) return null;
  let s = String(raw).trim();
  s = s.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "");
  s = s.replace(/^doi:\s*/i, "");
  // Strip trailing punctuation that often gets glued on from URLs/text.
  s = s.replace(/[.,;)\]]+$/, "");
  const m = s.match(DOI_REGEX);
  return m ? m[0] : null;
}

function cleanArxivId(raw) {
  if (!raw) return null;
  let s = String(raw).trim();
  s = s.replace(/^https?:\/\/arxiv\.org\/(?:abs|html|pdf)\//i, "");
  s = s.replace(/^arxiv:\s*/i, "");
  s = s.replace(/\.pdf$/i, "");
  s = s.replace(/[?#].*$/, "");
  s = s.replace(/\/+$/, "");
  const m = s.match(ARXIV_ID_REGEX);
  return m ? m[1] : null;
}

function metaContent(doc, names) {
  for (const name of names) {
    const el =
      doc.querySelector(`meta[name="${name}" i]`) ||
      doc.querySelector(`meta[property="${name}" i]`);
    if (el && el.content) return el.content;
  }
  return null;
}

function metaContentAll(doc, name) {
  return Array.from(
    doc.querySelectorAll(`meta[name="${name}" i], meta[property="${name}" i]`)
  )
    .map((el) => el.content)
    .filter(Boolean);
}

function flattenJsonLdItems(data) {
  const out = [];
  const stack = Array.isArray(data) ? [...data] : [data];
  while (stack.length) {
    const item = stack.shift();
    if (!item || typeof item !== "object") continue;
    if (Array.isArray(item["@graph"])) {
      stack.push(...item["@graph"]);
    }
    out.push(item);
  }
  return out;
}

function extractFromJsonLd(doc) {
  const scripts = doc.querySelectorAll('script[type="application/ld+json"]');
  for (const s of scripts) {
    try {
      const data = JSON.parse(s.textContent);
      const items = flattenJsonLdItems(data);
      for (const item of items) {
        const t = item["@type"];
        const types = Array.isArray(t) ? t : [t];
        if (!types.some((x) => /article|scholarly/i.test(x || ""))) continue;
        const doi = cleanDoi(item.identifier || item.doi || item["@id"] || item.url);
        if (doi) return { doi, title: item.headline || item.name || null };
      }
    } catch {
      // ignore malformed JSON-LD
    }
  }
  return null;
}

function extractFromUrl(url) {
  if (!url) return null;
  // bioRxiv / medRxiv /content/{doi}v{N}[.full] URLs: strip trailing version
  // and view suffixes because openRxiv DOIs are versionless.
  const biorxivMatch = url.match(
    /(?:bio|med)rxiv\.org\/content\/(?:early\/\d{4}\/\d{2}\/\d{2}\/)?(10\.\d{4,9}\/[^\s?#]+)/i
  );
  if (biorxivMatch && biorxivMatch[1]) {
    const stripped = biorxivMatch[1].replace(/v\d+(?:\.[a-z0-9-]+)*$/i, "").replace(/\.(?:full(?:-text)?|abstract|pdf|article-info|article-metrics)$/i, "");
    const cleaned = cleanDoi(stripped);
    if (cleaned) return cleaned;
  }

  // doi.org or publisher /doi/ patterns.
  const patterns = [
    /doi\.org\/(10\.\d{4,9}\/[^\s?#]+)/i,
    /\/doi\/(?:abs|full|pdf|epdf|figure)?\/?(10\.\d{4,9}\/[^\s?#]+)/i,
  ];
  for (const p of patterns) {
    const m = url.match(p);
    if (m && m[1]) {
      const cleaned = cleanDoi(m[1]);
      if (cleaned) return cleaned;
    }
  }
  return null;
}

function extractArxivId(doc, url) {
  const fromMeta = cleanArxivId(metaContent(doc, ["citation_arxiv_id"]));
  if (fromMeta) return fromMeta;
  if (url && /(^|\/\/)(?:[^/]+\.)?arxiv\.org\/(?:abs|html|pdf)\//i.test(url)) {
    const m = url.match(/arxiv\.org\/(?:abs|html|pdf)\/([^\s?#]+)/i);
    if (m && m[1]) return cleanArxivId(m[1]);
  }
  return null;
}

function extractViewedVersion(url) {
  if (!url) return null;
  // bioRxiv / medRxiv: /content/10.1101/2024.04.03.588020v2[.full]
  const bx = url.match(/(?:bio|med)rxiv\.org\/content\/[^\s?#]*?v(\d+)(?:\.[a-z0-9-]+)*(?:[/?#]|$)/i);
  if (bx) return Number(bx[1]);
  // arXiv: /abs/2401.12345v1 or /pdf/2401.12345v1.pdf
  const ax = url.match(/arxiv\.org\/(?:abs|html|pdf)\/[^\s?#]*?v(\d+)(?:\.pdf)?(?:[/?#]|$)/i);
  if (ax) return Number(ax[1]);
  return null;
}

function extractPmid(doc, url) {
  const fromMeta = metaContent(doc, ["citation_pmid", "ncbi_uidlist"]);
  if (fromMeta) {
    const m = String(fromMeta).trim().match(/^(\d{5,10})$/);
    if (m) return m[1];
  }
  if (url) {
    const m = url.match(/pubmed\.ncbi\.nlm\.nih\.gov\/(\d{5,10})(?:\/|[?#]|$)/i);
    if (m) return m[1];
  }
  return null;
}

export function extractArticle(doc = globalThis.document, loc = globalThis.location) {
  const pageUrl = loc?.href || null;

  const metaDoi = cleanDoi(
    metaContent(doc, [
      "citation_doi",
      "DC.Identifier",
      "DC.identifier",
      "dc.identifier",
      "prism.doi",
      "bepress_citation_doi",
    ])
  );

  // Separate scholarly title tags from generic og:title / twitter:title so
  // non-scholarly pages (news, blogs, shops) never trigger title-only lookups.
  const scholarlyTitle = metaContent(doc, [
    "citation_title",
    "DC.Title",
    "dc.title",
  ]);
  const fallbackTitle = metaContent(doc, ["og:title", "twitter:title"]);
  const title = scholarlyTitle || fallbackTitle;

  const authors = metaContentAll(doc, "citation_author").length
    ? metaContentAll(doc, "citation_author")
    : metaContentAll(doc, "DC.Creator");

  const viewedVersion = extractViewedVersion(pageUrl);
  const pmid = extractPmid(doc, pageUrl);

  // 0. arXiv pages: use arXiv ID as primary handle. On arXiv, citation_doi (if
  // present and not 10.48550/...) is the author-supplied published journal DOI.
  const arxivId = extractArxivId(doc, pageUrl);
  if (arxivId && pageUrl && /(^|\/\/)(?:[^/]+\.)?arxiv\.org\//i.test(pageUrl)) {
    const isArxivDoi = metaDoi && /^10\.48550\//i.test(metaDoi);
    const preprintDoi = isArxivDoi ? metaDoi : `10.48550/arXiv.${arxivId}`;
    const pagePublishedDoi = metaDoi && !isArxivDoi ? metaDoi : null;
    return {
      doi: preprintDoi,
      arxivId,
      pmid: pmid || null,
      viewedVersion,
      pagePublishedDoi,
      title,
      authors,
      pageUrl,
      source: "arxiv",
    };
  }

  // 1. Standard scholarly meta tags.
  if (metaDoi) {
    return {
      doi: metaDoi,
      arxivId: arxivId || null,
      pmid: pmid || null,
      viewedVersion,
      title,
      authors,
      pageUrl,
      source: "meta",
    };
  }

  // 2. JSON-LD ScholarlyArticle.
  const jsonld = extractFromJsonLd(doc);
  if (jsonld?.doi) {
    return {
      doi: jsonld.doi,
      arxivId: arxivId || null,
      pmid: pmid || null,
      viewedVersion,
      title: jsonld.title || title,
      authors,
      pageUrl,
      source: "jsonld",
    };
  }

  // 3. URL pattern.
  const urlDoi = extractFromUrl(pageUrl);
  if (urlDoi) {
    return {
      doi: urlDoi,
      arxivId: arxivId || null,
      pmid: pmid || null,
      viewedVersion,
      title,
      authors,
      pageUrl,
      source: "url",
    };
  }

  // 4. PubMed article page (PMID without citation_doi meta tag).
  if (pmid) {
    return {
      doi: null,
      arxivId: null,
      pmid,
      viewedVersion: null,
      title,
      authors,
      pageUrl,
      source: "pmid",
    };
  }

  // 5. Free-text scan of the page (last resort, noisy). Only run if the page
  // has scholarly signals (scholarly title meta tag or article-like URL).
  if (scholarlyTitle || (pageUrl && /\/doi\/|doi\.org\/|\/articles\//i.test(pageUrl))) {
    const bodyText = doc.body?.innerText?.slice(0, 5000) || "";
    const m = bodyText.match(DOI_REGEX);
    if (m) {
      return {
        doi: cleanDoi(m[0]),
        arxivId: arxivId || null,
        pmid: null,
        viewedVersion,
        title,
        authors,
        pageUrl,
        source: "text",
      };
    }
  }

  // 6. Title only — strictly gated on scholarly title meta tags.
  if (scholarlyTitle) {
    return {
      doi: null,
      arxivId: arxivId || null,
      pmid: null,
      viewedVersion: null,
      title: scholarlyTitle,
      authors,
      pageUrl,
      source: "title-only",
    };
  }

  return null;
}

export const _internal = {
  cleanDoi,
  cleanArxivId,
  extractFromUrl,
  extractViewedVersion,
  extractPmid,
  DOI_REGEX,
};
