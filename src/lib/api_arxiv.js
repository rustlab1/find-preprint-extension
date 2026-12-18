// arXiv Atom API. Used in reverse mode (arXiv preprint -> peer-reviewed
// publication) to extract author-deposited `<arxiv:doi>` and
// `<arxiv:journal_ref>` metadata.
// Docs: https://info.arxiv.org/help/api/user-manual.html

import { isPreprintDoi } from "./preprint_hosts.js";

function isValidDoi(s) {
  return /^10\.\d{4,9}\/[^\s]+$/i.test(String(s || "").trim());
}

function decodeXml(s) {
  return String(s || "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function parseEntryXml(xml) {
  const entryMatch = String(xml || "").match(/<entry\b[^>]*>([\s\S]*?)<\/entry>/i);
  if (!entryMatch) return null;
  const entry = entryMatch[1];

  const idMatch = entry.match(/<id\b[^>]*>([^<]+)<\/id>/i);
  const doiMatch = entry.match(/<arxiv:doi\b[^>]*>([^<]+)<\/arxiv:doi>/i);
  const jrefMatch = entry.match(/<arxiv:journal_ref\b[^>]*>([^<]+)<\/arxiv:journal_ref>/i);
  const titleMatch = entry.match(/<title\b[^>]*>([^<]+)<\/title>/i);
  const summaryMatch = entry.match(/<summary\b[^>]*>([\s\S]*?)<\/summary>/i);
  const publishedMatch = entry.match(/<published\b[^>]*>([^<]+)<\/published>/i);
  const updatedMatch = entry.match(/<updated\b[^>]*>([^<]+)<\/updated>/i);

  const authors = [];
  for (const m of entry.matchAll(/<author\b[^>]*>[\s\S]*?<name\b[^>]*>([^<]+)<\/name>[\s\S]*?<\/author>/gi)) {
    const name = decodeXml(m[1]);
    if (name) authors.push(name);
  }

  let latestVersion = null;
  if (idMatch) {
    const vm = idMatch[1].trim().match(/v(\d+)$/i);
    if (vm) latestVersion = Number(vm[1]);
  }

  const rawDoi = doiMatch ? decodeXml(doiMatch[1]) : null;
  const doi = rawDoi && isValidDoi(rawDoi) && !isPreprintDoi(rawDoi) ? rawDoi.toLowerCase() : null;
  const journalRef = jrefMatch ? decodeXml(jrefMatch[1]) : null;
  const title = titleMatch ? decodeXml(titleMatch[1]) : null;
  const abstract = summaryMatch ? decodeXml(summaryMatch[1]) : null;
  const publishedDate = publishedMatch ? decodeXml(publishedMatch[1]).slice(0, 10) : null;
  const updatedDate = updatedMatch ? decodeXml(updatedMatch[1]).slice(0, 10) : null;
  const date = updatedDate || publishedDate;

  return { doi, journalRef, title, abstract, authors, date, latestVersion };
}

export async function lookupArxivPublished(arxivId) {
  if (!arxivId) return null;
  const cleanId = String(arxivId).trim().replace(/v\d+$/i, "");
  const url = `https://export.arxiv.org/api/query?id_list=${encodeURIComponent(cleanId)}`;
  let res;
  try {
    res = await fetch(url);
  } catch {
    return null;
  }
  if (!res.ok) return null;
  const xml = await res.text();
  const parsed = parseEntryXml(xml);
  if (!parsed) return null;

  return {
    published: parsed.doi
      ? {
          doi: parsed.doi,
          url: `https://doi.org/${parsed.doi}`,
          journal: parsed.journalRef || null,
          date: null,
          oa: null,
        }
      : null,
    title: parsed.title,
    abstract: parsed.abstract,
    authors: parsed.authors,
    date: parsed.date,
    latestVersion: parsed.latestVersion,
    latestVersionUrl: parsed.latestVersion
      ? `https://arxiv.org/abs/${cleanId}v${parsed.latestVersion}`
      : `https://arxiv.org/abs/${cleanId}`,
  };
}

export const _internal = { parseEntryXml, decodeXml };
