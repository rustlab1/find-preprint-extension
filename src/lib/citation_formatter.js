// Pure-JS scholarly citation formatters (BibTeX, APA 7th, RIS) for both
// peer-reviewed journal articles and preprints.

function parseAuthorName(raw) {
  const s = String(raw || "").trim();
  if (!s) return null;
  if (s.includes(",")) {
    const [last, ...rest] = s.split(",");
    return { last: last.trim(), first: rest.join(",").trim() };
  }
  const parts = s.split(/\s+/);
  if (parts.length === 1) return { last: parts[0], first: "" };
  const last = parts.pop();
  return { last, first: parts.join(" ") };
}

function initialsFromFirst(first) {
  return String(first || "")
    .split(/[\s-]+/)
    .filter(Boolean)
    .map((p) => `${p[0].toUpperCase()}.`)
    .join(" ");
}

function extractYear(meta) {
  if (meta?.year && /^\d{4}/.test(String(meta.year))) {
    return String(meta.year).slice(0, 4);
  }
  if (meta?.date) {
    const m = String(meta.date).match(/\b(19|20)\d{2}\b/);
    if (m) return m[0];
  }
  return "";
}

function escapeBibtex(s) {
  return String(s || "")
    .replace(/[{}]/g, "")
    .replace(/&/g, "\\&")
    .replace(/%/g, "\\%")
    .trim();
}

function makeCiteKey(meta) {
  const firstAuthor = Array.isArray(meta?.authors) && meta.authors[0]
    ? parseAuthorName(meta.authors[0])
    : null;
  const surname = (firstAuthor?.last || "paper")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "") || "paper";
  const year = extractYear(meta) || "nd";
  const stopWords = new Set(["a", "an", "the", "of", "in", "on", "for", "to", "and", "with", "via", "by"]);
  const titleWord = String(meta?.title || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .find((w) => w.length >= 3 && !stopWords.has(w)) || "work";
  return `${surname}${year}${titleWord}`;
}

export function formatBibtex(meta) {
  if (!meta) return "";
  const isPreprint = Boolean(meta.isPreprint);
  const key = makeCiteKey(meta);
  const year = extractYear(meta);
  const authors = (meta.authors || [])
    .map(parseAuthorName)
    .filter(Boolean)
    .map((a) => (a.first ? `${a.last}, ${a.first}` : a.last))
    .join(" and ");

  const entryType = isPreprint ? "misc" : "article";
  const fields = [];
  if (meta.title) fields.push(`  title = {${escapeBibtex(meta.title)}}`);
  if (authors) fields.push(`  author = {${escapeBibtex(authors)}}`);
  if (isPreprint) {
    const pub = meta.preprintServer || meta.journal || "Preprint";
    fields.push(`  publisher = {${escapeBibtex(pub)}}`);
    fields.push(`  howpublished = {Preprint}`);
  } else if (meta.journal) {
    fields.push(`  journal = {${escapeBibtex(meta.journal)}}`);
  }
  if (year) fields.push(`  year = {${year}}`);
  if (!isPreprint && meta.volume) fields.push(`  volume = {${escapeBibtex(meta.volume)}}`);
  if (!isPreprint && meta.issue) fields.push(`  number = {${escapeBibtex(meta.issue)}}`);
  if (!isPreprint && meta.pages) fields.push(`  pages = {${escapeBibtex(meta.pages)}}`);
  if (meta.doi) fields.push(`  doi = {${String(meta.doi).trim()}}`);
  if (meta.url) fields.push(`  url = {${String(meta.url).trim()}}`);

  return `@${entryType}{${key},\n${fields.join(",\n")}\n}`;
}

export function formatApa(meta) {
  if (!meta) return "";
  const parsed = (meta.authors || []).map(parseAuthorName).filter(Boolean);
  let authorStr = "";
  if (parsed.length === 1) {
    const a = parsed[0];
    authorStr = a.first ? `${a.last}, ${initialsFromFirst(a.first)}` : a.last;
  } else if (parsed.length > 1 && parsed.length <= 20) {
    const fmt = parsed.map((a) => (a.first ? `${a.last}, ${initialsFromFirst(a.first)}` : a.last));
    authorStr = `${fmt.slice(0, -1).join(", ")}, & ${fmt[fmt.length - 1]}`;
  } else if (parsed.length > 20) {
    const first19 = parsed.slice(0, 19).map((a) => (a.first ? `${a.last}, ${initialsFromFirst(a.first)}` : a.last));
    const last = parsed[parsed.length - 1];
    const lastStr = last.first ? `${last.last}, ${initialsFromFirst(last.first)}` : last.last;
    authorStr = `${first19.join(", ")}, ... ${lastStr}`;
  }

  const year = extractYear(meta);
  const yearStr = year ? `(${year}).` : "(n.d.).";
  const title = meta.title ? `${String(meta.title).replace(/\.+$/, "")}.` : "";

  const parts = [];
  if (authorStr) parts.push(authorStr);
  parts.push(yearStr);
  if (title) parts.push(title);

  if (meta.isPreprint) {
    const server = meta.preprintServer || meta.journal || "Preprint";
    parts.push(`${server}.`);
  } else if (meta.journal) {
    let venue = String(meta.journal);
    if (meta.volume) {
      venue += `, ${meta.volume}`;
      if (meta.issue) venue += `(${meta.issue})`;
    }
    if (meta.pages) venue += `, ${meta.pages}`;
    parts.push(`${venue}.`);
  }

  if (meta.doi) {
    parts.push(`https://doi.org/${String(meta.doi).trim()}`);
  } else if (meta.url) {
    parts.push(String(meta.url).trim());
  }

  return parts.filter(Boolean).join(" ");
}

export function formatRis(meta) {
  if (!meta) return "";
  const isPreprint = Boolean(meta.isPreprint);
  const year = extractYear(meta);
  const lines = [`TY  - ${isPreprint ? "UNPB" : "JOUR"}`];
  if (meta.title) lines.push(`TI  - ${String(meta.title).trim()}`);
  for (const raw of meta.authors || []) {
    const a = parseAuthorName(raw);
    if (!a) continue;
    lines.push(`AU  - ${a.first ? `${a.last}, ${a.first}` : a.last}`);
  }
  if (isPreprint && (meta.preprintServer || meta.journal)) {
    lines.push(`PB  - ${meta.preprintServer || meta.journal}`);
  } else if (meta.journal) {
    lines.push(`JO  - ${meta.journal}`);
  }
  if (year) lines.push(`PY  - ${year}`);
  if (!isPreprint && meta.volume) lines.push(`VL  - ${meta.volume}`);
  if (!isPreprint && meta.issue) lines.push(`IS  - ${meta.issue}`);
  if (!isPreprint && meta.pages) {
    const [sp, ep] = String(meta.pages).split("-");
    if (sp) lines.push(`SP  - ${sp.trim()}`);
    if (ep) lines.push(`EP  - ${ep.trim()}`);
  }
  if (meta.doi) lines.push(`DO  - ${String(meta.doi).trim()}`);
  if (meta.url) lines.push(`UR  - ${String(meta.url).trim()}`);
  lines.push("ER  - ");
  return lines.join("\n");
}

export const _internal = { parseAuthorName, makeCiteKey, extractYear };
