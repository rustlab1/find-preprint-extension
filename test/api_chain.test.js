import test from "node:test";
import assert from "node:assert/strict";

import { runLookupChain, runBatchLookup } from "../src/lib/lookup_chain.js";
import {
  lookupBiorxiv,
  lookupBiorxivPublished,
  lookupBiorxivDetails,
  _internal as biorxivInternal,
} from "../src/lib/api_biorxiv.js";
import { lookupCrossref } from "../src/lib/api_crossref.js";
import {
  lookupEuropePmc,
  lookupEuropePmcPublished,
  lookupEuropePmcByPmid,
} from "../src/lib/api_europepmc.js";
import { lookupArxivPublished } from "../src/lib/api_arxiv.js";
import { lookupUnpaywall } from "../src/lib/api_unpaywall.js";
import { lookupSemanticScholar } from "../src/lib/api_semanticscholar.js";
import { lookupPublishedByTitle } from "../src/lib/api_titlesearch.js";
import {
  reconstructAbstract,
  normalizeOpenAlexWork,
  lookupOpenAlex,
  batchLookupOpenAlex,
} from "../src/lib/api_openalex.js";
import { lookupHuggingFacePaper } from "../src/lib/api_huggingface.js";

function withMockFetch(handler, fn) {
  const original = globalThis.fetch;
  globalThis.fetch = async (url) => handler(String(url));
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      globalThis.fetch = original;
    });
}

function jsonRes(body, ok = true) {
  return {
    ok,
    async json() {
      return body;
    },
    async text() {
      return JSON.stringify(body);
    },
  };
}

function textRes(body, ok = true) {
  return {
    ok,
    async text() {
      return body;
    },
  };
}

function makeMemoryCache() {
  const store = new Map();
  return {
    store,
    async get(key, ttlMs) {
      const entry = store.get(key);
      if (!entry) return null;
      if (Date.now() - entry.ts > ttlMs) return null;
      return entry.result;
    },
    async set(key, result) {
      store.set(key, { result, ts: Date.now() });
    },
  };
}

function nullApis(overrides = {}) {
  return {
    lookupUnpaywall: async () => null,
    lookupCrossref: async () => null,
    lookupBiorxiv: async () => null,
    lookupBiorxivPublished: async () => null,
    lookupBiorxivDetails: async () => null,
    lookupEuropePmc: async () => null,
    lookupEuropePmcPublished: async () => null,
    lookupEuropePmcByPmid: async () => null,
    lookupSemanticScholar: async () => null,
    lookupSemanticScholarPublished: async () => null,
    lookupTitleSearch: async () => null,
    lookupPublishedByTitle: async () => null,
    lookupArxivPublished: async () => null,
    lookupOpenAlex: async () => null,
    batchLookupOpenAlex: async () => new Map(),
    lookupHuggingFacePaper: async () => null,
    ...overrides,
  };
}

test("api_biorxiv preserves literal slash in DOI path and resolves preprint -> published", async () => {
  assert.equal(
    biorxivInternal.encodeDoiPath("10.1101/2024.04.03.588020"),
    "10.1101/2024.04.03.588020"
  );

  const seenUrls = [];
  await withMockFetch(
    (url) => {
      seenUrls.push(url);
      if (url.includes("/pubs/biorxiv/10.1101/2024.04.03.588020/na/json")) {
        return jsonRes({
          collection: [
            {
              biorxiv_doi: "10.1101/2024.04.03.588020",
              published_doi: "10.1038/s41467-025-63725-3",
              published_journal: "Nature Communications",
              published_date: "2025-09-16",
              preprint_title: "Neural xenografts contribute to long-term recovery",
            },
          ],
        });
      }
      return jsonRes({ collection: [] });
    },
    async () => {
      const hit = await lookupBiorxivPublished("10.1101/2024.04.03.588020", "bioRxiv");
      assert.equal(hit.doi, "10.1038/s41467-025-63725-3");
      assert.equal(hit.journal, "Nature Communications");
      assert.equal(hit.date, "2025-09-16");
      assert.ok(seenUrls[0].includes("10.1101/2024.04.03.588020"));
      assert.ok(!seenUrls[0].includes("%2F"));
    }
  );
});

test("api_biorxiv details parses multi-version history, abstract, and published DOI", async () => {
  await withMockFetch(
    (url) => {
      if (url.includes("/details/biorxiv/10.1101/2024.04.03.588020/na/json")) {
        return jsonRes({
          collection: [
            {
              version: "1",
              title: "Original Title",
              authors: "Weber, R.; Rust, R.",
              date: "2024-04-04",
              abstract: "Version 1 abstract text with enough characters to pass cleaning.",
              published: "NA",
            },
            {
              version: "3",
              title: "Revised Title",
              authors: "Weber, R.; Rust, R.",
              date: "2024-11-12",
              abstract: "Version 3 abstract text with updated results and statistics.",
              published: "10.1038/s41467-025-63725-3",
            },
          ],
        });
      }
      return jsonRes({ collection: [] });
    },
    async () => {
      const details = await lookupBiorxivDetails("10.1101/2024.04.03.588020", "bioRxiv");
      assert.equal(details.latestVersion, 3);
      assert.equal(details.versionCount, 2);
      assert.equal(details.latestDate, "2024-11-12");
      assert.equal(
        details.latestVersionUrl,
        "https://www.biorxiv.org/content/10.1101/2024.04.03.588020v3"
      );
      assert.equal(details.publishedDoi, "10.1038/s41467-025-63725-3");
      assert.deepEqual(details.authors, ["Weber, R.", "Rust, R."]);
      assert.ok(details.abstract.includes("Version 3"));
    }
  );
});

test("api_biorxiv forward lookup omits forced v1 when version is absent", async () => {
  await withMockFetch(
    () =>
      jsonRes({
        collection: [
          {
            biorxiv_doi: "10.1101/2024.04.03.588020",
            published_doi: "10.1038/s41467-025-63725-3",
            preprint_date: "2024-04-04",
          },
        ],
      }),
    async () => {
      const hit = await lookupBiorxiv("10.1038/s41467-025-63725-3");
      assert.equal(hit.url, "https://www.biorxiv.org/content/10.1101/2024.04.03.588020");
      assert.equal(hit.version, null);
    }
  );
});

test("api_unpaywall strips non-numeric submittedVersion and extracts green-OA freeAccess", async () => {
  await withMockFetch(
    () =>
      jsonRes({
        is_oa: false,
        oa_status: "closed",
        oa_locations: [
          {
            url_for_landing_page: "https://doi.org/10.1101/2024.04.03.588020",
            version: "submittedVersion",
          },
          {
            url_for_landing_page: "https://www.ncbi.nlm.nih.gov/pmc/articles/PMC1234567/",
            url_for_pdf: "https://www.ncbi.nlm.nih.gov/pmc/articles/PMC1234567/pdf/main.pdf",
            host_type: "repository",
            version: "acceptedVersion",
          },
        ],
      }),
    async () => {
      const res = await lookupUnpaywall("10.1038/example", "test@example.com");
      assert.equal(res.preprints.length, 1);
      assert.equal(res.preprints[0].version, null);
      assert.equal(res.freeAccess.source, "PubMed Central");
      assert.equal(res.freeAccess.version, "Accepted manuscript");
      assert.ok(res.freeAccess.pdfUrl.endsWith("/main.pdf"));
    }
  );
});

test("api_crossref parses relations, Retraction Watch updated-by, has-review, citations, and biblio", async () => {
  await withMockFetch(
    () =>
      jsonRes({
        message: {
          type: "journal-article",
          title: ["Study of Neural Grafts"],
          author: [{ given: "Rebecca", family: "Weber" }],
          "container-title": ["Nature Communications"],
          volume: "16",
          issue: "1",
          page: "100-112",
          "is-referenced-by-count": 87,
          "published-online": { "date-parts": [[2025, 9, 16]] },
          abstract: "<jats:p>We show graft-host crosstalk in stroke recovery.</jats:p>",
          relation: {
            "has-preprint": [{ id: "10.1101/2024.04.03.588020", "id-type": "doi" }],
            "has-review": [{ id: "10.1101/2024.04.03.review1", "id-type": "doi" }],
          },
          "updated-by": [
            {
              type: "retraction",
              label: "Retraction",
              DOI: "10.1038/retraction-001",
              source: "retraction-watch",
              updated: { "date-parts": [[2026, 2, 1]] },
            },
          ],
        },
      }),
    async () => {
      const res = await lookupCrossref("10.1038/s41467-025-63725-3");
      assert.equal(res.preprints.length, 1);
      assert.equal(res.published.length, 0);
      assert.equal(res.metrics.citations, 87);
      assert.equal(res.integrity.retracted, true);
      assert.equal(res.integrity.notices[0].source, "Retraction Watch");
      assert.equal(res.integrity.notices[0].date, "2026-02-01");
      assert.equal(res.integrity.reviews.length, 1);
      assert.equal(res.biblio.journal, "Nature Communications");
      assert.equal(res.biblio.volume, "16");
      assert.equal(res.biblio.pages, "100-112");
      assert.ok(res.abstract.includes("graft-host"));
    }
  );
});

test("api_crossref separates has-preprint from is-preprint-of", async () => {
  await withMockFetch(
    () =>
      jsonRes({
        message: {
          type: "posted-content",
          title: ["Preprint Title"],
          relation: {
            "is-preprint-of": [{ id: "10.1038/s41467-025-63725-3", "id-type": "doi" }],
          },
        },
      }),
    async () => {
      const res = await lookupCrossref("10.1101/2024.04.03.588020");
      assert.equal(res.preprints.length, 0);
      assert.equal(res.published.length, 1);
      assert.equal(res.published[0].doi, "10.1038/s41467-025-63725-3");
    }
  );
});

test("api_europepmc resolves PPR reverse links, PMIDs, PMC full text, and retractions", async () => {
  await withMockFetch(
    (url) => {
      if (url.includes("DOI%3A10.1101")) {
        return jsonRes({
          resultList: {
            result: [
              {
                source: "PPR",
                title: "Neural xenografts",
                commentCorrectionList: {
                  commentCorrection: [
                    { type: "Preprint of", source: "MED", id: "40957886" },
                  ],
                },
              },
            ],
          },
        });
      }
      if (url.includes("EXT_ID%3A40957886")) {
        return jsonRes({
          resultList: {
            result: [
              {
                source: "MED",
                id: "40957886",
                doi: "10.1038/s41467-025-63725-3",
                title: "Neural xenografts published",
                journalTitle: "Nat Commun",
                firstPublicationDate: "2025-09-16",
                isOpenAccess: "Y",
                pmcid: "PMC9876543",
                citedByCount: 42,
                commentCorrectionList: {
                  commentCorrection: [
                    { type: "Retraction in", source: "MED", id: "41000000" },
                  ],
                },
              },
            ],
          },
        });
      }
      return jsonRes({ resultList: { result: [] } });
    },
    async () => {
      const rev = await lookupEuropePmcPublished("10.1101/2024.04.03.588020");
      assert.equal(rev.published.length, 1);
      assert.equal(rev.published[0].doi, "10.1038/s41467-025-63725-3");
      assert.equal(rev.published[0].oa, true);
      assert.equal(rev.published[0].integrity.retracted, true);

      const byPmid = await lookupEuropePmcByPmid("40957886");
      assert.equal(byPmid.doi, "10.1038/s41467-025-63725-3");
      assert.equal(byPmid.metrics.citations, 42);
      assert.equal(byPmid.integrity.retracted, true);
      assert.ok(byPmid.freeAccess.url.includes("PMC9876543"));
    }
  );
});

test("api_semanticscholar extracts arXiv preprint, influential citations, and openAccessPdf", async () => {
  await withMockFetch(
    () =>
      jsonRes({
        title: "Deep Transformers",
        externalIds: { ArXiv: "2401.12345" },
        citationCount: 510,
        influentialCitationCount: 64,
        openAccessPdf: { url: "https://proceedings.example/paper.pdf" },
      }),
    async () => {
      const res = await lookupSemanticScholar("10.1145/3600000.3600001");
      assert.equal(res.arxivId, "2401.12345");
      assert.equal(res.preprints[0].server, "arXiv");
      assert.equal(res.metrics.citations, 510);
      assert.equal(res.metrics.influentialCitations, 64);
      assert.equal(res.freeAccess.pdfUrl, "https://proceedings.example/paper.pdf");
    }
  );
});

test("api_arxiv extracts published DOI, journal_ref, abstract, and latestVersion from Atom XML", async () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
  <feed xmlns="http://www.w3.org/2005/Atom" xmlns:arxiv="http://arxiv.org/schemas/atom">
    <title>ArXiv Query</title>
    <entry>
      <id>http://arxiv.org/abs/2401.12345v4</id>
      <title>Attention Is All You Need</title>
      <summary>A detailed summary of transformer architectures across benchmarks.</summary>
      <updated>2024-06-15T12:00:00Z</updated>
      <author><name>Ashish Vaswani</name></author>
      <arxiv:doi>10.1038/s41586-024-00001-1</arxiv:doi>
      <arxiv:journal_ref>Nature 625, 100-110 (2024)</arxiv:journal_ref>
    </entry>
  </feed>`;

  await withMockFetch(
    () => textRes(xml),
    async () => {
      const res = await lookupArxivPublished("2401.12345");
      assert.equal(res.published.doi, "10.1038/s41586-024-00001-1");
      assert.equal(res.published.journal, "Nature 625, 100-110 (2024)");
      assert.equal(res.latestVersion, 4);
      assert.equal(res.latestVersionUrl, "https://arxiv.org/abs/2401.12345v4");
      assert.equal(res.date, "2024-06-15");
      assert.deepEqual(res.authors, ["Ashish Vaswani"]);
    }
  );
});

test("api_openalex reconstructs abstracts, normalizes works, and batches DOI/PMID filters", async () => {
  assert.equal(
    reconstructAbstract({ Neural: [0], grafts: [1], aid: [2], stroke: [3], recovery: [4] }),
    "Neural grafts aid stroke recovery"
  );

  const sampleWork = {
    id: "https://openalex.org/W4400123456",
    doi: "https://doi.org/10.1038/s41467-025-63725-3",
    ids: {
      pmid: "https://pubmed.ncbi.nlm.nih.gov/40957886",
      pmcid: "https://www.ncbi.nlm.nih.gov/pmc/articles/PMC9876543",
    },
    type: "article",
    title: "Neural xenografts in stroke",
    publication_year: 2025,
    publication_date: "2025-09-16",
    primary_location: {
      landing_page_url: "https://www.nature.com/articles/s41467-025-63725-3",
      source: { display_name: "Nature Communications" },
    },
    best_oa_location: {
      is_oa: true,
      landing_page_url: "https://www.ncbi.nlm.nih.gov/pmc/articles/PMC9876543",
      pdf_url: "https://www.ncbi.nlm.nih.gov/pmc/articles/PMC9876543/pdf/main.pdf",
      version: "publishedVersion",
      source: { display_name: "PubMed Central", type: "repository" },
    },
    locations: [
      {
        is_oa: true,
        landing_page_url: "https://www.biorxiv.org/content/10.1101/2024.04.03.588020",
        doi: "https://doi.org/10.1101/2024.04.03.588020",
      },
    ],
    open_access: { is_oa: true, oa_status: "gold", oa_url: "https://www.nature.com/articles/s41467-025-63725-3" },
    cited_by_count: 185,
    citation_normalized_percentile: { value: 0.992, is_in_top_1_percent: true, is_in_top_10_percent: true },
    fwci: 4.726,
    counts_by_year: [
      { year: 2026, cited_by_count: 110 },
      { year: 2025, cited_by_count: 75 },
    ],
    is_retracted: false,
    authorships: [{ author: { display_name: "Rebecca Z. Weber" } }],
    biblio: { volume: "16", issue: "1", first_page: "100", last_page: "112" },
    abstract_inverted_index: { Neural: [0], xenografts: [1], improve: [2], stroke: [3], recovery: [4], "significantly.": [5] },
  };

  const norm = normalizeOpenAlexWork(sampleWork, "10.1038/s41467-025-63725-3");
  assert.equal(norm.pmid, "40957886");
  assert.equal(norm.preprints[0].server, "bioRxiv");
  assert.equal(norm.freeAccess.source, "PubMed Central");
  assert.equal(norm.metrics.citations, 185);
  assert.equal(norm.metrics.percentile, 99);
  assert.equal(norm.metrics.top1Percent, true);
  assert.equal(norm.metrics.fwci, 4.73);
  assert.deepEqual(norm.metrics.countsByYear, [
    { year: 2025, count: 75 },
    { year: 2026, count: 110 },
  ]);
  assert.equal(norm.abstract, "Neural xenografts improve stroke recovery significantly.");
  assert.equal(norm.biblio.pages, "100-112");

  const seenUrls = [];
  await withMockFetch(
    (url) => {
      seenUrls.push(url);
      if (url.includes("filter=")) {
        return jsonRes({ results: [sampleWork] });
      }
      return jsonRes(sampleWork);
    },
    async () => {
      const single = await lookupOpenAlex({ pmid: "40957886" }, { openAlexApiKey: "secret-key" });
      assert.equal(single.doi, "10.1038/s41467-025-63725-3");
      assert.ok(seenUrls[0].includes("/pmid:40957886"));
      assert.ok(seenUrls[0].includes("api_key=secret-key"));

      const map = await batchLookupOpenAlex({ dois: ["10.1038/s41467-025-63725-3"], pmids: [] }, {});
      assert.ok(map.has("doi:10.1038/s41467-025-63725-3"));
      assert.ok(map.has("pmid:40957886"));
    }
  );
});

test("api_huggingface returns community upvotes, comments, and GitHub repo", async () => {
  await withMockFetch(
    (url) => {
      if (url.endsWith("/2401.12345")) {
        return jsonRes({
          upvotes: 128,
          numComments: 14,
          githubRepo: "https://github.com/org/awesome-paper",
          projectPage: "https://org.github.io/awesome-paper",
        });
      }
      return jsonRes({}, false);
    },
    async () => {
      const hit = await lookupHuggingFacePaper("2401.12345v2");
      assert.equal(hit.upvotes, 128);
      assert.equal(hit.comments, 14);
      assert.equal(hit.githubRepo, "https://github.com/org/awesome-paper");
      assert.equal(hit.url, "https://huggingface.co/papers/2401.12345");

      const miss = await lookupHuggingFacePaper("9999.99999");
      assert.equal(miss, null);
    }
  );
});

test("api_titlesearch reverse lookup checks author surname to avoid homonym false positives", async () => {
  await withMockFetch(
    () =>
      jsonRes({
        message: {
          items: [
            {
              DOI: "10.1000/wrong-author",
              title: ["Neural xenografts contribute to long-term recovery in stroke"],
              author: [{ given: "Jane", family: "Smith" }],
              "container-title": ["Other Journal"],
            },
            {
              DOI: "10.1038/s41467-025-63725-3",
              title: ["Neural xenografts contribute to long-term recovery in stroke"],
              author: [{ given: "Rebecca", family: "Weber" }],
              "container-title": ["Nature Communications"],
              "published-online": { "date-parts": [[2025, 9, 16]] },
            },
          ],
        },
      }),
    async () => {
      const hit = await lookupPublishedByTitle(
        "Neural xenografts contribute to long-term recovery in stroke",
        "Weber, Rebecca Z.",
        "10.1101/2024.04.03.588020"
      );
      assert.equal(hit.doi, "10.1038/s41467-025-63725-3");
      assert.equal(hit.journal, "Nature Communications");
      assert.equal(hit.date, "2025-09-16");
      assert.equal(hit.confidence, "likely");
    }
  );
});

test("runLookupChain on bioRxiv preprint returns published link, version alert, abstracts, trackerUrl, and publishedBiblio", async () => {
  const cache = makeMemoryCache();
  const result = await runLookupChain(
    {
      doi: "10.1101/2024.04.03.588020",
      viewedVersion: 1,
      title: "Neural xenografts contribute to long-term recovery in stroke",
      authors: ["Weber, Rebecca Z."],
      pageUrl: "https://www.biorxiv.org/content/10.1101/2024.04.03.588020v1",
    },
    { email: "test@example.com" },
    {
      cache,
      apis: nullApis({
        lookupBiorxivPublished: async () => ({
          doi: "10.1038/s41467-025-63725-3",
          url: "https://doi.org/10.1038/s41467-025-63725-3",
          journal: "Nature Communications",
          date: "2025-09-16",
          source: "bioRxiv",
        }),
        lookupBiorxivDetails: async () => ({
          latestVersion: 3,
          versionCount: 3,
          latestDate: "2024-11-12",
          latestVersionUrl: "https://www.biorxiv.org/content/10.1101/2024.04.03.588020v3",
          abstract: "Preprint abstract describing neural xenografts and stroke recovery in mice.",
          authors: ["Weber, Rebecca Z."],
          server: "bioRxiv",
        }),
        lookupCrossref: async (doi) =>
          doi === "10.1038/s41467-025-63725-3"
            ? {
                type: "journal-article",
                container: "Nature Communications",
                date: "2025-09-16",
                biblio: {
                  title: "Neural xenografts contribute to long-term recovery in stroke",
                  authors: ["Rebecca Z. Weber"],
                  journal: "Nature Communications",
                  year: "2025",
                  volume: "16",
                  doi: "10.1038/s41467-025-63725-3",
                },
              }
            : {
                type: "posted-content",
                published: [{ doi: "10.1038/s41467-025-63725-3", url: "https://doi.org/10.1038/s41467-025-63725-3" }],
                preprints: [],
              },
        lookupOpenAlex: async ({ doi }) =>
          doi === "10.1038/s41467-025-63725-3"
            ? {
                doi: "10.1038/s41467-025-63725-3",
                oa: true,
                oaStatus: "gold",
                metrics: { citations: 64, percentile: 95, top10Percent: true, fwci: 3.1, countsByYear: [] },
                abstract: "Published abstract describing neural xenografts and long-term stroke recovery in mice.",
              }
            : null,
        lookupUnpaywall: async () => ({
          oa: true,
          oaStatus: "gold",
          bestOaUrl: "https://www.nature.com/articles/s41467-025-63725-3",
          preprints: [],
        }),
      }),
    }
  );

  assert.equal(result.pageType, "preprint");
  assert.equal(result.preprintServer, "bioRxiv");
  assert.equal(result.preprint, null);
  assert.equal(result.published.doi, "10.1038/s41467-025-63725-3");
  assert.equal(result.published.oa, true);
  assert.equal(result.versionInfo.viewedVersion, 1);
  assert.equal(result.versionInfo.latestVersion, 3);
  assert.equal(result.versionInfo.hasNewer, true);
  assert.equal(result.metrics.citations, 64);
  assert.equal(result.publishedBiblio.journal, "Nature Communications");
  assert.ok(result.abstracts.preprint.includes("Preprint abstract"));
  assert.ok(result.abstracts.published.includes("Published abstract"));
  assert.ok(result.trackerUrl.includes("PreprintPaperTracker/browser.html?q="));

  // Cached result recomputes hasNewer when user navigates to v3!
  const cachedV3 = await runLookupChain(
    {
      doi: "10.1101/2024.04.03.588020",
      viewedVersion: 3,
      pageUrl: "https://www.biorxiv.org/content/10.1101/2024.04.03.588020v3",
    },
    { email: "test@example.com" },
    { cache, apis: nullApis() }
  );
  assert.equal(cachedV3.fromCache, true);
  assert.equal(cachedV3.versionInfo.viewedVersion, 3);
  assert.equal(cachedV3.versionInfo.hasNewer, false);
});

test("runLookupChain resolves PubMed PMID-only page and surfaces retraction + free PDF", async () => {
  const result = await runLookupChain(
    {
      doi: null,
      pmid: "40957886",
      title: "PubMed Clinical Study",
      pageUrl: "https://pubmed.ncbi.nlm.nih.gov/40957886/",
    },
    { email: "test@example.com" },
    {
      apis: nullApis({
        lookupOpenAlex: async ({ pmid }) =>
          pmid === "40957886"
            ? {
                doi: "10.1056/nejmoa2400001",
                pmid: "40957886",
                oa: false,
                oaStatus: "closed",
                freeAccess: {
                  url: "https://www.ncbi.nlm.nih.gov/pmc/articles/PMC111111/",
                  pdfUrl: "https://www.ncbi.nlm.nih.gov/pmc/articles/PMC111111/pdf/main.pdf",
                  source: "PubMed Central",
                  isRepository: true,
                },
                metrics: { citations: 210, percentile: 99, top1Percent: true, fwci: 5.4, countsByYear: [] },
                integrity: { retracted: true, notices: [] },
              }
            : null,
        lookupCrossref: async () => ({
          type: "journal-article",
          preprints: [],
          published: [],
          integrity: {
            retracted: true,
            notices: [
              {
                kind: "retraction",
                label: "Retraction",
                doi: "10.1056/retraction",
                url: "https://doi.org/10.1056/retraction",
                date: "2026-01-10",
                source: "Retraction Watch",
              },
            ],
            reviews: [{ url: "https://doi.org/10.1056/review1", source: "Crossref" }],
          },
        }),
      }),
    }
  );

  assert.equal(result.pageType, "article");
  assert.equal(result.doi, "10.1056/nejmoa2400001");
  assert.equal(result.pmid, "40957886");
  assert.equal(result.oa, false);
  assert.equal(result.freeAccess.source, "PubMed Central");
  assert.equal(result.integrity.retracted, true);
  assert.equal(result.integrity.notices[0].source, "Retraction Watch");
  assert.equal(result.integrity.reviews.length, 1);
  assert.equal(result.metrics.top1Percent, true);
});

test("runLookupChain on unpublished preprint returns pageType preprint with published null", async () => {
  const result = await runLookupChain(
    {
      doi: "10.64898/2026.12.13.748830",
      title: "Brand New Preprint Not Published Yet",
      authors: ["Doe, Jane"],
      pageUrl: "https://www.biorxiv.org/content/10.64898/2026.12.13.748830v1",
    },
    { email: "test@example.com" },
    {
      apis: nullApis({
        lookupCrossref: async () => ({ type: "posted-content", published: [], preprints: [] }),
      }),
    }
  );

  assert.equal(result.pageType, "preprint");
  assert.equal(result.preprint, null);
  assert.equal(result.published, null);
});

test("runLookupChain switches to preprint mode when Crossref reports type posted-content on an unlisted host", async () => {
  let crossrefCalls = 0;
  const result = await runLookupChain(
    {
      doi: "10.9999/custom-preprint.42",
      title: "Custom Server Preprint",
      authors: [],
      pageUrl: "https://custom-preprint-host.example/paper/42",
    },
    { email: "test@example.com" },
    {
      apis: nullApis({
        lookupUnpaywall: async (doi) =>
          doi === "10.1000/journal.99"
            ? { oa: false, oaStatus: "closed", bestOaUrl: null, preprints: [] }
            : { oa: true, oaStatus: "green", bestOaUrl: null, preprints: [] },
        lookupCrossref: async (doi) => {
          crossrefCalls++;
          if (doi === "10.9999/custom-preprint.42") {
            return {
              type: "posted-content",
              container: "CustomRxiv",
              published: [{ doi: "10.1000/journal.99", url: "https://doi.org/10.1000/journal.99" }],
              preprints: [],
            };
          }
          return {
            type: "journal-article",
            container: "Journal of Science",
            date: "2026-05-01",
            preprints: [],
            published: [],
          };
        },
      }),
    }
  );

  assert.equal(result.pageType, "preprint");
  assert.equal(result.published.doi, "10.1000/journal.99");
  assert.equal(result.published.journal, "Journal of Science");
  assert.equal(result.published.date, "2026-05-01");
  assert.equal(result.published.oa, false);
  assert.equal(crossrefCalls, 2);
});

test("runLookupChain skips preprint lookups for non-article Crossref types like editorials", async () => {
  let biorxivCalled = false;
  let titleCalled = false;
  const result = await runLookupChain(
    {
      doi: "10.1038/d41586-026-00001-x",
      title: "Weekly Editorial Commentary Piece",
      authors: [],
      pageUrl: "https://www.nature.com/articles/d41586-026-00001-x",
    },
    { email: "test@example.com" },
    {
      apis: nullApis({
        lookupUnpaywall: async () => ({ oa: false, oaStatus: "closed", bestOaUrl: null, preprints: [] }),
        lookupCrossref: async () => ({ type: "editorial", preprints: [], published: [] }),
        lookupBiorxiv: async () => {
          biorxivCalled = true;
          return null;
        },
        lookupTitleSearch: async () => {
          titleCalled = true;
          return null;
        },
      }),
    }
  );

  assert.equal(result.pageType, "article");
  assert.equal(result.preprint, null);
  assert.equal(biorxivCalled, false);
  assert.equal(titleCalled, false);
});

test("runLookupChain on arXiv preprint merges Semantic Scholar + Hugging Face metrics", async () => {
  let crossrefPreprintCalled = false;
  let biorxivCalled = false;
  const result = await runLookupChain(
    {
      doi: "10.48550/arXiv.2401.12345",
      arxivId: "2401.12345",
      pagePublishedDoi: null,
      title: "Some arXiv Paper",
      authors: ["Author, First"],
      pageUrl: "https://arxiv.org/abs/2401.12345",
    },
    { email: "test@example.com" },
    {
      apis: nullApis({
        lookupBiorxivPublished: async () => {
          biorxivCalled = true;
          return null;
        },
        lookupCrossref: async (doi) => {
          if (doi.startsWith("10.48550/")) crossrefPreprintCalled = true;
          return null;
        },
        lookupArxivPublished: async () => ({ published: null, title: "Some arXiv Paper" }),
        lookupSemanticScholarPublished: async ({ arxivId }) => {
          assert.equal(arxivId, "2401.12345");
          return {
            metrics: { citations: 320, influentialCitations: 45 },
            published: [
              {
                doi: "10.1145/3600000.3600001",
                url: "https://doi.org/10.1145/3600000.3600001",
                journal: "ACM SIGCOMM",
                date: "2024",
                oa: false,
              },
            ],
          };
        },
        lookupHuggingFacePaper: async () => ({
          upvotes: 92,
          comments: 8,
          githubRepo: "https://github.com/org/repo",
          url: "https://huggingface.co/papers/2401.12345",
        }),
      }),
    }
  );

  assert.equal(result.pageType, "preprint");
  assert.equal(result.preprintServer, "arXiv");
  assert.equal(crossrefPreprintCalled, false);
  assert.equal(biorxivCalled, false);
  assert.equal(result.published.doi, "10.1145/3600000.3600001");
  assert.equal(result.metrics.citations, 320);
  assert.equal(result.metrics.influentialCitations, 45);
  assert.equal(result.metrics.hfUpvotes, 92);
  assert.equal(result.metrics.githubRepo, "https://github.com/org/repo");
});

test("runLookupChain enforces 7d vs 30d preprint cache TTLs and honors forceRefresh", async () => {
  const cache = makeMemoryCache();
  const tenDaysAgo = Date.now() - 10 * 24 * 60 * 60 * 1000;

  cache.store.set("v3:preprint:10.64898/2026.01.01.111111", {
    ts: tenDaysAgo,
    result: { pageType: "preprint", published: null, sources: [] },
  });
  cache.store.set("v3:preprint:10.1101/2024.04.03.588020", {
    ts: tenDaysAgo,
    result: {
      pageType: "preprint",
      published: { doi: "10.1038/s41467-025-63725-3", url: "https://doi.org/10.1038/s41467-025-63725-3" },
      sources: ["biorxiv"],
    },
  });

  // Published preprint (10 days old) -> served from cache.
  const cachedPub = await runLookupChain(
    { doi: "10.1101/2024.04.03.588020", pageUrl: "https://www.biorxiv.org/content/10.1101/2024.04.03.588020v2" },
    { email: "test@example.com" },
    { cache, apis: nullApis() }
  );
  assert.equal(cachedPub.fromCache, true);
  assert.equal(cachedPub.published.doi, "10.1038/s41467-025-63725-3");

  // forceRefresh bypasses cache even for published preprints.
  let forcedCalls = 0;
  const forced = await runLookupChain(
    { doi: "10.1101/2024.04.03.588020", pageUrl: "https://www.biorxiv.org/content/10.1101/2024.04.03.588020v2" },
    { email: "test@example.com", forceRefresh: true },
    {
      cache,
      apis: nullApis({
        lookupBiorxivPublished: async () => {
          forcedCalls++;
          return { doi: "10.1038/s41467-025-63725-3", url: "https://doi.org/10.1038/s41467-025-63725-3" };
        },
      }),
    }
  );
  assert.equal(forcedCalls, 1);
  assert.equal(forced.fromCache, undefined);

  // Unpublished preprint (10 days old) -> expires after 7 days and re-queries.
  let requeried = false;
  const refreshed = await runLookupChain(
    { doi: "10.64898/2026.01.01.111111", pageUrl: "https://www.biorxiv.org/content/10.64898/2026.01.01.111111v1" },
    { email: "test@example.com" },
    {
      cache,
      apis: nullApis({
        lookupBiorxivPublished: async () => {
          requeried = true;
          return {
            doi: "10.1038/new-pub",
            url: "https://doi.org/10.1038/new-pub",
            journal: "Nature",
            date: "2026-12-01",
          };
        },
        lookupUnpaywall: async () => ({ oa: true, oaStatus: "gold", bestOaUrl: null, preprints: [] }),
      }),
    }
  );
  assert.equal(requeried, true);
  assert.equal(refreshed.fromCache, undefined);
  assert.equal(refreshed.published.doi, "10.1038/new-pub");
});

test("runBatchLookup uses cached entries and fetches missing items in one OpenAlex batch", async () => {
  const cache = makeMemoryCache();
  await cache.set("v3:batch:doi:10.1000/cached", { oa: true, citations: 10, retracted: false });

  let batchArgs = null;
  const out = await runBatchLookup(
    [{ doi: "10.1000/cached" }, { doi: "10.1000/fresh" }, { pmid: "40957886" }],
    {},
    {
      cache,
      apis: nullApis({
        batchLookupOpenAlex: async (args) => {
          batchArgs = args;
          return new Map([
            [
              "doi:10.1000/fresh",
              {
                doi: "10.1000/fresh",
                oa: false,
                integrity: { retracted: true },
                metrics: { citations: 55 },
                preprints: [{ url: "https://arxiv.org/abs/2401.00001", server: "arXiv" }],
              },
            ],
            [
              "pmid:40957886",
              {
                pmid: "40957886",
                oa: true,
                integrity: { retracted: false },
                metrics: { citations: 120 },
                preprints: [],
              },
            ],
          ]);
        },
      }),
    }
  );

  assert.deepEqual(batchArgs, { dois: ["10.1000/fresh"], pmids: ["40957886"] });
  assert.equal(out["doi:10.1000/cached"].citations, 10);
  assert.equal(out["doi:10.1000/fresh"].retracted, true);
  assert.equal(out["doi:10.1000/fresh"].preprintServer, "arXiv");
  assert.equal(out["pmid:40957886"].citations, 120);
  assert.ok(cache.store.has("v3:batch:doi:10.1000/fresh"));
});
