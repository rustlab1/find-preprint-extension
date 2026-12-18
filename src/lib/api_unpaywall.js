// Unpaywall API: OA status + a list of OA locations (often includes the
// preprint URL directly). Free, no key, requires email param.
// Docs: https://unpaywall.org/products/api

import { classifyHost } from "./preprint_hosts.js";

export async function lookupUnpaywall(doi, email) {
  if (!doi || !email) return null;
  const url = `https://api.unpaywall.org/v2/${encodeURIComponent(doi)}?email=${encodeURIComponent(email)}`;
  let res;
  try {
    res = await fetch(url);
  } catch {
    return null;
  }
  if (!res.ok) return null;
  const data = await res.json();

  const oa = !!data.is_oa;
  const oaStatus = data.oa_status || (oa ? "oa" : "closed");

  // Pull preprint locations AND best non-preprint free full-text copy (e.g.
  // PMC, institutional repository, accepted manuscript PDF).
  const preprints = [];
  let freeAccess = null;
  const allLocs = [
    ...(data.best_oa_location ? [data.best_oa_location] : []),
    ...(data.oa_locations || []),
  ];
  const seenPreprint = new Set();

  for (const loc of allLocs) {
    if (!loc) continue;
    const landing = loc.url_for_landing_page || loc.url || null;
    const pdf = loc.url_for_pdf || null;
    const candidate = landing || pdf;
    if (!candidate) continue;
    const server = classifyHost(landing) || classifyHost(pdf);
    if (server) {
      if (seenPreprint.has(candidate)) continue;
      seenPreprint.add(candidate);
      const numericVersion = /^\d+$/.test(String(loc.version || ""))
        ? String(loc.version)
        : null;
      preprints.push({
        url: candidate,
        pdfUrl: pdf,
        server,
        version: numericVersion,
        doi: null,
      });
    } else if (!freeAccess || (!freeAccess.pdfUrl && pdf)) {
      const versionLabel =
        loc.version === "acceptedVersion"
          ? "Accepted manuscript"
          : loc.version === "publishedVersion"
            ? "Published PDF"
            : null;
      const sourceName =
        loc.repository_institution ||
        (/ncbi\.nlm\.nih\.gov\/pmc|europepmc\.org/i.test(candidate)
          ? "PubMed Central"
          : loc.host_type === "repository"
            ? "Repository"
            : "Publisher OA");
      freeAccess = {
        url: landing || pdf,
        pdfUrl: pdf,
        source: sourceName,
        version: versionLabel,
        isRepository: loc.host_type === "repository",
      };
    }
  }

  return {
    oa,
    oaStatus,
    bestOaUrl: data.best_oa_location?.url_for_pdf || data.best_oa_location?.url_for_landing_page || data.best_oa_location?.url || null,
    preprints,
    freeAccess,
  };
}
