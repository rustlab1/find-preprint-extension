// bioRxiv / medRxiv API.
// - Forward (journal -> preprint): /pubs/{server}/{publishedDoi}/na/json
// - Reverse (preprint -> published): /pubs/{server}/{preprintDoi}/na/json
//   with /details/{server}/{preprintDoi}/na/json fallback.
// Docs: https://api.biorxiv.org/

import { isPreprintDoi } from "./preprint_hosts.js";

const SERVERS = ["biorxiv", "medrxiv"];

function isValidDoi(s) {
  return /^10\.\d{4,9}\/[^\s]+$/i.test(String(s || "").trim());
}

// api.biorxiv.org routes DOIs as path segments (`/{prefix}/{suffix}/na/json`)
// and rejects an encoded slash (`%2F`), so encode each segment separately.
function encodeDoiPath(doi) {
  return String(doi || "")
    .trim()
    .split("/")
    .map(encodeURIComponent)
    .join("/");
}

function serverOrder(preferredServer) {
  if (!preferredServer) return SERVERS;
  const lower = String(preferredServer).toLowerCase();
  if (lower === "medrxiv") return ["medrxiv", "biorxiv"];
  if (lower === "biorxiv") return ["biorxiv", "medrxiv"];
  return SERVERS;
}

function serverDisplayName(server) {
  return server === "biorxiv" ? "bioRxiv" : "medRxiv";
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

async function lookupOnServer(server, publishedDoi) {
  const url = `https://api.biorxiv.org/pubs/${server}/${encodeDoiPath(publishedDoi)}/na/json`;
  const data = await fetchJson(url);
  const collection = data?.collection || [];
  if (!collection.length) return null;

  // Pick the latest entry (by preprint_date).
  collection.sort((a, b) =>
    String(b.preprint_date || "").localeCompare(String(a.preprint_date || ""))
  );
  const top = collection[0];
  const preprintDoi = top.preprint_doi || top.biorxiv_doi || null;
  if (!preprintDoi || !isValidDoi(preprintDoi)) return null;
  if (preprintDoi.toLowerCase() === String(publishedDoi).toLowerCase()) return null;

  const version = top.preprint_version ? String(top.preprint_version) : null;
  // Omit the version suffix when unknown so bioRxiv/medRxiv redirects to the
  // latest version instead of hardcoding v1.
  const versionSuffix = version ? `v${version}` : "";

  return {
    doi: String(preprintDoi).toLowerCase(),
    url: `https://www.${server}.org/content/${preprintDoi}${versionSuffix}`,
    server: serverDisplayName(server),
    version,
    date: top.preprint_date || null,
    abstract: top.preprint_abstract || null,
  };
}

export async function lookupBiorxiv(publishedDoi) {
  if (!publishedDoi) return null;
  for (const server of SERVERS) {
    const hit = await lookupOnServer(server, publishedDoi);
    if (hit) return hit;
  }
  return null;
}

async function lookupDetailsOnServer(server, preprintDoi) {
  const doiPath = encodeDoiPath(preprintDoi);
  const lowerInput = String(preprintDoi).trim().toLowerCase();
  const data = await fetchJson(`https://api.biorxiv.org/details/${server}/${doiPath}/na/json`);
  const versions = data?.collection || [];
  if (!versions.length) return null;

  versions.sort((a, b) => Number(b.version || 0) - Number(a.version || 0));
  const latest = versions[0];
  const latestVersion = Number(latest.version || versions.length) || 1;
  const pubDoi =
    latest.published && latest.published !== "NA" ? String(latest.published).trim() : "";
  const validPub =
    isValidDoi(pubDoi) && pubDoi.toLowerCase() !== lowerInput && !isPreprintDoi(pubDoi)
      ? pubDoi.toLowerCase()
      : null;

  const authors = latest.authors
    ? String(latest.authors)
        .split(";")
        .map((a) => a.trim())
        .filter(Boolean)
    : [];

  return {
    doi: lowerInput,
    server: serverDisplayName(server),
    latestVersion,
    versionCount: versions.length,
    latestVersionUrl: `https://www.${server}.org/content/${preprintDoi}v${latestVersion}`,
    latestDate: latest.date || null,
    title: latest.title || null,
    authors,
    abstract: latest.abstract || null,
    category: latest.category || null,
    license: latest.license || null,
    publishedDoi: validPub,
  };
}

export async function lookupBiorxivDetails(preprintDoi, preferredServer = null) {
  if (!preprintDoi) return null;
  for (const server of serverOrder(preferredServer)) {
    const hit = await lookupDetailsOnServer(server, preprintDoi);
    if (hit) return hit;
  }
  return null;
}

async function lookupPublishedOnServer(server, preprintDoi) {
  const doiPath = encodeDoiPath(preprintDoi);
  const lowerInput = String(preprintDoi).trim().toLowerCase();

  // 1. /pubs returns full publication metadata (journal name, published date, DOI).
  const pubsData = await fetchJson(`https://api.biorxiv.org/pubs/${server}/${doiPath}/na/json`);
  const pubs = pubsData?.collection || [];
  if (pubs.length) {
    pubs.sort((a, b) =>
      String(b.published_date || "").localeCompare(String(a.published_date || ""))
    );
    const top = pubs[0];
    const pubDoi = top.published_doi ? String(top.published_doi).trim() : "";
    if (isValidDoi(pubDoi) && pubDoi.toLowerCase() !== lowerInput && !isPreprintDoi(pubDoi)) {
      const normalized = pubDoi.toLowerCase();
      return {
        doi: normalized,
        url: `https://doi.org/${normalized}`,
        journal: top.published_journal || null,
        date: top.published_date || null,
        title: top.preprint_title || null,
        preprintAbstract: top.preprint_abstract || null,
        source: serverDisplayName(server),
      };
    }
  }

  // 2. Fallback: /details includes a `published` field (journal DOI or "NA").
  const details = await lookupDetailsOnServer(server, preprintDoi);
  if (details?.publishedDoi) {
    return {
      doi: details.publishedDoi,
      url: `https://doi.org/${details.publishedDoi}`,
      journal: null,
      date: null,
      title: details.title || null,
      preprintAbstract: details.abstract || null,
      source: details.server,
    };
  }

  return null;
}

export async function lookupBiorxivPublished(preprintDoi, preferredServer = null) {
  if (!preprintDoi) return null;
  for (const server of serverOrder(preferredServer)) {
    const hit = await lookupPublishedOnServer(server, preprintDoi);
    if (hit) return hit;
  }
  return null;
}

export const _internal = { encodeDoiPath, isValidDoi };
