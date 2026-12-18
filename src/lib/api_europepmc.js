// Europe PMC.
// - Forward (journal -> preprint): `fullTextUrlList` may point at a preprint
//   server, and `commentCorrectionList` may link to a preprint via Europe PMC's
//   internal `PPR` id space (resolved via EXT_ID + SRC search).
// - Reverse (preprint -> published): `PPR` records carry `commentCorrectionList`
//   entries with type `"Preprint of"` pointing to the peer-reviewed record
//   (usually `source: "MED"`, resolved via EXT_ID + SRC to get DOI, journal,
//   date, and OA status).
// Docs: https://europepmc.org/RestfulWebService

import { classifyHost, isPreprintDoi } from "./preprint_hosts.js";

const SEARCH_URL = "https://www.ebi.ac.uk/europepmc/webservices/rest/search";
const DOI_INLINE_REGEX = /\b10\.\d{4,9}\/[-._;()/:A-Z0-9]+/i;

function isValidDoi(s) {
  return /^10\.\d{4,9}\/[^\s]+$/i.test(String(s || "").trim());
}

// Resolve a Europe PMC internal id (source + id, e.g. PPR + 1023627 or
// MED + 40957886) to its full record.
async function fetchByExtId(source, id) {
  const q = encodeURIComponent(`EXT_ID:${id} AND SRC:${source}`);
  const url = `${SEARCH_URL}?query=${q}&format=json&resultType=core`;
  let res;
  try {
    res = await fetch(url);
  } catch {
    return null;
  }
  if (!res.ok) return null;
  const data = await res.json();
  return data.resultList?.result?.[0] || null;
}

function findPreprintUrlInRecord(record) {
  const urls = record?.fullTextUrlList?.fullTextUrl || [];
  for (const u of urls) {
    const candidate = u.url || "";
    const server = classifyHost(candidate);
    if (server) return { url: candidate, server };
  }
  return null;
}

function findFreeAccessInRecord(record) {
  const urls = record?.fullTextUrlList?.fullTextUrl || [];
  let best = null;
  for (const u of urls) {
    const candidate = u.url || "";
    if (!candidate) continue;
    if (classifyHost(candidate)) continue;
    const isFree =
      u.availabilityCode === "OA" ||
      u.availabilityCode === "F" ||
      /open access|free/i.test(u.availability || "");
    if (!isFree) continue;
    const isPdf = /pdf/i.test(u.documentStyle || "") || /\.pdf(?:$|\?)/i.test(candidate);
    const isPmc = /europepmc\.org|ncbi\.nlm\.nih\.gov\/pmc/i.test(candidate);
    const entry = {
      url: candidate,
      pdfUrl: isPdf ? candidate : null,
      source: isPmc ? "Europe PMC / PMC" : u.site || "Free full text",
      version: null,
      isRepository: isPmc,
    };
    if (isPdf) return entry;
    if (!best || isPmc) best = entry;
  }
  if (!best && record?.pmcid) {
    return {
      url: `https://europepmc.org/article/PMC/${record.pmcid}`,
      pdfUrl: null,
      source: "Europe PMC",
      version: null,
      isRepository: true,
    };
  }
  return best;
}

function parseIntegrityFromRecord(record) {
  const notices = [];
  let retracted = false;
  let expressionOfConcern = false;
  let correction = false;

  const ccl = record?.commentCorrectionList?.commentCorrection || [];
  for (const c of ccl) {
    const type = String(c.type || "").trim();
    const compact = type.toLowerCase().replace(/\s+/g, "");
    let kind = null;
    if (/^retract(?:ion|ed).*in$|^retractedandrepublishedin$/.test(compact)) {
      kind = "retraction";
    } else if (/^expressionofconcernin$/.test(compact)) {
      kind = "expression-of-concern";
    } else if (/^(?:erratum|corrigendum)in$/.test(compact)) {
      kind = "correction";
    }
    if (!kind) continue;

    if (kind === "retraction") retracted = true;
    if (kind === "expression-of-concern") expressionOfConcern = true;
    if (kind === "correction") correction = true;

    let noticeDoi = null;
    if (c.id && isValidDoi(c.id)) {
      noticeDoi = String(c.id).trim().toLowerCase();
    } else if (c.reference) {
      const m = String(c.reference).match(DOI_INLINE_REGEX);
      if (m) noticeDoi = m[0].replace(/[.,;)\]]+$/, "").toLowerCase();
    }
    const noticeUrl = noticeDoi
      ? `https://doi.org/${noticeDoi}`
      : c.source && c.id
        ? `https://europepmc.org/article/${c.source}/${c.id}`
        : null;

    notices.push({
      kind,
      label: type,
      doi: noticeDoi,
      url: noticeUrl,
      date: null,
      source: "Europe PMC",
    });
  }

  return { retracted, expressionOfConcern, correction, notices, reviews: [] };
}

export async function lookupEuropePmcByPmid(pmid) {
  const cleanPmid = String(pmid || "").replace(/\D+/g, "");
  if (!cleanPmid) return null;
  const record = await fetchByExtId("MED", cleanPmid);
  if (!record) return null;
  const doi = record.doi && isValidDoi(record.doi) ? record.doi.trim().toLowerCase() : null;
  return {
    doi,
    pmid: cleanPmid,
    pmcid: record.pmcid || null,
    title: record.title || null,
    authors: (record.authorList?.author || [])
      .map((a) => a.fullName || [a.firstName, a.lastName].filter(Boolean).join(" "))
      .filter(Boolean),
    journal: record.journalInfo?.journal?.title || record.journalTitle || null,
    date: record.firstPublicationDate || (record.pubYear ? String(record.pubYear) : null),
    abstract: record.abstractText || null,
    freeAccess: findFreeAccessInRecord(record),
    metrics: {
      citations: typeof record.citedByCount === "number" ? record.citedByCount : null,
    },
    integrity: parseIntegrityFromRecord(record),
  };
}

export async function lookupEuropePmc(doi) {
  if (!doi) return null;
  const lowerInput = String(doi).trim().toLowerCase();
  const q = encodeURIComponent(`DOI:${doi}`);
  const url = `${SEARCH_URL}?query=${q}&format=json&resultType=core`;
  let res;
  try {
    res = await fetch(url);
  } catch {
    return null;
  }
  if (!res.ok) return null;
  const data = await res.json();
  const hit = data.resultList?.result?.[0];
  if (!hit) return null;

  const preprints = [];

  // 1. Direct preprint URLs in the published record's fullTextUrlList.
  const direct = findPreprintUrlInRecord(hit);
  if (direct) {
    preprints.push({ ...direct, version: null, doi: null });
  }

  // 2. commentCorrection entries flagged as preprint relations.
  const ccl = hit.commentCorrectionList?.commentCorrection || [];
  for (const c of ccl) {
    if (!/preprint/i.test(c.type || "")) continue;
    // Skip reverse links ("Preprint of" points from a preprint to a journal).
    if (/^preprint\s+of$/i.test(c.type || "")) continue;
    if (!c.id) continue;

    // Case A: id is already a real DOI.
    if (isValidDoi(c.id)) {
      const id = String(c.id).trim().toLowerCase();
      if (id === lowerInput) continue;
      const u = `https://doi.org/${id}`;
      preprints.push({
        url: u,
        server: classifyHost(u) || "preprint",
        version: null,
        doi: id,
      });
      continue;
    }

    // Case B: id is an Europe PMC internal ID (e.g. PPR1023627). Resolve it.
    const source = c.source || "PPR";
    // EXT_ID matches the full id with source prefix included in the API.
    const record = await fetchByExtId(source, c.id);
    if (!record) continue;

    const recordDoi = record.doi && isValidDoi(record.doi) ? record.doi.toLowerCase() : null;
    if (recordDoi && recordDoi === lowerInput) continue;
    const found = findPreprintUrlInRecord(record);

    if (found) {
      preprints.push({
        url: found.url,
        server: found.server,
        version: null,
        doi: recordDoi,
        abstract: record.abstractText || null,
      });
    } else if (recordDoi) {
      const u = `https://doi.org/${recordDoi}`;
      preprints.push({
        url: u,
        server: classifyHost(u) || "preprint",
        version: null,
        doi: recordDoi,
        abstract: record.abstractText || null,
      });
    }
    // If neither a preprint URL nor a real DOI is available, drop it. We'd
    // rather show "no preprint found" than an invalid link.
  }

  return {
    preprints,
    freeAccess: findFreeAccessInRecord(hit),
    abstract: hit.abstractText || null,
    metrics: {
      citations: typeof hit.citedByCount === "number" ? hit.citedByCount : null,
    },
    integrity: parseIntegrityFromRecord(hit),
  };
}

export async function lookupEuropePmcPublished(preprintDoi) {
  if (!preprintDoi) return null;
  const lowerInput = String(preprintDoi).trim().toLowerCase();
  const q = encodeURIComponent(`DOI:${preprintDoi}`);
  const url = `${SEARCH_URL}?query=${q}&format=json&resultType=core`;
  let res;
  try {
    res = await fetch(url);
  } catch {
    return null;
  }
  if (!res.ok) return null;
  const data = await res.json();
  const results = data.resultList?.result || [];
  if (!results.length) return null;

  // Prefer the PPR record when multiple records share the query.
  const hit = results.find((r) => r.source === "PPR") || results[0];
  const published = [];

  const ccl = hit.commentCorrectionList?.commentCorrection || [];
  for (const c of ccl) {
    if (!/^preprint\s+of$/i.test(String(c.type || "").trim())) continue;

    // Case A: commentCorrection id is directly a non-preprint DOI.
    if (c.id && isValidDoi(c.id)) {
      const id = String(c.id).trim().toLowerCase();
      if (id !== lowerInput && !isPreprintDoi(id)) {
        published.push({
          doi: id,
          url: `https://doi.org/${id}`,
          journal: null,
          date: null,
          oa: null,
        });
      }
      continue;
    }

    // Case B: Europe PMC internal ID (e.g. source: "MED", id: "40957886").
    if (c.id && c.source && c.source !== "PPR") {
      const record = await fetchByExtId(c.source, c.id);
      if (record) {
        const recordDoi =
          record.doi && isValidDoi(record.doi) ? record.doi.trim().toLowerCase() : null;
        if (recordDoi && recordDoi !== lowerInput && !isPreprintDoi(recordDoi)) {
          published.push({
            doi: recordDoi,
            url: `https://doi.org/${recordDoi}`,
            journal: record.journalInfo?.journal?.title || record.journalTitle || null,
            date: record.firstPublicationDate || (record.pubYear ? String(record.pubYear) : null),
            oa: record.isOpenAccess === "Y" ? true : null,
            title: record.title || null,
            abstract: record.abstractText || null,
            integrity: parseIntegrityFromRecord(record),
            metrics: {
              citations: typeof record.citedByCount === "number" ? record.citedByCount : null,
            },
          });
          continue;
        }
        // Fallback to Europe PMC article page when the published record has no DOI.
        if (!recordDoi && record.id && record.source) {
          published.push({
            doi: null,
            url: `https://europepmc.org/article/${record.source}/${record.id}`,
            journal: record.journalInfo?.journal?.title || record.journalTitle || null,
            date: record.firstPublicationDate || (record.pubYear ? String(record.pubYear) : null),
            oa: record.isOpenAccess === "Y" ? true : null,
            title: record.title || null,
            abstract: record.abstractText || null,
            integrity: parseIntegrityFromRecord(record),
          });
          continue;
        }
      }
    }

    // Case C: DOI embedded inside c.reference when id is absent.
    if (c.reference) {
      const m = String(c.reference).match(DOI_INLINE_REGEX);
      if (m) {
        const id = m[0].replace(/[.,;)\]]+$/, "").toLowerCase();
        if (id !== lowerInput && !isPreprintDoi(id)) {
          published.push({
            doi: id,
            url: `https://doi.org/${id}`,
            journal: null,
            date: null,
            oa: null,
          });
        }
      }
    }
  }

  return {
    published,
    title: hit.title || null,
    abstract: hit.abstractText || null,
    metrics: {
      citations: typeof hit.citedByCount === "number" ? hit.citedByCount : null,
    },
    integrity: parseIntegrityFromRecord(hit),
  };
}

export const _internal = { isValidDoi, parseIntegrityFromRecord, findFreeAccessInRecord };
