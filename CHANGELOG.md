# Changelog

All notable changes to this project will be documented in this file. The
format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

## [0.2.0] - 2026-12-18

### Added
- **Preprint page awareness & reverse lookup**: when viewing a preprint on
  bioRxiv, medRxiv, openRxiv (`10.64898/`), arXiv, ChemRxiv, Research Square,
  OSF, PsyArXiv, SocArXiv, SSRN, Authorea, Preprints.org, or Europe PMC, the
  extension now recognizes that you are already on the preprint and searches
  for the peer-reviewed published version (`PUB` teal badge when published,
  `PRE` slate badge otherwise).
- **Preprint version awareness**: detects the viewed version (`v1`, `v2`, …) on
  bioRxiv, medRxiv, and arXiv URLs and alerts you when a newer version exists.
- **OpenAlex integration**: single and batched lookups providing OA/preprint
  locations, citation counts, field-normalized percentiles, FWCI, 5-year
  citation sparklines, retraction flags, bibliographic data, and reconstructed
  abstracts.
- **Popularity & community metrics**: popup Impact & Popularity section with
  clickable citation counts, Semantic Scholar influential citations, OpenAlex
  field rank badges (`Top 1%` / `Top 10%`), FWCI, inline 5-year SVG bar
  sparkline, and Hugging Face Papers upvotes, comments, and GitHub repo links
  for arXiv papers.
- **Integrity & open peer-review signals**: detects retractions, withdrawals,
  expressions of concern, and corrections from Crossref `updated-by` (including
  Retraction Watch), OpenAlex, and Europe PMC. Shows a top-priority crimson
  `RET` badge, popup alert card with notice link, and optional top-of-page
  retraction warning banner. Surfaces Crossref `has-review` peer reviews plus
  one-click PubPeer and Sciety links.
- **All free full-text routes + library proxy**: surfaces non-preprint green OA
  PDFs and PubMed Central copies (`PDF` badge, green banner, popup action) and
  adds an optional university EZproxy / OpenAthens URL prefix in Settings.
- **Live abstract diff & PreprintPaperTracker link**: computes an inline
  word-level diff between preprint and published abstracts in the popup, and
  deep-links bioRxiv-matched pairs to PreprintPaperTracker.
- **One-click citation export**: copy BibTeX, APA 7th, or RIS citations from
  the popup (defaults to the peer-reviewed citation on published preprints with
  a Published/Preprint toggle).
- **PubMed PMID support, SPA hydration & inline list badges**: resolves PubMed
  article pages via PMID, watches SPA route transitions with delayed metadata
  retry, and adds batched inline pills on PubMed search, Google Scholar,
  bioRxiv/medRxiv listings, and article reference lists.
- **Live popup loading & refresh**: shows a live spinner while lookups run (and
  updates automatically via `chrome.storage.session`), plus a `↻` refresh
  button to bypass the cache.
- **Unit test suite**: zero-dependency `node:test` tests covering extraction,
  bidirectional lookup chains, batching, metrics/integrity merging, citation
  formatting, abstract diffing, and list-page pills.

### Fixed
- Avoided displaying `"vsubmittedVersion"` when Unpaywall reports non-numeric
  version strings.
- Preserved literal `/` inside DOI paths for `api.biorxiv.org` (avoiding `%2F`
  404s) and stopped forcing `v1` on bioRxiv/medRxiv links.
- Added openRxiv (`10.64898/`) support and prevented `10.1101/` CSHL journal
  DOIs (`gr.`, `gad.`, `rna.`, etc.) from being misclassified as preprints.
- Restricted title-only fallback extraction to pages with scholarly metadata so
  arbitrary news/blog pages never send `og:title` to Crossref.

## [0.1.0] - 2026-05-04

### Added
- Detection of scholarly DOI from page metadata (citation_doi, DC.Identifier,
  JSON-LD ScholarlyArticle, /doi/ URL patterns, free-text fallback).
- Open-access status check via Unpaywall.
- Six-source preprint discovery chain:
  Unpaywall locations, Crossref `is-preprint-of` relations, bioRxiv / medRxiv
  direct lookup, Europe PMC (with PPR id resolution), Semantic Scholar
  (arXiv ids), and a Crossref `posted-content` title fuzzy fallback
  (Jaccard > 0.85).
- Toolbar badge with three states: OA (green), PP (blue),
  🔒 (red).
- Popup UI with status pills, preprint server / version / date, and
  copy-link / copy-DOI buttons. OA pages show a dedicated "open access"
  message instead of "no preprint found".
- Slim in-page banner on paywalled pages where a preprint was found,
  dismissible per-domain for 30 days.
- Settings page: Unpaywall email override, banner toggle, clear cache,
  reset dismissed sites.
- 30-day IndexedDB result cache keyed by DOI.
- Per-tab result persistence via `chrome.storage.session` so the popup
  stays accurate after the service worker idles out.

[Unreleased]: https://github.com/rustlab1/find-preprint-extension/compare/v0.2.0...HEAD
[0.2.0]: https://github.com/rustlab1/find-preprint-extension/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/rustlab1/find-preprint-extension/releases/tag/v0.1.0
