// Bidirectional scholarly lookup orchestration:
//   - Journal article page -> OA status, preprint, green-OA PDF, popularity
//     metrics, integrity notices, citations, abstract comparison
//   - Preprint page -> peer-reviewed version, newer preprint version alerts,
//     popularity metrics, integrity notices, citations, abstract comparison
//   - List pages -> batched OpenAlex lookups for inline search/reference pills
//
// Separated from Chrome extension APIs in background.js so it can be unit-tested
// directly in Node.js.

import { lookupUnpaywall } from "./api_unpaywall.js";
import { lookupCrossref } from "./api_crossref.js";
import { lookupBiorxiv, lookupBiorxivPublished, lookupBiorxivDetails } from "./api_biorxiv.js";
import { lookupEuropePmc, lookupEuropePmcPublished, lookupEuropePmcByPmid } from "./api_europepmc.js";
import { lookupSemanticScholar, lookupSemanticScholarPublished } from "./api_semanticscholar.js";
import { lookupTitleSearch, lookupPublishedByTitle } from "./api_titlesearch.js";
import { lookupArxivPublished } from "./api_arxiv.js";
import { lookupOpenAlex, batchLookupOpenAlex } from "./api_openalex.js";
import { lookupHuggingFacePaper } from "./api_huggingface.js";
import { mergeMetrics, mergeIntegrity } from "./metrics.js";
import { cleanAbstractText, buildPreprintPaperTrackerUrl } from "./abstract_diff.js";
import { classifyHost, classifyDoi, isPreprintDoi } from "./preprint_hosts.js";

const CACHE_SCHEMA = "v3";
const TTL_30_DAYS = 30 * 24 * 60 * 60 * 1000;
const TTL_7_DAYS = 7 * 24 * 60 * 60 * 1000;

const DEFAULT_APIS = {
  lookupUnpaywall,
  lookupCrossref,
  lookupBiorxiv,
  lookupBiorxivPublished,
  lookupBiorxivDetails,
  lookupEuropePmc,
  lookupEuropePmcPublished,
  lookupEuropePmcByPmid,
  lookupSemanticScholar,
  lookupSemanticScholarPublished,
  lookupTitleSearch,
  lookupPublishedByTitle,
  lookupArxivPublished,
  lookupOpenAlex,
  batchLookupOpenAlex,
  lookupHuggingFacePaper,
};

export function detectPreprintContext(article, pageUrl = null) {
  const url = pageUrl || article?.pageUrl || null;
  const urlServer = classifyHost(url);
  const doiServer = classifyDoi(article?.doi);
  const isPreprint = Boolean(urlServer || doiServer || article?.arxivId);
  const preprintServer = urlServer || doiServer || (article?.arxivId ? "arXiv" : null);
  return { isPreprint, preprintServer };
}

function pickPreprint(inputDoi, ...sources) {
  const lowerInput = inputDoi ? String(inputDoi).trim().toLowerCase() : null;
  for (const list of sources) {
    if (!list || !list.length) continue;
    for (const p of list) {
      if (!p || !p.url) continue;
      if (lowerInput && p.doi && p.doi.toLowerCase() === lowerInput) continue;
      if (p.server || classifyHost(p.url)) {
        return p;
      }
    }
  }
  return null;
}

function pickFreeAccess(...candidates) {
  const valid = candidates.filter((c) => c && (c.pdfUrl || c.url));
  if (!valid.length) return null;
  // Prefer entries with a direct PDF URL, then PubMed Central / repositories.
  const withPdf = valid.find((c) => c.pdfUrl);
  if (withPdf) return withPdf;
  const repo = valid.find((c) => c.isRepository);
  return repo || valid[0];
}

function mergePublishedCandidates(candidates) {
  const valid = candidates.filter((c) => c && (c.doi || c.url));
  if (!valid.length) return null;
  const primary = { ...valid[0] };
  const primaryDoi = primary.doi ? primary.doi.toLowerCase() : null;
  for (const other of valid.slice(1)) {
    const sameWork =
      primaryDoi && other.doi && other.doi.toLowerCase() === primaryDoi;
    if (!sameWork) continue;
    if (!primary.journal && other.journal) primary.journal = other.journal;
    if (!primary.date && other.date) primary.date = other.date;
    if (primary.oa == null && other.oa != null) primary.oa = other.oa;
    if (!primary.oaStatus && other.oaStatus) primary.oaStatus = other.oaStatus;
    if (!primary.bestOaUrl && other.bestOaUrl) primary.bestOaUrl = other.bestOaUrl;
    if (!primary.abstract && other.abstract) primary.abstract = other.abstract;
    if (!primary.url && other.url) primary.url = other.url;
  }
  return primary;
}

function mergeBiblio(...sources) {
  const out = {
    title: null,
    authors: [],
    journal: null,
    year: null,
    date: null,
    volume: null,
    issue: null,
    pages: null,
    doi: null,
    url: null,
    preprintServer: null,
    isPreprint: false,
  };
  for (const s of sources) {
    if (!s) continue;
    if (!out.title && s.title) out.title = s.title;
    if (!out.authors.length && Array.isArray(s.authors) && s.authors.length) {
      out.authors = s.authors;
    }
    if (!out.journal && s.journal) out.journal = s.journal;
    if (!out.year && s.year) out.year = String(s.year);
    if (!out.date && s.date) out.date = s.date;
    if (!out.volume && s.volume) out.volume = String(s.volume);
    if (!out.issue && s.issue) out.issue = String(s.issue);
    if (!out.pages && s.pages) out.pages = String(s.pages);
    if (!out.doi && s.doi) out.doi = String(s.doi).toLowerCase();
    if (!out.url && s.url) out.url = s.url;
    if (!out.preprintServer && s.preprintServer) out.preprintServer = s.preprintServer;
    if (s.isPreprint) out.isPreprint = true;
  }
  if (!out.year && out.date) {
    const m = String(out.date).match(/\b(19|20)\d{2}\b/);
    if (m) out.year = m[0];
  }
  return out.title || out.doi ? out : null;
}

function isBiorxivFamily(preprintServer, doi) {
  if (preprintServer && /biorxiv|medrxiv/i.test(preprintServer)) return true;
  if (!doi) return false;
  return /^10\.(?:1101\/\d|64898\/)/i.test(String(doi).trim());
}

function isArxivDoi(doi) {
  return Boolean(doi && /^10\.48550\//i.test(String(doi).trim()));
}

function extractArxivIdFromPreprint(preprint) {
  if (!preprint) return null;
  if (preprint.url) {
    const m = String(preprint.url).match(/arxiv\.org\/(?:abs|pdf|html)\/([^\s?#]+)/i);
    if (m) return m[1].replace(/v\d+$/i, "").replace(/\.pdf$/i, "");
  }
  if (preprint.doi) {
    const m = String(preprint.doi).match(/^10\.48550\/arxiv\.([^\s?#]+)/i);
    if (m) return m[1].replace(/v\d+$/i, "");
  }
  return null;
}

function formatHfMetrics(hf) {
  if (!hf) return null;
  return {
    hfUpvotes: hf.upvotes,
    hfComments: hf.comments,
    hfUrl: hf.url,
    githubRepo: hf.githubRepo,
  };
}

async function runPreprintChain(
  article,
  opts,
  cache,
  apis,
  preprintServer,
  prefetched = {}
) {
  const { doi, arxivId, pagePublishedDoi, viewedVersion, title, authors } = article;
  const cacheId = (doi || (arxivId ? `arxiv:${arxivId}` : null))?.toLowerCase() || null;
  const cacheKey = cacheId ? `${CACHE_SCHEMA}:preprint:${cacheId}` : null;

  if (!opts?.forceRefresh && cacheKey && cache?.get) {
    const cached = await cache.get(cacheKey, TTL_30_DAYS);
    if (cached) {
      if (cached.published) {
        return applyViewedVersion({ ...cached, fromCache: true }, viewedVersion);
      }
      const freshUnpublished = await cache.get(cacheKey, TTL_7_DAYS);
      if (freshUnpublished) {
        return applyViewedVersion({ ...freshUnpublished, fromCache: true }, viewedVersion);
      }
    }
  }

  const result = {
    pageType: "preprint",
    preprintServer: preprintServer || "Preprint",
    doi: doi || null,
    arxivId: arxivId || null,
    title: title || null,
    oa: true,
    oaStatus: "preprint",
    bestOaUrl: null,
    preprint: null,
    published: null,
    freeAccess: null,
    metrics: null,
    integrity: {
      retracted: false,
      expressionOfConcern: false,
      correction: false,
      notices: [],
      reviews: [],
    },
    biblio: null,
    publishedBiblio: null,
    versionInfo: null,
    abstracts: null,
    trackerUrl: null,
    sources: [],
  };

  if (!doi && !arxivId && !title) {
    return result;
  }

  const pagePublished =
    pagePublishedDoi && !isPreprintDoi(pagePublishedDoi)
      ? {
          doi: pagePublishedDoi.toLowerCase(),
          url: `https://doi.org/${pagePublishedDoi.toLowerCase()}`,
          journal: null,
          date: null,
          oa: null,
        }
      : null;

  const queryBiorxiv = doi && isBiorxivFamily(preprintServer, doi);
  const queryCrossref = doi && !isArxivDoi(doi);
  const queryEuropePmc = doi && !isArxivDoi(doi);

  const [biorxivHit, biorxivDetails, cr, oaWork, ep, arxivHit, s2, hf] = await Promise.all([
    queryBiorxiv ? apis.lookupBiorxivPublished(doi, preprintServer) : Promise.resolve(null),
    queryBiorxiv ? apis.lookupBiorxivDetails(doi, preprintServer) : Promise.resolve(null),
    prefetched.cr
      ? Promise.resolve(prefetched.cr)
      : queryCrossref
        ? apis.lookupCrossref(doi)
        : Promise.resolve(null),
    prefetched.oaWork
      ? Promise.resolve(prefetched.oaWork)
      : apis.lookupOpenAlex({ doi, arxivId }, opts),
    queryEuropePmc ? apis.lookupEuropePmcPublished(doi) : Promise.resolve(null),
    arxivId ? apis.lookupArxivPublished(arxivId) : Promise.resolve(null),
    arxivId || doi ? apis.lookupSemanticScholarPublished({ doi, arxivId }) : Promise.resolve(null),
    arxivId ? apis.lookupHuggingFacePaper(arxivId) : Promise.resolve(null),
  ]);

  if (biorxivHit || biorxivDetails) result.sources.push("biorxiv");
  if (cr) result.sources.push("crossref");
  if (oaWork) result.sources.push("openalex");
  if (ep) result.sources.push("europepmc");
  if (arxivHit) result.sources.push("arxiv");
  if (s2) result.sources.push("semanticscholar");
  if (hf) result.sources.push("huggingface");

  if (!result.title) {
    result.title =
      biorxivDetails?.title ||
      biorxivHit?.title ||
      cr?.title ||
      oaWork?.title ||
      arxivHit?.title ||
      ep?.title ||
      s2?.title ||
      null;
  }

  // Version awareness for bioRxiv/medRxiv and arXiv preprints.
  if (biorxivDetails?.latestVersion) {
    result.versionInfo = {
      viewedVersion: viewedVersion || null,
      latestVersion: biorxivDetails.latestVersion,
      versionCount: biorxivDetails.versionCount || biorxivDetails.latestVersion,
      latestUrl: biorxivDetails.latestVersionUrl,
      latestDate: biorxivDetails.latestDate || null,
      hasNewer: Boolean(viewedVersion && biorxivDetails.latestVersion > viewedVersion),
    };
  } else if (arxivHit?.latestVersion) {
    result.versionInfo = {
      viewedVersion: viewedVersion || null,
      latestVersion: arxivHit.latestVersion,
      versionCount: arxivHit.latestVersion,
      latestUrl: arxivHit.latestVersionUrl,
      latestDate: arxivHit.date || null,
      hasNewer: Boolean(viewedVersion && arxivHit.latestVersion > viewedVersion),
    };
  }

  // Pick peer-reviewed published match in order of authority.
  const detailsPublished = biorxivDetails?.publishedDoi
    ? {
        doi: biorxivDetails.publishedDoi,
        url: `https://doi.org/${biorxivDetails.publishedDoi}`,
        journal: null,
        date: null,
      }
    : null;

  result.published = mergePublishedCandidates([
    pagePublished,
    biorxivHit,
    detailsPublished,
    ...(cr?.published || []),
    arxivHit?.published || null,
    ...(ep?.published || []),
    oaWork?.published || null,
    ...(s2?.published || []),
  ]);

  // Last resort: Crossref journal-article title + author fuzzy match.
  if (!result.published && (result.title || title)) {
    const t = result.title || title;
    const a = (authors && authors[0]) || biorxivDetails?.authors?.[0] || arxivHit?.authors?.[0] || null;
    const ts = await apis.lookupPublishedByTitle(t, a, doi);
    if (ts) {
      result.published = ts;
      result.sources.push("titlesearch");
    }
  }

  // Enrich the published version with Crossref (journal, biblio, retraction),
  // OpenAlex (citations, percentiles, FWCI, sparkline, abstract, retraction),
  // and Unpaywall (OA status, free PDF).
  let pubCr = null;
  let pubOa = null;
  let pubUp = null;
  if (result.published?.doi) {
    const pubDoi = result.published.doi;
    const oaAlreadyPublished = oaWork?.doi && oaWork.doi.toLowerCase() === pubDoi.toLowerCase();
    const [fetchedCr, fetchedOa, fetchedUp] = await Promise.all([
      apis.lookupCrossref(pubDoi),
      oaAlreadyPublished ? Promise.resolve(oaWork) : apis.lookupOpenAlex({ doi: pubDoi }, opts),
      opts?.email ? apis.lookupUnpaywall(pubDoi, opts.email) : Promise.resolve(null),
    ]);
    pubCr = fetchedCr;
    pubOa = fetchedOa;
    pubUp = fetchedUp;

    if (pubCr) {
      if (!result.published.journal && pubCr.container) result.published.journal = pubCr.container;
      if (!result.published.date && pubCr.date) result.published.date = pubCr.date;
      if (!result.sources.includes("crossref")) result.sources.push("crossref");
    }
    if (pubOa) {
      if (!result.published.journal && pubOa.biblio?.journal) {
        result.published.journal = pubOa.biblio.journal;
      }
      if (!result.published.date && pubOa.biblio?.date) {
        result.published.date = pubOa.biblio.date;
      }
      if (result.published.oa == null) {
        result.published.oa = pubOa.oa;
        result.published.oaStatus = pubOa.oaStatus;
      }
      if (!result.published.bestOaUrl && pubOa.bestOaUrl) {
        result.published.bestOaUrl = pubOa.bestOaUrl;
      }
      if (!result.sources.includes("openalex")) result.sources.push("openalex");
    }
    if (pubUp) {
      result.published.oa = pubUp.oa;
      result.published.oaStatus = pubUp.oaStatus;
      if (pubUp.bestOaUrl) result.published.bestOaUrl = pubUp.bestOaUrl;
      if (!result.sources.includes("unpaywall")) result.sources.push("unpaywall");
    }
  }

  result.freeAccess = pickFreeAccess(pubOa?.freeAccess, pubUp?.freeAccess, oaWork?.freeAccess, s2?.freeAccess);

  // Merge popularity metrics (prefer published work's metrics when published,
  // falling back to preprint metrics + Hugging Face community signals).
  const epPubMetrics = ep?.published?.[0]?.metrics || null;
  result.metrics = mergeMetrics(
    pubOa?.metrics,
    oaWork?.metrics,
    s2?.metrics,
    pubCr?.metrics,
    epPubMetrics,
    cr?.metrics,
    ep?.metrics,
    formatHfMetrics(hf)
  );

  // Merge integrity notices & open peer reviews from both preprint and published records.
  const epPubIntegrity = ep?.published?.[0]?.integrity || null;
  result.integrity = mergeIntegrity(
    pubCr?.integrity,
    pubOa?.integrity,
    epPubIntegrity,
    cr?.integrity,
    oaWork?.integrity,
    ep?.integrity
  );

  // Build citation records for both the preprint and (when published) the
  // peer-reviewed version so users can copy the published citation by default.
  result.biblio = mergeBiblio(
    {
      title: result.title,
      authors: authors || [],
      doi,
      url: article.pageUrl || (doi ? `https://doi.org/${doi}` : null),
      preprintServer: result.preprintServer,
      isPreprint: true,
    },
    biorxivDetails
      ? {
          title: biorxivDetails.title,
          authors: biorxivDetails.authors,
          date: biorxivDetails.latestDate,
          preprintServer: biorxivDetails.server,
          isPreprint: true,
        }
      : null,
    arxivHit
      ? {
          title: arxivHit.title,
          authors: arxivHit.authors,
          date: arxivHit.date,
          preprintServer: "arXiv",
          isPreprint: true,
        }
      : null,
    cr?.biblio ? { ...cr.biblio, isPreprint: true, preprintServer: result.preprintServer } : null
  );

  if (result.published) {
    result.publishedBiblio = mergeBiblio(
      pubCr?.biblio,
      pubOa?.biblio,
      {
        title: result.title,
        authors: result.biblio?.authors || authors || [],
        journal: result.published.journal,
        date: result.published.date,
        doi: result.published.doi,
        url: result.published.url,
        isPreprint: false,
      }
    );
  }

  // Pair preprint & published abstracts for live diffing when both are available.
  const preAbs = cleanAbstractText(
    biorxivDetails?.abstract ||
      biorxivHit?.preprintAbstract ||
      arxivHit?.abstract ||
      ep?.abstract ||
      cr?.abstract
  );
  const pubAbs = cleanAbstractText(
    pubOa?.abstract ||
      ep?.published?.[0]?.abstract ||
      pubCr?.abstract
  );
  if (preAbs && pubAbs) {
    result.abstracts = { preprint: preAbs, published: pubAbs };
  }

  // PreprintPaperTracker deep-link for bioRxiv-matched pairs.
  if (result.published && isBiorxivFamily(result.preprintServer, doi)) {
    result.trackerUrl = buildPreprintPaperTrackerUrl(doi, result.published.doi);
  }

  if (cacheKey && cache?.set) {
    await cache.set(cacheKey, result);
  }
  return result;
}

function applyViewedVersion(result, viewedVersion) {
  if (!viewedVersion || !result?.versionInfo?.latestVersion) return result;
  return {
    ...result,
    versionInfo: {
      ...result.versionInfo,
      viewedVersion,
      hasNewer: result.versionInfo.latestVersion > viewedVersion,
    },
  };
}

export async function runLookupChain(article, opts = {}, deps = {}) {
  const apis = { ...DEFAULT_APIS, ...(deps.apis || {}) };
  const cache = deps.cache || null;
  const pageUrl = deps.pageUrl || article?.pageUrl || null;

  if (!article || (!article.doi && !article.arxivId && !article.pmid && !article.title)) {
    return {
      pageType: "article",
      doi: null,
      title: null,
      oa: false,
      oaStatus: "unknown",
      bestOaUrl: null,
      preprint: null,
      published: null,
      freeAccess: null,
      metrics: null,
      integrity: { retracted: false, expressionOfConcern: false, correction: false, notices: [], reviews: [] },
      biblio: null,
      sources: [],
    };
  }

  // Resolve PubMed PMID -> DOI before routing when the page only exposed a PMID.
  let workingArticle = { ...article };
  let prefetchedOa = null;
  let prefetchedPmidEpmc = null;
  if (!workingArticle.doi && !workingArticle.arxivId && workingArticle.pmid) {
    const [oaByPmid, epByPmid] = await Promise.all([
      apis.lookupOpenAlex({ pmid: workingArticle.pmid }, opts),
      apis.lookupEuropePmcByPmid(workingArticle.pmid),
    ]);
    prefetchedOa = oaByPmid;
    prefetchedPmidEpmc = epByPmid;
    const resolvedDoi = oaByPmid?.doi || epByPmid?.doi || null;
    if (resolvedDoi) workingArticle.doi = resolvedDoi;
    if (!workingArticle.title) {
      workingArticle.title = oaByPmid?.title || epByPmid?.title || null;
    }
    if (!workingArticle.authors?.length && epByPmid?.authors?.length) {
      workingArticle.authors = epByPmid.authors;
    }
  }

  // Route preprint pages directly to the preprint -> peer-reviewed lookup chain.
  const ctx = detectPreprintContext(workingArticle, pageUrl);
  if (ctx.isPreprint) {
    return runPreprintChain(workingArticle, opts, cache, apis, ctx.preprintServer, {
      oaWork: prefetchedOa,
    });
  }

  const { doi, title, authors, pmid } = workingArticle;
  const cacheId = (doi || (pmid ? `pmid:${pmid}` : null))?.toLowerCase() || null;
  const cacheKey = cacheId ? `${CACHE_SCHEMA}:article:${cacheId}` : null;

  if (!opts?.forceRefresh && cacheKey && cache?.get) {
    const cached = await cache.get(cacheKey, TTL_30_DAYS);
    if (cached) return { ...cached, fromCache: true };
  }

  const result = {
    pageType: "article",
    doi: doi || null,
    pmid: pmid || null,
    title: title || null,
    oa: false,
    oaStatus: "unknown",
    bestOaUrl: null,
    preprint: null,
    published: null,
    freeAccess: null,
    metrics: null,
    integrity: {
      retracted: false,
      expressionOfConcern: false,
      correction: false,
      notices: [],
      reviews: [],
    },
    biblio: null,
    abstracts: null,
    trackerUrl: null,
    sources: [],
  };

  // Stage 1: Unpaywall + Crossref + OpenAlex in parallel.
  const [up, cr, oaWork] = await Promise.all([
    doi ? apis.lookupUnpaywall(doi, opts?.email) : Promise.resolve(null),
    doi ? apis.lookupCrossref(doi) : Promise.resolve(null),
    prefetchedOa
      ? Promise.resolve(prefetchedOa)
      : doi || pmid
        ? apis.lookupOpenAlex({ doi, pmid }, opts)
        : Promise.resolve(null),
  ]);

  // If Crossref reports `posted-content`, hand off seamlessly to the preprint flow.
  if (cr?.type === "posted-content") {
    return runPreprintChain(workingArticle, opts, cache, apis, cr.container || "Preprint", {
      cr,
      oaWork,
    });
  }

  let unpaywallPreprints = [];
  if (up) {
    result.oa = up.oa;
    result.oaStatus = up.oaStatus;
    result.bestOaUrl = up.bestOaUrl;
    unpaywallPreprints = up.preprints || [];
    result.sources.push("unpaywall");
  }

  let openAlexPreprints = [];
  if (oaWork) {
    result.sources.push("openalex");
    openAlexPreprints = oaWork.preprints || [];
    if (!result.oa && oaWork.oa) {
      result.oa = true;
      result.oaStatus = oaWork.oaStatus || "oa";
    }
    if (!result.bestOaUrl && oaWork.bestOaUrl) {
      result.bestOaUrl = oaWork.bestOaUrl;
    }
    if (!result.title && oaWork.title) result.title = oaWork.title;
  }

  let crossrefPreprints = [];
  let skipPreprintSearch = false;
  if (cr) {
    result.sources.push("crossref");
    if (!result.title && cr.title) result.title = cr.title;
    // Skip preprint search for non-articles (editorials, news, corrections).
    if (cr.type && !/article|chapter|paper|proceedings/i.test(cr.type)) {
      skipPreprintSearch = true;
    } else {
      crossrefPreprints = cr.preprints || [];
    }
  }

  let biorxivPreprint = null;
  let ep = null;
  let s2 = null;

  if (!skipPreprintSearch && doi) {
    // Stage 2: bioRxiv/medRxiv, Europe PMC, and Semantic Scholar in parallel.
    const [bx, epRes, s2Res] = await Promise.all([
      apis.lookupBiorxiv(doi),
      apis.lookupEuropePmc(doi),
      apis.lookupSemanticScholar(doi),
    ]);
    if (bx) {
      biorxivPreprint = bx;
      result.sources.push("biorxiv");
    }
    if (epRes) {
      ep = epRes;
      result.sources.push("europepmc");
    }
    if (s2Res) {
      s2 = s2Res;
      result.sources.push("semanticscholar");
    }
  } else if (prefetchedPmidEpmc) {
    result.sources.push("europepmc");
  }

  if (!skipPreprintSearch) {
    // Pick best preprint in order of trust.
    result.preprint = pickPreprint(
      doi,
      biorxivPreprint ? [biorxivPreprint] : [],
      crossrefPreprints,
      openAlexPreprints,
      unpaywallPreprints,
      ep?.preprints || [],
      s2?.preprints || []
    );

    // Stage 3: Last resort — Crossref posted-content title fuzzy search.
    if (!result.preprint && (result.title || title)) {
      const t = result.title || title;
      const a = (authors && authors[0]) || cr?.authors?.[0] || oaWork?.biblio?.authors?.[0] || null;
      const ts = await apis.lookupTitleSearch(t, a);
      if (ts) {
        result.preprint = ts;
        result.sources.push("titlesearch");
      }
    }
  }

  // Optional enrichments when an arXiv ID or bioRxiv preprint was found:
  //   - Hugging Face Papers popularity for arXiv-backed papers
  //   - bioRxiv preprint abstract (when preprint came from Crossref/OpenAlex)
  const linkedArxivId =
    oaWork?.arxivId || s2?.arxivId || extractArxivIdFromPreprint(result.preprint);
  const needsBiorxivAbstract =
    result.preprint &&
    !result.preprint.abstract &&
    result.preprint.doi &&
    isBiorxivFamily(result.preprint.server, result.preprint.doi);

  const [hf, bxPreDetails] = await Promise.all([
    linkedArxivId ? apis.lookupHuggingFacePaper(linkedArxivId) : Promise.resolve(null),
    needsBiorxivAbstract
      ? apis.lookupBiorxivDetails(result.preprint.doi, result.preprint.server)
      : Promise.resolve(null),
  ]);
  if (hf) result.sources.push("huggingface");
  if (bxPreDetails && !result.sources.includes("biorxiv")) result.sources.push("biorxiv");

  // Best non-preprint free full-text route (PMC, repository PDF, etc.).
  result.freeAccess = pickFreeAccess(
    oaWork?.freeAccess,
    up?.freeAccess,
    ep?.freeAccess,
    prefetchedPmidEpmc?.freeAccess,
    s2?.freeAccess
  );

  // Popularity / impact metrics.
  result.metrics = mergeMetrics(
    oaWork?.metrics,
    s2?.metrics,
    cr?.metrics,
    ep?.metrics,
    prefetchedPmidEpmc?.metrics,
    formatHfMetrics(hf)
  );

  // Retraction / correction / open peer-review signals.
  result.integrity = mergeIntegrity(
    cr?.integrity,
    oaWork?.integrity,
    ep?.integrity,
    prefetchedPmidEpmc?.integrity
  );

  // Citation record.
  result.biblio = mergeBiblio(cr?.biblio, oaWork?.biblio, {
    title: result.title,
    authors: authors || [],
    journal: prefetchedPmidEpmc?.journal || null,
    date: prefetchedPmidEpmc?.date || null,
    doi,
    url: pageUrl || (doi ? `https://doi.org/${doi}` : null),
    isPreprint: false,
  });

  // Live abstract diff when both preprint & published abstracts are available.
  const preAbs = cleanAbstractText(
    result.preprint?.abstract || bxPreDetails?.abstract || null
  );
  const pubAbs = cleanAbstractText(
    oaWork?.abstract || ep?.abstract || prefetchedPmidEpmc?.abstract || cr?.abstract
  );
  if (preAbs && pubAbs) {
    result.abstracts = { preprint: preAbs, published: pubAbs };
  }

  // PreprintPaperTracker deep-link for bioRxiv-matched articles.
  if (result.preprint && isBiorxivFamily(result.preprint.server, result.preprint.doi)) {
    result.trackerUrl = buildPreprintPaperTrackerUrl(result.preprint.doi, doi);
  }

  if (cacheKey && cache?.set) {
    await cache.set(cacheKey, result);
  }
  return result;
}

// Lightweight batch lookup for PubMed / Google Scholar / reference-list pills.
export async function runBatchLookup(items = [], opts = {}, deps = {}) {
  const apis = { ...DEFAULT_APIS, ...(deps.apis || {}) };
  const cache = deps.cache || null;

  const out = {};
  const missingDois = [];
  const missingPmids = [];

  for (const item of items) {
    const key = item.doi
      ? `doi:${String(item.doi).trim().toLowerCase()}`
      : item.pmid
        ? `pmid:${String(item.pmid).replace(/\D+/g, "")}`
        : null;
    if (!key) continue;

    if (cache?.get) {
      const cached = await cache.get(`${CACHE_SCHEMA}:batch:${key}`, TTL_7_DAYS);
      if (cached) {
        out[key] = cached;
        continue;
      }
    }
    if (key.startsWith("doi:")) missingDois.push(key.slice(4));
    else if (key.startsWith("pmid:")) missingPmids.push(key.slice(5));
  }

  if (missingDois.length || missingPmids.length) {
    const fetched = await apis.batchLookupOpenAlex(
      { dois: missingDois, pmids: missingPmids },
      opts
    );
    for (const [key, work] of fetched.entries()) {
      const summary = {
        doi: work.doi || null,
        pmid: work.pmid || null,
        oa: Boolean(work.oa),
        retracted: Boolean(work.integrity?.retracted),
        citations: work.metrics?.citations ?? null,
        preprintUrl: work.preprints?.[0]?.url || null,
        preprintServer: work.preprints?.[0]?.server || null,
        freePdfUrl: work.freeAccess?.pdfUrl || work.freeAccess?.url || null,
        freeSource: work.freeAccess?.source || null,
        publishedUrl: work.published?.url || null,
        publishedJournal: work.published?.journal || null,
      };
      out[key] = summary;
      if (cache?.set) {
        await cache.set(`${CACHE_SCHEMA}:batch:${key}`, summary);
      }
    }
  }

  return out;
}
