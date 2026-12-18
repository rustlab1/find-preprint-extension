// Last-resort title-search fallback via Crossref bibliographic search.
// - Forward (`lookupTitleSearch`): `filter=type:posted-content` (finds preprint).
// - Reverse (`lookupPublishedByTitle`): `filter=type:journal-article` (finds
//   peer-reviewed published version when DOI relations aren't deposited yet).
// Marked as "likely match" in UI.

import { classifyHost, isPreprintDoi } from "./preprint_hosts.js";

const POLITE_MAILTO = "find.the.preprint@gmail.com";

function normalize(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Token-based Jaccard. Cheap, good enough for "is this the same title".
function similarity(a, b) {
  const A = new Set(normalize(a).split(" ").filter(Boolean));
  const B = new Set(normalize(b).split(" ").filter(Boolean));
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const t of A) if (B.has(t)) inter++;
  return inter / (A.size + B.size - inter);
}

function extractSurname(author) {
  const raw = String(author || "").trim();
  if (!raw) return null;
  // Handle "Last, First" vs "First Last".
  const part = raw.includes(",") ? raw.split(",")[0] : raw.split(/\s+/).pop();
  const norm = normalize(part);
  return norm.length >= 2 ? norm : null;
}

function authorMatches(firstAuthor, crossrefAuthors) {
  if (!firstAuthor || !Array.isArray(crossrefAuthors) || !crossrefAuthors.length) {
    return true;
  }
  const surname = extractSurname(firstAuthor);
  if (!surname) return true;
  return crossrefAuthors.some((a) => normalize(a.family || "") === surname);
}

function formatDateParts(obj) {
  const parts = obj?.["date-parts"]?.[0];
  if (!Array.isArray(parts) || !parts.length || !parts[0]) return null;
  const [y, m, d] = parts;
  if (y && m && d) return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  if (y && m) return `${y}-${String(m).padStart(2, "0")}`;
  return String(y);
}

async function queryCrossrefByTitle(title, firstAuthor, typeFilter) {
  if (!title || title.length < 15) return null;
  const queryParts = [`query.bibliographic=${encodeURIComponent(title)}`];
  if (firstAuthor) {
    queryParts.push(`query.author=${encodeURIComponent(firstAuthor)}`);
  }
  queryParts.push(`filter=type:${typeFilter}`);
  queryParts.push("rows=5");
  queryParts.push(`mailto=${encodeURIComponent(POLITE_MAILTO)}`);
  const url = `https://api.crossref.org/works?${queryParts.join("&")}`;

  let res;
  try {
    res = await fetch(url);
  } catch {
    return null;
  }
  if (!res.ok) return null;
  const data = await res.json();
  return data.message?.items || [];
}

export async function lookupTitleSearch(title, firstAuthor) {
  const items = await queryCrossrefByTitle(title, firstAuthor, "posted-content");
  if (!items) return null;

  let best = null;
  for (const it of items) {
    const t = (it.title && it.title[0]) || "";
    const sim = similarity(title, t);
    if (!best || sim > best.sim) {
      best = {
        sim,
        doi: String(it.DOI || "").toLowerCase(),
        title: t,
        url: `https://doi.org/${it.DOI}`,
      };
    }
  }

  if (!best || best.sim < 0.85) return null;

  return {
    doi: best.doi,
    url: best.url,
    server: classifyHost(best.url) || "preprint",
    version: null,
    confidence: "likely",
    similarity: best.sim,
  };
}

export async function lookupPublishedByTitle(title, firstAuthor, excludeDoi = null) {
  const items = await queryCrossrefByTitle(title, firstAuthor, "journal-article");
  if (!items) return null;

  const lowerExclude = excludeDoi ? String(excludeDoi).trim().toLowerCase() : null;
  let best = null;
  for (const it of items) {
    const doi = String(it.DOI || "").trim().toLowerCase();
    if (!doi || doi === lowerExclude || isPreprintDoi(doi)) continue;
    const t = (it.title && it.title[0]) || "";
    const sim = similarity(title, t);
    if (sim < 0.85) continue;
    if (!authorMatches(firstAuthor, it.author)) continue;
    if (!best || sim > best.sim) {
      best = {
        sim,
        doi,
        title: t,
        url: `https://doi.org/${doi}`,
        journal: (it["container-title"] && it["container-title"][0]) || null,
        date:
          formatDateParts(it["published-print"]) ||
          formatDateParts(it["published-online"]) ||
          formatDateParts(it.published) ||
          formatDateParts(it.issued) ||
          null,
      };
    }
  }

  if (!best) return null;

  return {
    doi: best.doi,
    url: best.url,
    journal: best.journal,
    date: best.date,
    confidence: "likely",
    similarity: best.sim,
  };
}

export const _internal = { similarity, normalize, extractSurname, authorMatches };
