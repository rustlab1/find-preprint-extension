import test from "node:test";
import assert from "node:assert/strict";

import {
  classifyHost,
  classifyDoi,
  isPreprintUrl,
  isPreprintDoi,
} from "../src/lib/preprint_hosts.js";
import { extractArticle, _internal } from "../src/lib/doi_extractor.js";
import {
  extractDoiFromHref,
  renderItemPills,
  enhanceListPage,
} from "../src/lib/list_enhancer.js";

function makeMockDoc({ metas = [], jsonLd = [], bodyText = "" } = {}) {
  const matchMeta = (el, selector) => {
    const m = selector.match(/^meta\[(name|property)="([^"]+)"(?:\s+i)?\]$/i);
    if (!m) return false;
    const attr = m[1].toLowerCase();
    const expected = m[2].toLowerCase();
    return String(el[attr] || "").toLowerCase() === expected;
  };

  return {
    body: { innerText: bodyText },
    querySelector(selector) {
      if (selector.startsWith("meta[")) {
        return metas.find((m) => matchMeta(m, selector)) || null;
      }
      if (selector === 'script[type="application/ld+json"]') {
        return jsonLd[0] ? { textContent: jsonLd[0] } : null;
      }
      return null;
    },
    querySelectorAll(selector) {
      if (selector === 'script[type="application/ld+json"]') {
        return jsonLd.map((textContent) => ({ textContent }));
      }
      const parts = selector.split(",").map((s) => s.trim());
      return metas.filter((m) => parts.some((p) => matchMeta(m, p)));
    },
  };
}

function makeFakeElement(tag) {
  const children = [];
  const insertedAfter = [];
  return {
    tagName: tag.toUpperCase(),
    className: "",
    textContent: "",
    title: "",
    href: "",
    target: "",
    rel: "",
    dataset: {},
    children,
    insertedAfter,
    appendChild(child) {
      children.push(child);
      return child;
    },
    addEventListener() {},
    insertAdjacentElement(pos, el) {
      if (pos === "afterend") insertedAfter.push(el);
    },
  };
}

test("classifyHost identifies preprint servers and ignores query-string false positives", () => {
  assert.equal(
    classifyHost("https://www.biorxiv.org/content/10.1101/2024.04.03.588020v2"),
    "bioRxiv"
  );
  assert.equal(classifyHost("https://www.medrxiv.org/content/10.64898/2026.01.02.123456v1"), "medRxiv");
  assert.equal(classifyHost("https://arxiv.org/abs/2401.12345v2"), "arXiv");
  assert.equal(classifyHost("https://osf.io/preprints/psyarxiv/abcde"), "PsyArXiv");
  assert.equal(classifyHost("https://europepmc.org/article/PPR/PPR1023627"), "Europe PMC Preprint");
  assert.equal(classifyHost("https://doi.org/10.64898/2026.12.13.748830"), "bioRxiv/medRxiv");

  // Non-preprints and query-string decoys must return null.
  assert.equal(classifyHost("https://www.nature.com/articles/s41467-025-63725-3"), null);
  assert.equal(classifyHost("https://www.google.com/search?q=osf.io/preprints"), null);
  assert.equal(isPreprintUrl("https://www.nature.com/articles/s41467-025-63725-3"), false);
});

test("classifyDoi handles openRxiv 10.64898/ and excludes CSHL Press journals on 10.1101/", () => {
  assert.equal(classifyDoi("10.1101/2024.04.03.588020"), "bioRxiv/medRxiv");
  assert.equal(classifyDoi("10.1101/000026"), "bioRxiv/medRxiv");
  assert.equal(classifyDoi("10.64898/2026.12.13.748830"), "bioRxiv/medRxiv");
  assert.equal(classifyDoi("10.48550/arXiv.2301.12345"), "arXiv");
  assert.equal(classifyDoi("10.21203/rs.3.rs-12345/v1"), "Research Square");

  // CSHL Press peer-reviewed journals share 10.1101/ with non-numeric prefixes.
  assert.equal(classifyDoi("10.1101/gr.278123.123"), null);
  assert.equal(classifyDoi("10.1101/gad.351234.123"), null);
  assert.equal(classifyDoi("10.1101/rna.079000.122"), null);
  assert.equal(isPreprintDoi("10.1038/s41467-025-63725-3"), false);
});

test("extractArticle extracts bioRxiv DOI, versionless URL DOI, and viewedVersion", () => {
  const docWithMeta = makeMockDoc({
    metas: [
      { name: "citation_doi", content: "10.1101/2024.04.03.588020" },
      { name: "citation_title", content: "Neural xenografts contribute to long-term recovery" },
      { name: "citation_author", content: "Weber, Rebecca Z." },
    ],
  });
  const res = extractArticle(docWithMeta, {
    href: "https://www.biorxiv.org/content/10.1101/2024.04.03.588020v2",
  });
  assert.equal(res.doi, "10.1101/2024.04.03.588020");
  assert.equal(res.viewedVersion, 2);
  assert.equal(res.source, "meta");

  // URL fallback strips version and .full suffix on bioRxiv.
  assert.equal(
    _internal.extractFromUrl("https://www.biorxiv.org/content/10.64898/2026.06.30.735556v3.full-text"),
    "10.64898/2026.06.30.735556"
  );
  assert.equal(
    _internal.extractViewedVersion("https://www.medrxiv.org/content/10.64898/2026.06.30.735556v4.full"),
    4
  );
  assert.equal(_internal.extractViewedVersion("https://arxiv.org/pdf/2401.12345v3.pdf"), 3);
  assert.equal(_internal.extractViewedVersion("https://www.nature.com/articles/s41467-025-63725-3"), null);
});

test("extractArticle extracts arXiv ID, viewedVersion, and separates author-supplied published journal DOI", () => {
  const docUnpublished = makeMockDoc({
    metas: [
      { name: "citation_arxiv_id", content: "2401.12345" },
      { name: "citation_title", content: "A Great Preprint" },
    ],
  });
  const r1 = extractArticle(docUnpublished, { href: "https://arxiv.org/abs/2401.12345v2" });
  assert.equal(r1.arxivId, "2401.12345");
  assert.equal(r1.doi, "10.48550/arXiv.2401.12345");
  assert.equal(r1.viewedVersion, 2);
  assert.equal(r1.pagePublishedDoi, null);
  assert.equal(r1.source, "arxiv");

  const docPublished = makeMockDoc({
    metas: [
      { name: "citation_arxiv_id", content: "2401.12345" },
      { name: "citation_doi", content: "10.1038/s41586-024-00001-1" },
      { name: "citation_title", content: "A Published arXiv Paper" },
    ],
  });
  const r2 = extractArticle(docPublished, { href: "https://arxiv.org/abs/2401.12345" });
  assert.equal(r2.arxivId, "2401.12345");
  assert.equal(r2.doi, "10.48550/arXiv.2401.12345");
  assert.equal(r2.pagePublishedDoi, "10.1038/s41586-024-00001-1");
});

test("extractArticle extracts PubMed PMID from URL and citation_pmid meta", () => {
  const pubmedOnlyDoc = makeMockDoc({
    metas: [{ name: "citation_title", content: "Clinical Trial Without DOI Meta" }],
  });
  const r1 = extractArticle(pubmedOnlyDoc, {
    href: "https://pubmed.ncbi.nlm.nih.gov/38901234/",
  });
  assert.equal(r1.pmid, "38901234");
  assert.equal(r1.doi, null);
  assert.equal(r1.source, "pmid");

  const pubmedWithDoiDoc = makeMockDoc({
    metas: [
      { name: "citation_pmid", content: "38901234" },
      { name: "citation_doi", content: "10.1056/NEJMoa2400001" },
    ],
  });
  const r2 = extractArticle(pubmedWithDoiDoc, {
    href: "https://pubmed.ncbi.nlm.nih.gov/38901234/",
  });
  assert.equal(r2.pmid, "38901234");
  assert.equal(r2.doi, "10.1056/NEJMoa2400001");
  assert.equal(r2.source, "meta");
});

test("extractArticle supports JSON-LD @graph and ignores non-scholarly pages with og:title", () => {
  const graphDoc = makeMockDoc({
    jsonLd: [
      JSON.stringify({
        "@context": "https://schema.org",
        "@graph": [
          { "@type": "WebSite", name: "Publisher" },
          {
            "@type": "ScholarlyArticle",
            headline: "Graph Article",
            identifier: "https://doi.org/10.1038/s41467-025-63725-3",
          },
        ],
      }),
    ],
  });
  const r = extractArticle(graphDoc, { href: "https://example.org/paper" });
  assert.equal(r.doi, "10.1038/s41467-025-63725-3");
  assert.equal(r.title, "Graph Article");
  assert.equal(r.source, "jsonld");

  // Non-scholarly news page with JSON-LD and og:title must return null (no title leak).
  const newsDoc = makeMockDoc({
    metas: [{ property: "og:title", content: "Breaking News Story Title Over 15 Chars" }],
    jsonLd: [JSON.stringify({ "@type": "NewsArticle", headline: "Breaking News" })],
  });
  assert.equal(extractArticle(newsDoc, { href: "https://news.example.com/story" }), null);
});

test("list_enhancer extracts DOIs from scholarly hrefs and renders inline pills safely", async () => {
  assert.equal(
    extractDoiFromHref("https://www.biorxiv.org/content/10.1101/2024.04.03.588020v2.full"),
    "10.1101/2024.04.03.588020"
  );
  assert.equal(
    extractDoiFromHref("https://doi.org/10.1038%2Fs41467-025-63725-3"),
    "10.1038/s41467-025-63725-3"
  );
  assert.equal(extractDoiFromHref("https://example.com/about"), null);

  // Mock PubMed search list page.
  const anchor1 = makeFakeElement("a");
  anchor1.getAttribute = (k) => (k === "href" ? "/40957886/" : null);
  const anchor2 = makeFakeElement("a");
  anchor2.getAttribute = (k) => (k === "href" ? "/12345678/" : null);

  const mockListDoc = {
    createElement: (tag) => makeFakeElement(tag),
    querySelectorAll(sel) {
      if (sel.includes("article.full-docsum")) {
        return [
          { querySelector: () => anchor1 },
          { querySelector: () => anchor2 },
        ];
      }
      return [];
    },
  };

  let sentMsg = null;
  const count = await enhanceListPage(
    async (msg) => {
      sentMsg = msg;
      return {
        ok: true,
        results: {
          "pmid:40957886": {
            oa: false,
            retracted: true,
            citations: 1420,
            preprintUrl: "https://www.biorxiv.org/content/10.1101/2024.04.03.588020",
            preprintServer: "bioRxiv",
          },
          "pmid:12345678": {
            oa: false,
            retracted: false,
            citations: 12,
            freePdfUrl: "https://pmc.ncbi.nlm.nih.gov/articles/PMC999999/",
            freeSource: "PubMed Central (PMC)",
          },
        },
      };
    },
    mockListDoc,
    { hostname: "pubmed.ncbi.nlm.nih.gov", pathname: "/" }
  );

  assert.equal(count, 2);
  assert.equal(sentMsg.type, "batch-lookup");
  assert.deepEqual(sentMsg.items, [{ pmid: "40957886" }, { pmid: "12345678" }]);

  const pills1 = anchor1.insertedAfter[0].children.map((c) => c.textContent);
  assert.deepEqual(pills1, ["Retracted", "Preprint (bioRxiv)", "1.4k cites"]);

  const pills2 = anchor2.insertedAfter[0].children.map((c) => c.textContent);
  assert.deepEqual(pills2, ["Free PMC", "12 cites"]);

  // Re-running on already-enhanced anchor is a no-op.
  assert.equal(
    renderItemPills(mockListDoc, { anchorEl: anchor1, payload: { pmid: "40957886" }, context: "pubmed" }, { citations: 5 }),
    false
  );
});
