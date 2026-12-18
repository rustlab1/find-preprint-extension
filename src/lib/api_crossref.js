// Crossref Works API. We use it for:
//   1. work type filtering (journal-article vs posted-content preprint)
//   2. bidirectional relation links (`has-preprint`, `is-preprint-of`, `has-review`)
//   3. retraction / expression-of-concern / correction notices (`updated-by`,
//      which carries Crossref's daily Retraction Watch integration)
//   4. journal name, date, biblio metadata, abstract, and citation count
// Docs: https://api.crossref.org/swagger-ui/index.html

import { classifyHost, isPreprintDoi } from "./preprint_hosts.js";

const POLITE_MAILTO = "find.the.preprint@gmail.com";

function isValidDoi(s) {
  return /^10\.\d{4,9}\/[^\s]+$/i.test(String(s || "").trim());
}

function formatDateParts(obj) {
  const parts = obj?.["date-parts"]?.[0];
  if (!Array.isArray(parts) || !parts.length || !parts[0]) return null;
  const [y, m, d] = parts;
  if (y && m && d) return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  if (y && m) return `${y}-${String(m).padStart(2, "0")}`;
  return String(y);
}

function classifyUpdateKind(type, label) {
  const text = `${type || ""} ${label || ""}`.toLowerCase();
  if (/\bretract|withdraw|removal\b/.test(text)) return "retraction";
  if (/expression[\s_-]*of[\s_-]*concern/.test(text)) return "expression-of-concern";
  if (/\bcorrect|errat|corrigend|addend/.test(text)) return "correction";
  return null;
}

function parseIntegrity(msg) {
  const notices = [];
  let retracted = false;
  let expressionOfConcern = false;
  let correction = false;

  // Crossref `updated-by` lists retraction/withdrawal/correction notices
  // deposited by publishers or synced from Retraction Watch.
  for (const u of msg["updated-by"] || []) {
    const kind = classifyUpdateKind(u.type, u.label);
    if (!kind) continue;
    const noticeDoi = u.DOI && isValidDoi(u.DOI) ? String(u.DOI).trim().toLowerCase() : null;
    if (kind === "retraction") retracted = true;
    if (kind === "expression-of-concern") expressionOfConcern = true;
    if (kind === "correction") correction = true;
    notices.push({
      kind,
      label: u.label || u.type || kind,
      doi: noticeDoi,
      url: noticeDoi ? `https://doi.org/${noticeDoi}` : null,
      date: formatDateParts(u.updated),
      source: u.source === "retraction-watch" ? "Retraction Watch" : "Crossref",
    });
  }

  // Publisher title markers for retracted/withdrawn works.
  const titleStr = (msg.title && msg.title[0]) || "";
  if (/^(?:retracted|withdrawn)\s*[:[\-–—]/i.test(titleStr)) {
    retracted = true;
  }

  // Open peer review relations (`has-review`).
  const reviews = [];
  const rel = msg.relation || {};
  for (const r of rel["has-review"] || []) {
    if (r.id && isValidDoi(r.id)) {
      const id = String(r.id).trim().toLowerCase();
      reviews.push({
        doi: id,
        url: `https://doi.org/${id}`,
        source: "Peer review",
      });
    } else if (r.id && /^https?:\/\//i.test(String(r.id))) {
      reviews.push({
        doi: null,
        url: String(r.id),
        source: "Peer review",
      });
    }
  }

  return { retracted, expressionOfConcern, correction, notices, reviews };
}

export async function lookupCrossref(doi) {
  if (!doi) return null;
  const lowerInput = String(doi).trim().toLowerCase();
  const url = `https://api.crossref.org/works/${encodeURIComponent(doi)}?mailto=${encodeURIComponent(POLITE_MAILTO)}`;
  let res;
  try {
    res = await fetch(url);
  } catch {
    return null;
  }
  if (!res.ok) return null;
  const data = await res.json();
  const msg = data.message;
  if (!msg) return null;

  const isPostedContent = msg.type === "posted-content";
  const authors = (msg.author || []).map((a) =>
    [a.given, a.family].filter(Boolean).join(" ")
  );
  const container = (msg["container-title"] && msg["container-title"][0]) || null;
  const date =
    formatDateParts(msg["published-print"]) ||
    formatDateParts(msg["published-online"]) ||
    formatDateParts(msg.published) ||
    formatDateParts(msg.issued) ||
    null;
  const title = (msg.title && msg.title[0]) || null;
  const year = date ? date.slice(0, 4) : null;

  const result = {
    type: msg.type || null,
    subtype: msg.subtype || null,
    title,
    authors,
    container,
    date,
    abstract: msg.abstract || null,
    biblio: {
      title,
      authors,
      journal: container,
      year,
      date,
      volume: msg.volume || null,
      issue: msg.issue || null,
      pages: msg.page || null,
      doi: lowerInput,
      url: msg.URL || `https://doi.org/${lowerInput}`,
    },
    metrics: {
      citations:
        typeof msg["is-referenced-by-count"] === "number"
          ? msg["is-referenced-by-count"]
          : null,
    },
    integrity: parseIntegrity(msg),
    preprints: [],
    published: [],
  };

  // relation field is keyed by relation type.
  const rel = msg.relation || {};

  // Journal article -> preprint links (`has-preprint`). On non-preprint records,
  // also tolerate rare inverted `is-preprint-of` deposits only when the target
  // DOI itself is recognizably a preprint DOI.
  const preprintCandidates = [
    ...(rel["has-preprint"] || []),
    ...(!isPostedContent
      ? (rel["is-preprint-of"] || []).filter((r) => isPreprintDoi(r.id))
      : []),
  ];
  for (const r of preprintCandidates) {
    if (r.id && isValidDoi(r.id)) {
      const id = String(r.id).trim().toLowerCase();
      if (id === lowerInput) continue;
      const targetUrl = `https://doi.org/${id}`;
      result.preprints.push({
        doi: id,
        url: targetUrl,
        server: classifyHost(targetUrl) || "preprint",
        version: null,
      });
    }
  }

  // Preprint -> peer-reviewed publication links (`is-preprint-of`).
  for (const r of rel["is-preprint-of"] || []) {
    if (r.id && isValidDoi(r.id)) {
      const id = String(r.id).trim().toLowerCase();
      if (id === lowerInput || isPreprintDoi(id)) continue;
      result.published.push({
        doi: id,
        url: `https://doi.org/${id}`,
        journal: null,
        date: null,
      });
    }
  }

  return result;
}

export const _internal = { formatDateParts, isValidDoi, classifyUpdateKind, parseIntegrity };
