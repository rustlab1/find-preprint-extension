// Semantic Scholar.
// - Forward (journal -> preprint): externalIds sometimes contains an ArXiv id
//   even when Crossref/Unpaywall don't surface it.
// - Reverse (preprint -> published): querying by ARXIV:{id} or DOI:{preprintDoi}
//   often merges the preprint with its peer-reviewed journal/conference DOI.
// Docs: https://api.semanticscholar.org/api-docs/

import { classifyHost, isPreprintDoi } from "./preprint_hosts.js";

function isValidDoi(s) {
  return /^10\.\d{4,9}\/[^\s]+$/i.test(String(s || "").trim());
}

function parseFreeAccessPdf(openAccessPdf) {
  const url = openAccessPdf?.url || null;
  if (!url || classifyHost(url)) return null;
  return {
    url,
    pdfUrl: url,
    source: "Open-access PDF",
    version: null,
    isRepository: true,
  };
}

function parseMetrics(data) {
  const citations = typeof data.citationCount === "number" ? data.citationCount : null;
  const influentialCitations =
    typeof data.influentialCitationCount === "number" ? data.influentialCitationCount : null;
  if (citations == null && influentialCitations == null) return null;
  return { citations, influentialCitations };
}

export async function lookupSemanticScholar(doi) {
  if (!doi) return null;
  const fields = "externalIds,openAccessPdf,title,citationCount,influentialCitationCount";
  const url = `https://api.semanticscholar.org/graph/v1/paper/DOI:${encodeURIComponent(doi)}?fields=${fields}`;
  let res;
  try {
    res = await fetch(url);
  } catch {
    return null;
  }
  if (!res.ok) return null;
  const data = await res.json();

  const preprints = [];
  const ids = data.externalIds || {};
  if (ids.ArXiv) {
    preprints.push({
      url: `https://arxiv.org/abs/${ids.ArXiv}`,
      pdfUrl: `https://arxiv.org/pdf/${ids.ArXiv}.pdf`,
      server: "arXiv",
      version: null,
      doi: `10.48550/arXiv.${ids.ArXiv}`,
    });
  }
  return {
    preprints,
    arxivId: ids.ArXiv || null,
    freeAccess: parseFreeAccessPdf(data.openAccessPdf),
    metrics: parseMetrics(data),
  };
}

export async function lookupSemanticScholarPublished({ doi = null, arxivId = null } = {}) {
  if (!arxivId && !doi) return null;
  const paperId = arxivId
    ? `ARXIV:${encodeURIComponent(arxivId)}`
    : `DOI:${encodeURIComponent(doi)}`;
  const fields =
    "externalIds,journal,publicationVenue,venue,year,isOpenAccess,openAccessPdf,title,citationCount,influentialCitationCount";
  const url = `https://api.semanticscholar.org/graph/v1/paper/${paperId}?fields=${fields}`;
  let res;
  try {
    res = await fetch(url);
  } catch {
    return null;
  }
  if (!res.ok) return null;
  const data = await res.json();

  const lowerInput = doi ? String(doi).trim().toLowerCase() : null;
  const extDoi = data.externalIds?.DOI ? String(data.externalIds.DOI).trim() : "";
  const published = [];

  if (isValidDoi(extDoi)) {
    const normalized = extDoi.toLowerCase();
    if (normalized !== lowerInput && !isPreprintDoi(normalized)) {
      const venueName =
        data.publicationVenue?.name ||
        data.journal?.name ||
        (data.venue && !/^arxiv/i.test(data.venue) ? data.venue : null) ||
        null;
      published.push({
        doi: normalized,
        url: `https://doi.org/${normalized}`,
        journal: venueName,
        date: data.year ? String(data.year) : null,
        oa: typeof data.isOpenAccess === "boolean" ? data.isOpenAccess : null,
      });
    }
  }

  return {
    published,
    title: data.title || null,
    freeAccess: parseFreeAccessPdf(data.openAccessPdf),
    metrics: parseMetrics(data),
  };
}
