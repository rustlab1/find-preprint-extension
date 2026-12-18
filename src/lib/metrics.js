// Merge scholarly popularity/impact metrics and research-integrity signals
// across OpenAlex, Semantic Scholar, Crossref, Europe PMC, and Hugging Face.

export function mergeMetrics(...sources) {
  const valid = sources.filter(Boolean);
  if (!valid.length) return null;

  const citationCandidates = valid
    .map((s) => s.citations)
    .filter((n) => typeof n === "number" && Number.isFinite(n) && n >= 0);

  // Prefer the first non-null authoritative count (OpenAlex first), or take
  // the maximum when multiple indexes report counts so recent citations aren't
  // under-reported by a lagging index.
  const citations = citationCandidates.length ? Math.max(...citationCandidates) : null;

  const pickFirst = (key) => {
    for (const s of valid) {
      if (s[key] != null) return s[key];
    }
    return null;
  };

  const countsByYear =
    valid.find((s) => Array.isArray(s.countsByYear) && s.countsByYear.length)?.countsByYear || [];

  const merged = {
    citations,
    influentialCitations: pickFirst("influentialCitations"),
    percentile: pickFirst("percentile"),
    top1Percent: valid.some((s) => s.top1Percent),
    top10Percent: valid.some((s) => s.top10Percent),
    fwci: pickFirst("fwci"),
    countsByYear,
    citedByUrl: pickFirst("citedByUrl"),
    hfUpvotes: pickFirst("hfUpvotes"),
    hfComments: pickFirst("hfComments"),
    hfUrl: pickFirst("hfUrl"),
    githubRepo: pickFirst("githubRepo"),
  };

  const hasAny =
    merged.citations != null ||
    merged.influentialCitations != null ||
    merged.percentile != null ||
    merged.fwci != null ||
    merged.hfUpvotes != null;

  return hasAny ? merged : null;
}

export function mergeIntegrity(...sources) {
  const valid = sources.filter(Boolean);
  const notices = [];
  const seenNotice = new Set();
  const reviews = [];
  const seenReview = new Set();

  let retracted = false;
  let expressionOfConcern = false;
  let correction = false;

  for (const s of valid) {
    if (s.retracted) retracted = true;
    if (s.expressionOfConcern) expressionOfConcern = true;
    if (s.correction) correction = true;

    for (const n of s.notices || []) {
      if (!n || !n.kind) continue;
      if (n.kind === "retraction") retracted = true;
      if (n.kind === "expression-of-concern") expressionOfConcern = true;
      if (n.kind === "correction") correction = true;
      const key = `${n.kind}:${(n.doi || n.url || n.label || "").toLowerCase()}`;
      if (seenNotice.has(key)) continue;
      seenNotice.add(key);
      notices.push(n);
    }

    for (const r of s.reviews || []) {
      if (!r || !r.url) continue;
      const key = r.url.toLowerCase();
      if (seenReview.has(key)) continue;
      seenReview.add(key);
      reviews.push(r);
    }
  }

  return {
    retracted,
    expressionOfConcern,
    correction,
    notices,
    reviews,
  };
}

export function formatCompactNumber(n) {
  if (typeof n !== "number" || !Number.isFinite(n)) return "";
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, "")}k`;
  return String(n);
}

export function popularityBadgeLabel(metrics) {
  if (!metrics) return null;
  if (metrics.top1Percent) return "Top 1% in field";
  if (metrics.top10Percent) return "Top 10% in field";
  if (typeof metrics.percentile === "number" && metrics.percentile >= 50) {
    return `${metrics.percentile}th pct in field`;
  }
  if (typeof metrics.fwci === "number" && metrics.fwci >= 1.5) {
    return `${metrics.fwci}× field avg`;
  }
  return null;
}
