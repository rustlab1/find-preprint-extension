# Chrome Web Store listing copy

Paste the relevant sections into the Chrome Web Store developer dashboard
when submitting the extension. All copy is plain text; the dashboard does
not render Markdown.

---

## Single purpose

Find free preprints or open-access PDFs for paywalled journal articles, link
preprints to their peer-reviewed published versions, and show scholarly
citation and retraction context.

---

## Short description (≤132 chars)

> Finds free preprints or PDFs for paywalled papers, links preprints to peer-reviewed articles, and surfaces citations & retractions.

(131 chars.)

---

## Detailed description

> Find Preprint is a focused companion for researchers, students, and anyone
> reading scientific papers in Chrome.
>
> On a journal article or PubMed page:
>
> - Detects the article's DOI or PubMed PMID from page metadata.
> - Checks whether the paper is open access (via Unpaywall and OpenAlex).
> - If it is paywalled, searches Crossref, OpenAlex, bioRxiv / medRxiv,
>   Europe PMC, and Semantic Scholar for a freely available preprint or a
>   green open-access PDF (PubMed Central / institutional repository).
> - Optionally adds a one-click button to open paywalled articles through your
>   university library proxy (EZproxy / OpenAthens).
> - Injects a slim, dismissible banner at the top of paywalled pages when a
>   free preprint or PDF is found.
>
> On a preprint page (bioRxiv, medRxiv, openRxiv, arXiv, ChemRxiv, Research
> Square, OSF, SSRN, and more):
>
> - Recognizes that you are viewing the preprint and searches for the
>   peer-reviewed published version.
> - Alerts you when a newer version of the preprint has been posted.
> - Lets you compare preprint vs. published abstracts right in the popup and
>   jump to PreprintPaperTracker for bioRxiv-matched pairs.
>
> Research context built into the popup:
>
> - Impact & popularity: citation counts, 5-year citation trend sparkline,
>   OpenAlex field-normalized rank (Top 1% / Top 10%) and FWCI, Semantic
>   Scholar influential citations, and Hugging Face Papers upvotes & code links
>   for arXiv papers.
> - Integrity alerts: flags retractions, withdrawals, expressions of concern,
>   and corrections using Crossref (including Retraction Watch), OpenAlex, and
>   Europe PMC, plus quick links to open peer reviews, PubPeer, and Sciety.
> - One-click citations: copy BibTeX, APA 7th, or RIS (defaulting to the
>   peer-reviewed version on published preprints).
> - Inline list badges: compact citation, preprint, free PDF, published, and
>   retraction pills on PubMed search, Google Scholar, bioRxiv/medRxiv
>   listings, and article reference lists (toggleable in Settings).
>
> Toolbar badge states:
>
> - RET (crimson): retraction notice recorded.
> - PUB (teal): viewing a preprint whose peer-reviewed version is published.
> - PRE (slate): viewing a preprint with no published version found yet.
> - OA (green): article is open access.
> - PP (blue): paywalled article with a free preprint available.
> - PDF (green): paywalled article with a free PDF / PMC copy available.
> - Lock (red): paywalled article with no free copy found.
>
> Results are cached locally in IndexedDB so the same paper is not queried
> repeatedly. Only scholarly identifiers (DOI, arXiv ID, PMID, or scholarly
> title on ID-less paper pages) leave the browser. No analytics, no telemetry,
> no user tracking.
>
> Open source (MIT) at https://github.com/rustlab1/find-preprint-extension.
> Privacy policy: see the link in the listing or the repository.

---

## Category

> Productivity

---

## Permission justifications

Chrome will ask why each permission is needed. Use the wording below.

### `storage`
> Used to cache scholarly metadata lookups in IndexedDB (reducing repeated API
> calls), store per-tab lookup state in `chrome.storage.session`, and persist
> user settings (polite-pool email, optional OpenAlex API key, optional library
> proxy prefix, banner/list-badge toggles, and dismissed domains) in
> `chrome.storage.sync`. No data leaves the browser via this permission.

### `activeTab`
> Used by the toolbar popup to read the active tab's id and URL so the popup
> can display lookup results, trigger a manual refresh, or build a library
> proxy link when the user clicks the extension icon.

### Host permissions (`api.unpaywall.org`, `api.crossref.org`, `api.biorxiv.org`, `www.ebi.ac.uk/europepmc/*`, `api.semanticscholar.org`, `export.arxiv.org`, `api.openalex.org`, `huggingface.co/api/papers/*`)
> The extension sends only scholarly identifiers (DOI, arXiv ID, or PMID — or
> article title and first author when a scholarly page lacks an ID) to these
> public APIs. No page content, browsing history, or user identifier is sent.
> Each service provides information the others do not:
>
> - Unpaywall: authoritative open-access status and repository PDF locations.
> - Crossref: preprint/published relations, Retraction Watch and correction
>   notices (`updated-by`), open peer-review links (`has-review`), and full
>   bibliographic metadata.
> - OpenAlex: OA/preprint locations, field-normalized citation percentiles,
>   FWCI, yearly citation trends, retraction flags, abstracts, and single-call
>   batched lookups for search and reference-list pills.
> - bioRxiv / medRxiv: direct published↔preprint DOI mapping, preprint version
>   history, and preprint abstracts.
> - Europe PMC: PMID resolution, PubMed Central full text, preprint links, and
>   comment/retraction notices.
> - Semantic Scholar: arXiv ID mapping, open-access PDFs, and influential
>   citation counts.
> - arXiv: published journal DOI, latest version number, and abstract for arXiv
>   preprints.
> - Hugging Face Papers: community upvotes, discussion counts, and linked code
>   repositories for arXiv papers (queried only when an arXiv ID is present).

### Content script match `<all_urls>`
> Scholarly articles and preprints are hosted on thousands of publisher and
> institutional domains; a hard-coded list would silently fail on unlisted
> venues. The content script checks for scholarly metadata (citation_doi,
> citation_arxiv_id, citation_pmid, DC.Identifier, JSON-LD ScholarlyArticle,
> scholarly URL patterns, or supported search/reference lists) and bails
> immediately on all other pages without contacting any external service.

---

## Data use disclosures (Chrome Web Store data privacy form)

When prompted, declare:

- "What user data does your extension collect or use?"
  > **Website content** — limited to scholarly metadata (DOI, arXiv ID, PMID,
  > and on ID-less scholarly pages the title and authors) extracted only from
  > scholarly article, preprint, and search/reference list pages.
- "How is the data used?"
  > To check open-access status, find linked preprints or peer-reviewed
  > versions, display citation/retraction metadata, and render inline list
  > badges. Data is sent only to the public scholarly APIs listed in the
  > privacy policy.
- "Is the data sold or transferred to third parties?"
  > **No.**
- "Is the data used or transferred for purposes unrelated to the
  extension's single purpose?"
  > **No.**
- Certifications:
  > Yes to all three (data not sold, only used for the stated purpose,
  > data is not used for creditworthiness or lending).

---

## Privacy policy URL

> https://github.com/rustlab1/find-preprint-extension/blob/main/PRIVACY.md

---

## Support / homepage URL

> https://github.com/rustlab1/find-preprint-extension

---

## Screenshots checklist

The store requires 1–5 screenshots, each 1280×800 or 640×400 PNG/JPEG.
Suggested set:

1. Paywalled Nature article with `PP` badge, popup showing preprint, citation
   sparkline, abstract diff, and BibTeX/APA/RIS buttons.
2. bioRxiv preprint page with `PUB` badge and popup linking to the
   peer-reviewed version + PreprintPaperTracker link.
3. Retracted paper showing crimson `RET` badge and retraction alert banner.
4. PubMed search results with inline citation, preprint, and free-PDF pills.
5. Settings page (library proxy, OpenAlex key, and toggles).
