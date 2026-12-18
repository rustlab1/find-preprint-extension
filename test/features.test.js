import test from "node:test";
import assert from "node:assert/strict";

import { formatBibtex, formatApa, formatRis } from "../src/lib/citation_formatter.js";
import {
  cleanAbstractText,
  jaccardAbstractSimilarity,
  computeAbstractDiff,
  buildPreprintPaperTrackerUrl,
} from "../src/lib/abstract_diff.js";
import {
  mergeMetrics,
  mergeIntegrity,
  formatCompactNumber,
  popularityBadgeLabel,
} from "../src/lib/metrics.js";

test("citation_formatter generates BibTeX, APA 7th, and RIS for journal articles", () => {
  const meta = {
    title: "Neural xenografts & long-term recovery (100% survival)",
    authors: ["Rebecca Z. Weber", "Rust, Ruslan"],
    journal: "Nature Communications",
    year: "2025",
    volume: "16",
    issue: "1",
    pages: "100-112",
    doi: "10.1038/s41467-025-63725-3",
    url: "https://doi.org/10.1038/s41467-025-63725-3",
    isPreprint: false,
  };

  const bib = formatBibtex(meta);
  assert.ok(bib.startsWith("@article{weber2025neural,"));
  assert.ok(bib.includes("title = {Neural xenografts \\& long-term recovery (100\\% survival)}"));
  assert.ok(bib.includes("author = {Weber, Rebecca Z. and Rust, Ruslan}"));
  assert.ok(bib.includes("journal = {Nature Communications}"));
  assert.ok(bib.includes("volume = {16}"));
  assert.ok(bib.includes("number = {1}"));
  assert.ok(bib.includes("pages = {100-112}"));

  const apa = formatApa(meta);
  assert.equal(
    apa,
    "Weber, R. Z., & Rust, R. (2025). Neural xenografts & long-term recovery (100% survival). Nature Communications, 16(1), 100-112. https://doi.org/10.1038/s41467-025-63725-3"
  );

  const ris = formatRis(meta);
  assert.ok(ris.includes("TY  - JOUR"));
  assert.ok(ris.includes("AU  - Weber, Rebecca Z."));
  assert.ok(ris.includes("JO  - Nature Communications"));
  assert.ok(ris.includes("SP  - 100"));
  assert.ok(ris.includes("EP  - 112"));
  assert.ok(ris.endsWith("ER  - "));
});

test("citation_formatter handles preprints and >20 authors in APA 7th", () => {
  const manyAuthors = Array.from({ length: 22 }, (_, i) => `First${i} Last${i}`);
  const preMeta = {
    title: "Large Consortium Preprint",
    authors: manyAuthors,
    preprintServer: "bioRxiv",
    date: "2026-04-01",
    doi: "10.64898/2026.04.01.123456",
    isPreprint: true,
  };

  const bib = formatBibtex(preMeta);
  assert.ok(bib.startsWith("@misc{last02026large,"));
  assert.ok(bib.includes("publisher = {bioRxiv}"));
  assert.ok(bib.includes("howpublished = {Preprint}"));

  const apa = formatApa(preMeta);
  assert.ok(apa.includes("... Last21, F."));
  assert.ok(apa.includes("bioRxiv."));

  const ris = formatRis(preMeta);
  assert.ok(ris.includes("TY  - UNPB"));
  assert.ok(ris.includes("PB  - bioRxiv"));
});

test("abstract_diff cleans JATS XML, computes similarity, and produces word-level LCS diff chunks", () => {
  const cleaned = cleanAbstractText(
    "<jats:title>Abstract</jats:title><jats:p>Background: We study &amp; evaluate neural grafts in stroke.</jats:p>"
  );
  assert.equal(cleaned, "Background: We study & evaluate neural grafts in stroke.");
  assert.equal(cleanAbstractText("Too short"), null);

  const pre =
    "Neural xenografts contribute to recovery after experimental stroke in adult mice across twelve weeks.";
  const pub =
    "Human neural xenografts contribute to long-term functional recovery after experimental stroke in adult mice across twenty-four weeks.";

  const sim = jaccardAbstractSimilarity(pre, pub);
  assert.ok(sim > 0.5 && sim < 1);

  const diff = computeAbstractDiff(pre, pub);
  assert.equal(diff.changeLevel, "minor");
  assert.equal(diff.wordDelta, 3);
  assert.ok(diff.chunks.some((c) => c.type === "add" && c.text.includes("Human")));
  assert.ok(diff.chunks.some((c) => c.type === "del" && c.text.includes("twelve")));
  assert.ok(diff.chunks.some((c) => c.type === "add" && c.text.includes("twenty-four")));

  // Identical abstracts -> unchanged.
  const same = computeAbstractDiff(pre, pre);
  assert.equal(same.similarityPct, 100);
  assert.equal(same.changeLevel, "unchanged");
  assert.equal(same.chunks.length, 1);
  assert.equal(same.chunks[0].type, "same");

  // PreprintPaperTracker URL helper.
  assert.equal(
    buildPreprintPaperTrackerUrl("10.1101/2024.04.03.588020"),
    "https://rustlab1.github.io/PreprintPaperTracker/browser.html?q=10.1101%2F2024.04.03.588020"
  );
});

test("metrics merges popularity signals, deduplicates integrity notices, and formats badges", () => {
  assert.equal(mergeMetrics(null, undefined), null);

  const merged = mergeMetrics(
    { citations: 140, percentile: 98, top10Percent: true, fwci: 3.4, countsByYear: [{ year: 2025, count: 90 }] },
    { citations: 165, influentialCitations: 22 },
    { hfUpvotes: 48, hfComments: 6, githubRepo: "https://github.com/org/repo" }
  );
  assert.equal(merged.citations, 165);
  assert.equal(merged.influentialCitations, 22);
  assert.equal(merged.percentile, 98);
  assert.equal(merged.fwci, 3.4);
  assert.equal(merged.hfUpvotes, 48);
  assert.equal(merged.githubRepo, "https://github.com/org/repo");

  const integrity = mergeIntegrity(
    {
      retracted: true,
      notices: [{ kind: "retraction", doi: "10.1000/ret1", source: "Retraction Watch" }],
      reviews: [{ url: "https://example.org/rev1" }],
    },
    {
      retracted: true,
      correction: true,
      notices: [
        { kind: "retraction", doi: "10.1000/RET1", source: "Crossref" },
        { kind: "correction", doi: "10.1000/corr1", source: "Europe PMC" },
      ],
      reviews: [{ url: "https://example.org/rev1" }, { url: "https://example.org/rev2" }],
    }
  );
  assert.equal(integrity.retracted, true);
  assert.equal(integrity.correction, true);
  assert.equal(integrity.notices.length, 2);
  assert.equal(integrity.reviews.length, 2);

  assert.equal(formatCompactNumber(0), "0");
  assert.equal(formatCompactNumber(987), "987");
  assert.equal(formatCompactNumber(1240), "1.2k");
  assert.equal(formatCompactNumber(2000), "2k");
  assert.equal(formatCompactNumber(1500000), "1.5M");

  assert.equal(popularityBadgeLabel({ top1Percent: true, top10Percent: true }), "Top 1% in field");
  assert.equal(popularityBadgeLabel({ top10Percent: true, percentile: 92 }), "Top 10% in field");
  assert.equal(popularityBadgeLabel({ percentile: 78 }), "78th pct in field");
  assert.equal(popularityBadgeLabel({ percentile: 40, fwci: 2.1 }), "2.1× field avg");
  assert.equal(popularityBadgeLabel({ percentile: 30, fwci: 0.9 }), null);
});
