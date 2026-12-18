// OpenAlex Works API.
// Single-entity lookups (`/works/doi:...`, `/works/pmid:...`) are free with no
// API key; an optional user API key can be configured in Settings for heavier
// list/batch usage.
// Docs: https://help.openalex.org/

import { classifyHost, classifyDoi, isPreprintDoi } from "./preprint_hosts.js";

const BASE = "https://api.openalex.org/works";
const POLITE_MAILTO = "find.the.preprint@gmail.com";

const SINGLE_SELECT = [
  "id",
  "doi",
  "ids",
  "title",
  "display_name",
  "type",
  "publication_year",
  "publication_date",
  "primary_location",
  "best_oa_location",
  "locations",
  "open_access",
  "cited_by_count",
  "citation_normalized_percentile",
  "fwci",
  "counts_by_year",
  "is_retracted",
  "authorships",
  "biblio",
  "abstract_inverted_index",
].join(",");

const BATCH_SELECT = [
  "id",
  "doi",
  "ids",
  "type",
  "primary_location",
  "best_oa_location",
  "locations",
  "open_access",
  "cited_by_count",
  "is_retracted",
].join(",");

function stripDoiUrl(raw) {
  if (!raw) return null;
  return String(raw)
    .trim()
    .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "")
    .toLowerCase();
}

function extractArxivFromId(raw) {
  if (!raw) return null;
  const s = String(raw).trim();
  const m = s.match(/arxiv\.org\/(?:abs|pdf|html)\/([^\s?#]+)/i);
  if (m) return m[1].replace(/v\d+$/i, "").replace(/\.pdf$/i, "");
  const m2 = s.match(/^10\.48550\/arxiv\.([^\s?#]+)/i);
  if (m2) return m2[1].replace(/v\d+$/i, "");
  return null;
}

export function reconstructAbstract(invertedIndex) {
  if (!invertedIndex || typeof invertedIndex !== "object") return null;
  let maxPos = -1;
  for (const positions of Object.values(invertedIndex)) {
    if (!Array.isArray(positions)) continue;
    for (const p of positions) {
      if (typeof p === "number" && p > maxPos) maxPos = p;
    }
  }
  if (maxPos < 0 || maxPos > 5000) return null;
  const words = new Array(maxPos + 1);
  for (const [word, positions] of Object.entries(invertedIndex)) {
    if (!Array.isArray(positions)) continue;
    for (const p of positions) {
      if (typeof p === "number" && p >= 0 && p <= maxPos) {
        words[p] = word;
      }
    }
  }
  const text = words.filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
  return text || null;
}

function buildAuthParams(opts = {}) {
  const params = [];
  if (opts?.openAlexApiKey && String(opts.openAlexApiKey).trim()) {
    params.push(`api_key=${encodeURIComponent(String(opts.openAlexApiKey).trim())}`);
  } else {
    const email = (opts?.email && String(opts.email).trim()) || POLITE_MAILTO;
    params.push(`mailto=${encodeURIComponent(email)}`);
  }
  return params.join("&");
}

function formatPages(biblio) {
  if (!biblio) return null;
  if (biblio.first_page && biblio.last_page && biblio.first_page !== biblio.last_page) {
    return `${biblio.first_page}-${biblio.last_page}`;
  }
  return biblio.first_page || null;
}

function labelOaVersion(version) {
  if (version === "acceptedVersion") return "Accepted manuscript";
  if (version === "publishedVersion") return "Published PDF";
  if (version === "submittedVersion") return "Submitted version";
  return null;
}

function pickFreeAccessLocation(work) {
  const candidates = [];
  if (work.best_oa_location) candidates.push(work.best_oa_location);
  for (const loc of work.locations || []) {
    if (loc && loc.is_oa) candidates.push(loc);
  }

  let bestNonPreprint = null;
  for (const loc of candidates) {
    const landing = loc.landing_page_url || null;
    const pdf = loc.pdf_url || null;
    const target = pdf || landing;
    if (!target) continue;
    // Skip preprint servers here; those are handled in `preprints`.
    if (classifyHost(landing) || classifyHost(pdf)) continue;

    const sourceName =
      loc.source?.display_name ||
      (/ncbi\.nlm\.nih\.gov\/pmc|europepmc\.org/i.test(target)
        ? "PubMed Central"
        : loc.source?.type === "repository"
          ? "Repository"
          : "Open access");

    const entry = {
      url: landing || pdf,
      pdfUrl: pdf,
      source: sourceName,
      version: labelOaVersion(loc.version),
      isRepository: loc.source?.type === "repository",
    };

    // Prefer a direct PDF or PubMed Central copy.
    if (pdf || /pubmed central/i.test(sourceName)) {
      return entry;
    }
    if (!bestNonPreprint) {
      bestNonPreprint = entry;
    }
  }
  return bestNonPreprint;
}

export function normalizeOpenAlexWork(work, inputDoi = null) {
  if (!work || !work.id) return null;
  const lowerInput = inputDoi ? stripDoiUrl(inputDoi) : null;
  const canonicalDoi = stripDoiUrl(work.doi);
  const openalexId = String(work.id).replace(/^https?:\/\/openalex\.org\//i, "");
  const pmid = work.ids?.pmid
    ? String(work.ids.pmid).replace(/^https?:\/\/pubmed\.ncbi\.nlm\.nih\.gov\//i, "").replace(/\/+$/, "")
    : null;
  const pmcid = work.ids?.pmcid
    ? String(work.ids.pmcid).replace(/^https?:\/\/(?:www\.)?ncbi\.nlm\.nih\.gov\/pmc\/articles\//i, "").replace(/\/+$/, "")
    : null;
  const arxivId = extractArxivFromId(work.ids?.arxiv) || extractArxivFromId(canonicalDoi);

  // Extract preprint locations (from locations[] and ids.arxiv).
  const preprints = [];
  const seenPreprintUrls = new Set();

  for (const loc of work.locations || []) {
    const landing = loc?.landing_page_url || loc?.pdf_url || null;
    const locDoi = stripDoiUrl(loc?.doi);
    const server = classifyHost(landing) || classifyDoi(locDoi);
    if (!server) continue;
    if (lowerInput && locDoi && locDoi === lowerInput) continue;
    const url = landing || (locDoi ? `https://doi.org/${locDoi}` : null);
    if (!url || seenPreprintUrls.has(url)) continue;
    seenPreprintUrls.add(url);
    preprints.push({
      url,
      pdfUrl: loc?.pdf_url || null,
      server,
      doi: locDoi,
      version: null,
    });
  }

  if (arxivId) {
    const arxivUrl = `https://arxiv.org/abs/${arxivId}`;
    if (!seenPreprintUrls.has(arxivUrl) && lowerInput !== `10.48550/arxiv.${arxivId.toLowerCase()}`) {
      seenPreprintUrls.add(arxivUrl);
      preprints.push({
        url: arxivUrl,
        pdfUrl: `https://arxiv.org/pdf/${arxivId}.pdf`,
        server: "arXiv",
        doi: `10.48550/arXiv.${arxivId}`,
        version: null,
      });
    }
  }

  // Detect peer-reviewed published version when OpenAlex merged a preprint DOI
  // into its published journal work.
  let published = null;
  const primaryJournal = work.primary_location?.source?.display_name || null;
  if (canonicalDoi && canonicalDoi !== lowerInput && !isPreprintDoi(canonicalDoi) && work.type !== "preprint") {
    published = {
      doi: canonicalDoi,
      url: `https://doi.org/${canonicalDoi}`,
      journal: primaryJournal,
      date: work.publication_date || (work.publication_year ? String(work.publication_year) : null),
      oa: typeof work.open_access?.is_oa === "boolean" ? work.open_access.is_oa : null,
      oaStatus: work.open_access?.oa_status || null,
      bestOaUrl: work.best_oa_location?.pdf_url || work.best_oa_location?.landing_page_url || work.open_access?.oa_url || null,
    };
  }

  const freeAccess = pickFreeAccessLocation(work);

  // Popularity / impact metrics.
  const cnp = work.citation_normalized_percentile || null;
  const countsByYear = Array.isArray(work.counts_by_year)
    ? work.counts_by_year
        .filter((r) => r && typeof r.year === "number" && typeof r.cited_by_count === "number")
        .map((r) => ({ year: r.year, count: r.cited_by_count }))
        .sort((a, b) => a.year - b.year)
        .slice(-5)
    : [];

  const metrics = {
    citations: typeof work.cited_by_count === "number" ? work.cited_by_count : null,
    percentile: cnp && typeof cnp.value === "number" ? Math.round(cnp.value * 100) : null,
    top1Percent: Boolean(cnp?.is_in_top_1_percent),
    top10Percent: Boolean(cnp?.is_in_top_10_percent),
    fwci: typeof work.fwci === "number" && Number.isFinite(work.fwci) ? Number(work.fwci.toFixed(2)) : null,
    countsByYear,
    citedByUrl: openalexId ? `https://openalex.org/works?filter=cites:${openalexId}` : null,
  };

  const authors = (work.authorships || [])
    .map((a) => a?.author?.display_name || a?.raw_author_name)
    .filter(Boolean);

  const biblio = {
    title: work.title || work.display_name || null,
    authors,
    journal: primaryJournal,
    year: work.publication_year ? String(work.publication_year) : null,
    date: work.publication_date || null,
    volume: work.biblio?.volume || null,
    issue: work.biblio?.issue || null,
    pages: formatPages(work.biblio),
    doi: canonicalDoi,
    url: work.primary_location?.landing_page_url || (canonicalDoi ? `https://doi.org/${canonicalDoi}` : null),
  };

  return {
    openalexId,
    doi: canonicalDoi,
    pmid,
    pmcid,
    arxivId,
    type: work.type || null,
    title: work.title || work.display_name || null,
    oa: Boolean(work.open_access?.is_oa),
    oaStatus: work.open_access?.oa_status || null,
    bestOaUrl:
      work.best_oa_location?.pdf_url ||
      work.best_oa_location?.landing_page_url ||
      work.open_access?.oa_url ||
      null,
    preprints,
    published,
    freeAccess,
    metrics,
    integrity: {
      retracted: Boolean(work.is_retracted),
    },
    biblio,
    abstract: reconstructAbstract(work.abstract_inverted_index),
  };
}

async function fetchJson(url) {
  let res;
  try {
    res = await fetch(url);
  } catch {
    return null;
  }
  if (!res.ok) return null;
  try {
    return await res.json();
  } catch {
    return null;
  }
}

export async function lookupOpenAlex({ doi = null, pmid = null, arxivId = null } = {}, opts = {}) {
  if (!doi && !pmid && !arxivId) return null;
  const auth = buildAuthParams(opts);

  // 1. Free singleton lookup by DOI or PMID.
  if (doi) {
    const clean = stripDoiUrl(doi);
    const url = `${BASE}/https://doi.org/${encodeURIComponent(clean)}?select=${SINGLE_SELECT}&${auth}`;
    const data = await fetchJson(url);
    if (data?.id) return normalizeOpenAlexWork(data, clean);

    // Fallback: filter=doi: also matches secondary location DOIs (e.g. a
    // preprint DOI merged into a published work).
    const filterUrl = `${BASE}?filter=doi:${encodeURIComponent(`https://doi.org/${clean}`)}&per-page=1&select=${SINGLE_SELECT}&${auth}`;
    const list = await fetchJson(filterUrl);
    if (list?.results?.[0]) return normalizeOpenAlexWork(list.results[0], clean);
  }

  if (pmid) {
    const cleanPmid = String(pmid).replace(/\D+/g, "");
    if (cleanPmid) {
      const url = `${BASE}/pmid:${cleanPmid}?select=${SINGLE_SELECT}&${auth}`;
      const data = await fetchJson(url);
      if (data?.id) return normalizeOpenAlexWork(data, doi);
    }
  }

  if (arxivId) {
    const cleanArxiv = String(arxivId).trim().replace(/v\d+$/i, "");
    const url = `${BASE}?filter=ids.arxiv:${encodeURIComponent(`https://arxiv.org/abs/${cleanArxiv}`)}&per-page=1&select=${SINGLE_SELECT}&${auth}`;
    const list = await fetchJson(url);
    if (list?.results?.[0]) return normalizeOpenAlexWork(list.results[0], doi);
  }

  return null;
}

// Batch lookup up to 50 DOIs or PMIDs in a single OpenAlex request (used for
// lightweight search-result and reference-list badges).
export async function batchLookupOpenAlex({ dois = [], pmids = [] } = {}, opts = {}) {
  const auth = buildAuthParams(opts);
  const byKey = new Map();

  const cleanDois = [...new Set(dois.map(stripDoiUrl).filter(Boolean))].slice(0, 50);
  if (cleanDois.length) {
    const filterVal = cleanDois.map((d) => `https://doi.org/${d}`).join("|");
    const url = `${BASE}?filter=doi:${encodeURIComponent(filterVal)}&per-page=50&select=${BATCH_SELECT}&${auth}`;
    const data = await fetchJson(url);
    for (const w of data?.results || []) {
      const norm = normalizeOpenAlexWork(w);
      if (!norm) continue;
      if (norm.doi) byKey.set(`doi:${norm.doi}`, norm);
      if (norm.pmid && !byKey.has(`pmid:${norm.pmid}`)) byKey.set(`pmid:${norm.pmid}`, norm);
      for (const loc of w.locations || []) {
        const ld = stripDoiUrl(loc?.doi);
        if (ld && !byKey.has(`doi:${ld}`)) {
          byKey.set(`doi:${ld}`, normalizeOpenAlexWork(w, ld));
        }
      }
    }
  }

  const cleanPmids = [...new Set(pmids.map((p) => String(p).replace(/\D+/g, "")).filter(Boolean))].slice(0, 50);
  if (cleanPmids.length) {
    const filterVal = cleanPmids.join("|");
    const url = `${BASE}?filter=pmid:${encodeURIComponent(filterVal)}&per-page=50&select=${BATCH_SELECT}&${auth}`;
    const data = await fetchJson(url);
    for (const w of data?.results || []) {
      const norm = normalizeOpenAlexWork(w);
      if (norm?.pmid) byKey.set(`pmid:${norm.pmid}`, norm);
    }
  }

  return byKey;
}

export const _internal = { stripDoiUrl, extractArxivFromId, formatPages };
