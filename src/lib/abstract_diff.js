// Lightweight word-level abstract diff engine and PreprintPaperTracker link
// helper for comparing a preprint abstract against its published abstract.

const MAX_LCS_TOKENS = 420;

export function cleanAbstractText(raw) {
  if (!raw) return null;
  let s = String(raw);
  // Strip JATS / HTML tags (Crossref and Europe PMC abstracts often include XML).
  s = s.replace(/<jats:title[^>]*>[\s\S]*?<\/jats:title>/gi, " ");
  s = s.replace(/<[^>]+>/g, " ");
  s = s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ");
  s = s.replace(/^abstract\s*[:.\-–—]?\s*/i, "");
  s = s.replace(/\s+/g, " ").trim();
  return s.length >= 30 ? s : null;
}

function normalizeToken(w) {
  return w.toLowerCase().replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, "");
}

function tokenizeWords(text) {
  return String(text || "").trim().split(/\s+/).filter(Boolean);
}

export function jaccardAbstractSimilarity(preText, pubText) {
  const a = new Set(tokenizeWords(preText).map(normalizeToken).filter(Boolean));
  const b = new Set(tokenizeWords(pubText).map(normalizeToken).filter(Boolean));
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter++;
  return inter / (a.size + b.size - inter);
}

// Compute a compact list of word diff chunks: `{ type: "same"|"del"|"add", text }`.
export function computeAbstractDiff(preRaw, pubRaw) {
  const preText = cleanAbstractText(preRaw);
  const pubText = cleanAbstractText(pubRaw);
  if (!preText || !pubText) return null;

  const preTokens = tokenizeWords(preText);
  const pubTokens = tokenizeWords(pubText);
  const similarity = jaccardAbstractSimilarity(preText, pubText);
  const similarityPct = Math.round(similarity * 100);
  const wordDelta = pubTokens.length - preTokens.length;

  // Trim prefix/suffix of identical tokens first to keep the LCS table small.
  const preNorm = preTokens.map(normalizeToken);
  const pubNorm = pubTokens.map(normalizeToken);

  let prefix = 0;
  while (
    prefix < preNorm.length &&
    prefix < pubNorm.length &&
    preNorm[prefix] === pubNorm[prefix]
  ) {
    prefix++;
  }

  let suffix = 0;
  while (
    suffix < preNorm.length - prefix &&
    suffix < pubNorm.length - prefix &&
    preNorm[preNorm.length - 1 - suffix] === pubNorm[pubNorm.length - 1 - suffix]
  ) {
    suffix++;
  }

  const midA = preTokens.slice(prefix, preTokens.length - suffix);
  const midB = pubTokens.slice(prefix, pubTokens.length - suffix);
  const midANorm = preNorm.slice(prefix, preNorm.length - suffix);
  const midBNorm = pubNorm.slice(prefix, pubNorm.length - suffix);

  const ops = [];
  if (prefix > 0) {
    ops.push({ type: "same", text: pubTokens.slice(0, prefix).join(" ") });
  }

  if (midA.length === 0 && midB.length === 0) {
    // Identical abstracts.
  } else if (midA.length <= MAX_LCS_TOKENS && midB.length <= MAX_LCS_TOKENS) {
    const n = midA.length;
    const m = midB.length;
    // Flat Uint16Array DP table for fast, low-memory LCS.
    const cols = m + 1;
    const dp = new Uint16Array((n + 1) * cols);
    for (let i = n - 1; i >= 0; i--) {
      const row = i * cols;
      const nextRow = (i + 1) * cols;
      for (let j = m - 1; j >= 0; j--) {
        if (midANorm[i] && midANorm[i] === midBNorm[j]) {
          dp[row + j] = dp[nextRow + j + 1] + 1;
        } else {
          const down = dp[nextRow + j];
          const right = dp[row + j + 1];
          dp[row + j] = down >= right ? down : right;
        }
      }
    }

    let i = 0;
    let j = 0;
    const rawOps = [];
    while (i < n && j < m) {
      if (midANorm[i] && midANorm[i] === midBNorm[j]) {
        rawOps.push({ type: "same", token: midB[j] });
        i++;
        j++;
      } else if (dp[(i + 1) * cols + j] >= dp[i * cols + (j + 1)]) {
        rawOps.push({ type: "del", token: midA[i] });
        i++;
      } else {
        rawOps.push({ type: "add", token: midB[j] });
        j++;
      }
    }
    while (i < n) rawOps.push({ type: "del", token: midA[i++] });
    while (j < m) rawOps.push({ type: "add", token: midB[j++] });

    // Coalesce consecutive operations of the same type.
    for (const op of rawOps) {
      const last = ops[ops.length - 1];
      if (last && last.type === op.type) {
        last.text += ` ${op.token}`;
      } else {
        ops.push({ type: op.type, text: op.token });
      }
    }
  } else {
    // Very long abstracts fallback: show whole middle as del + add.
    if (midA.length) ops.push({ type: "del", text: midA.join(" ") });
    if (midB.length) ops.push({ type: "add", text: midB.join(" ") });
  }

  if (suffix > 0) {
    const suffixText = pubTokens.slice(pubTokens.length - suffix).join(" ");
    const last = ops[ops.length - 1];
    if (last && last.type === "same") {
      last.text += ` ${suffixText}`;
    } else {
      ops.push({ type: "same", text: suffixText });
    }
  }

  let addedWords = 0;
  let removedWords = 0;
  for (const op of ops) {
    if (op.type === "add") addedWords += tokenizeWords(op.text).length;
    if (op.type === "del") removedWords += tokenizeWords(op.text).length;
  }

  let changeLevel = "unchanged";
  if (similarityPct < 70) changeLevel = "major";
  else if (similarityPct < 97 || addedWords + removedWords > 5) changeLevel = "minor";

  return {
    similarityPct,
    wordDelta,
    preWordCount: preTokens.length,
    pubWordCount: pubTokens.length,
    addedWords,
    removedWords,
    changeLevel,
    chunks: ops,
  };
}

export function buildPreprintPaperTrackerUrl(preprintDoi, publishedDoi = null) {
  const target = preprintDoi || publishedDoi;
  if (!target) return null;
  return `https://rustlab1.github.io/PreprintPaperTracker/browser.html?q=${encodeURIComponent(String(target).trim())}`;
}
