// Known preprint server domains and DOI prefixes. Used to recognize preprint
// URLs returned by Unpaywall/Crossref/etc., detect when the current page is
// itself a preprint, and label results in the UI.

export const PREPRINT_HOSTS = [
  { hostMatch: /(^|\.)biorxiv\.org$/i, name: "bioRxiv" },
  { hostMatch: /(^|\.)medrxiv\.org$/i, name: "medRxiv" },
  { hostMatch: /(^|\.)arxiv\.org$/i, name: "arXiv" },
  { hostMatch: /(^|\.)chemrxiv\.org$/i, name: "ChemRxiv" },
  { hostMatch: /(^|\.)researchsquare\.com$/i, name: "Research Square" },
  { hostMatch: /(^|\.)ssrn\.com$/i, name: "SSRN" },
  { hostMatch: /(^|\.)psyarxiv\.com$/i, name: "PsyArXiv" },
  { pathMatch: /(^|\.)osf\.io\/preprints\/psyarxiv\b/i, name: "PsyArXiv" },
  { pathMatch: /(^|\.)osf\.io\/preprints\/socarxiv\b/i, name: "SocArXiv" },
  { pathMatch: /(^|\.)osf\.io\/preprints\b/i, name: "OSF Preprints" },
  { hostMatch: /(^|\.)eartharxiv\.org$/i, name: "EarthArXiv" },
  { hostMatch: /(^|\.)ecoevorxiv\.org$/i, name: "EcoEvoRxiv" },
  { hostMatch: /(^|\.)techrxiv\.org$/i, name: "TechRxiv" },
  { hostMatch: /(^|\.)authorea\.com$/i, name: "Authorea" },
  { hostMatch: /(^|\.)preprints\.org$/i, name: "Preprints.org" },
  { pathMatch: /(^|\.)europepmc\.org\/article\/ppr\//i, name: "Europe PMC Preprint" },
];

// Preprint server DOI prefixes. Useful when the URL is a generic doi.org link
// or when classifying a DOI directly.
// Note: 10.1101/ is shared between bioRxiv/medRxiv (numeric suffixes like
// 10.1101/2024.04.03.588020 or legacy 10.1101/000026) and Cold Spring Harbor
// Laboratory Press journals (10.1101/gr.*, gad.*, lm.*, rna.*, etc.), so we
// require a digit right after 10.1101/. Since Dec 2025, openRxiv assigns
// 10.64898/ to new bioRxiv/medRxiv preprints.
export const PREPRINT_DOI_PREFIXES = [
  { prefix: "10.1101/", match: /^10\.1101\/\d/i, name: "bioRxiv/medRxiv" },
  { prefix: "10.64898/", name: "bioRxiv/medRxiv" },
  { prefix: "10.21203/", name: "Research Square" },
  { prefix: "10.26434/", name: "ChemRxiv" },
  { prefix: "10.48550/", name: "arXiv" },
  { prefix: "10.2139/", name: "SSRN" },
  { prefix: "10.31234/", name: "PsyArXiv" },
  { prefix: "10.31235/", name: "SocArXiv" },
  { prefix: "10.31223/", name: "EarthArXiv" },
  { prefix: "10.32942/", name: "EcoEvoRxiv" },
  { prefix: "10.36227/", name: "TechRxiv" },
  { prefix: "10.20944/", name: "Preprints.org" },
  { prefix: "10.31219/", name: "OSF Preprints" },
  { prefix: "10.22541/", name: "Authorea" },
];

export function classifyHost(url) {
  if (!url) return null;
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const host = parsed.hostname;
  const hostPath = `${host}${parsed.pathname}`;
  for (const h of PREPRINT_HOSTS) {
    if (h.hostMatch && h.hostMatch.test(host)) return h.name;
    if (h.pathMatch && h.pathMatch.test(hostPath)) return h.name;
  }
  // Fall back to DOI prefix when the URL is a doi.org redirect.
  if (/(^|\.)doi\.org$/i.test(host)) {
    const doi = parsed.pathname.replace(/^\/+/, "");
    return classifyDoi(doi);
  }
  return null;
}

export function classifyDoi(doi) {
  if (!doi) return null;
  const lower = String(doi).trim().toLowerCase();
  for (const p of PREPRINT_DOI_PREFIXES) {
    if (p.match) {
      if (p.match.test(lower)) return p.name;
    } else if (lower.startsWith(p.prefix)) {
      return p.name;
    }
  }
  return null;
}

export function isPreprintUrl(url) {
  return classifyHost(url) !== null;
}

export function isPreprintDoi(doi) {
  return classifyDoi(doi) !== null;
}
