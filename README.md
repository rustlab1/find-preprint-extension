# Find Preprint

Chrome extension that works bidirectionally across journal articles, PubMed
records, and preprint servers:

- **On a journal article or PubMed page**: checks whether the paper is open
  access, and if it is paywalled, finds a freely available preprint (bioRxiv,
  medRxiv, arXiv, ChemRxiv, Research Square, etc.) or green open-access PDF
  (PubMed Central, institutional repositories), plus optional one-click access
  through your university library proxy.
- **On a preprint page**: tells you that you're viewing the preprint, links
  directly to the peer-reviewed published version when one exists, and warns
  you if a newer preprint version has been posted.
- **Research context in the popup**: citation counts & 5-year trend sparkline,
  field-normalized rank & FWCI (OpenAlex), influential citations (Semantic
  Scholar), Hugging Face Papers upvotes & code links for arXiv papers,
  retraction/correction alerts (Crossref Retraction Watch, OpenAlex, Europe
  PMC), live preprint-vs.-published abstract diff (+ deep-link to
  [PreprintPaperTracker](https://rustlab1.github.io/PreprintPaperTracker/browser.html)),
  one-click BibTeX / APA / RIS citations, and quick links to open peer reviews,
  PubPeer, and Sciety.
- **Search & reference list badges**: adds compact citation, preprint, free
  PDF, published-status, and retraction pills on PubMed search results, Google
  Scholar, bioRxiv/medRxiv listings, and article reference lists via a single
  batched OpenAlex request.

## How it works

1. A content script extracts the page's DOI, arXiv ID, PubMed PMID, viewed
   preprint version, and (on scholarly pages) title/authors, with SPA route
   watching and a short hydration retry for dynamic publisher pages.
2. The service worker routes the lookup based on context:
   - **Article / PubMed pages**: queries Unpaywall, Crossref, OpenAlex,
     bioRxiv/medRxiv, Europe PMC, Semantic Scholar, and Hugging Face Papers
     (when an arXiv ID is present), falling back to a Crossref `posted-content`
     title match (Jaccard > 0.85, marked "likely match").
   - **Preprint pages**: queries bioRxiv/medRxiv (published link + full version
     history), Crossref (`is-preprint-of`), OpenAlex, Europe PMC, arXiv Atom
     API, Semantic Scholar, and Hugging Face Papers, falling back to a Crossref
     `journal-article` title + author match, then enriches the published DOI
     with OA status, metrics, biblio, and retraction notices.
3. Results are cached in IndexedDB (`v3` schema: 30 days for articles and
   published preprints; 7 days for unpublished preprints and batch pills). You
   can bypass the cache anytime with the `↻` refresh button in the popup.
4. The extension toolbar badge updates immediately (`…` while loading, then
   `RET` / `PUB` / `PRE` / `OA` / `PP` / `PDF` / `🔒`).
5. On paywalled articles with a free preprint or PDF (or on any retracted
   paper), a slim dismissible banner is injected at the top of the page.

### Flow

```mermaid
flowchart TD
    A[Scholarly page] --> B[Extract DOI / arXiv ID / PMID]
    B --> C{Preprint page?}
    C -- Yes --> D[bioRxiv · Crossref · OpenAlex · arXiv · Europe PMC · S2 · HF]
    D --> E{Published?}
    E -- Yes --> F[PUB badge + peer-reviewed link + abstract diff]
    E -- No --> G[PRE badge + newer version alert if any]
    C -- No --> H[Unpaywall · Crossref · OpenAlex · bioRxiv · Europe PMC · S2 · HF]
    H --> I{Outcome}
    I -- Retracted --> R[RET crimson badge + retraction warning]
    I -- Open access --> J[OA badge + optional bonus preprint]
    I -- Paywalled + preprint --> K[PP badge + preprint banner]
    I -- Paywalled + green PDF --> L[PDF badge + free full-text banner]
    I -- Paywalled + none --> M[Lock badge + optional library proxy]
```

### Badge states

| Badge | Color | Meaning |
| --- | --- | --- |
| `RET` | Crimson | Retraction notice recorded (takes priority) |
| `PUB` | Teal | Viewing a preprint; peer-reviewed version found |
| `PRE` | Slate | Viewing a preprint; no peer-reviewed version found yet |
| `OA` | Green | Journal article is open access |
| `PP` | Blue | Paywalled journal article; preprint found |
| `PDF` | Green | Paywalled journal article; free PDF/PMC/repository copy found |
| `🔒` | Red | Paywalled journal article; no free copy found |
| `…` | Gray | Lookup in progress |
| empty | — | No scholarly article detected on this page |

## Install in Chrome

The extension is not yet on the Chrome Web Store, so for now it has to be
loaded manually. The process takes about a minute.

### 1. Download the code

The simplest path:

1. On the [repo page](https://github.com/rustlab1/find-preprint-extension),
   click the green **Code** button.
2. Choose **Download ZIP**.
3. Open your Downloads folder and **unzip** the file. You'll get a folder
   named `find-preprint-extension-main` (or similar). Move it somewhere you
   won't accidentally delete (e.g. `~/Documents/`). Chrome will need this
   folder to stick around as long as the extension is installed.

If you use `git`, you can `git clone https://github.com/rustlab1/find-preprint-extension.git` instead.

### 2. Open Chrome's extensions page

In a new Chrome tab, type `chrome://extensions` and press Enter. (You can also
get there via the three-dot menu in the top right: **Extensions → Manage
Extensions**.)

### 3. Turn on Developer mode

In the top-right corner of the extensions page, flip the **Developer mode**
toggle to **on**. Three new buttons appear: *Load unpacked*, *Pack
extension*, *Update*.

> Developer mode is needed because the extension hasn't been published to the
> Chrome Web Store yet. It's a standard step, not a security risk for code
> you trust.

### 4. Load the extension

1. Click **Load unpacked**.
2. In the file picker, navigate to and select the **unzipped folder** from
   step 1. Pick the folder itself, not a file inside it. The folder you
   choose must contain `manifest.json` directly.
3. The Find Preprint card should now appear on the extensions page.

### 5. Pin the icon (recommended)

Chrome hides extension icons by default. To keep Find Preprint visible:

1. Click the **puzzle-piece icon** to the right of the address bar.
2. Find **Find Preprint** in the list.
3. Click the **pin icon** next to it. The Find Preprint icon now stays in
   the toolbar.

### 6. Try it

Open one of the [test pages](#test-pages-to-try) below and watch the toolbar
badge update. Click the icon for full details, metrics, citations, and abstract
comparison.

### Updating the extension later

When a new version is released:

1. Re-download the ZIP from GitHub and **replace** the unzipped folder
   (keeping the same path).
2. Go back to `chrome://extensions` and click the **circular reload arrow**
   on the Find Preprint card.

If you used `git clone`, just run `git pull` in the folder, then click the
reload arrow.

### Troubleshooting

- **"This extension may have been corrupted"**: Chrome shows this if any
  file is missing. Re-download the ZIP, replace the folder, and reload.
- **No icon appears in the toolbar**: see step 5 above (pin the icon).
- **Icon has no badge on a paper**: the page might not expose a DOI/PMID in its
  metadata, or it hydrated late. Click the popup's `↻` refresh button or
  reload the page once.
- **Want to remove it**: on `chrome://extensions`, click **Remove** on the
  Find Preprint card. Nothing else gets left behind.

## Test pages to try

- Paywalled article, preprint on Research Square:
  https://www.nature.com/articles/s41593-026-02272-6
- bioRxiv preprint with peer-reviewed publication (`PUB` badge + abstract diff +
  PreprintPaperTracker link):
  https://www.biorxiv.org/content/10.1101/2024.04.03.588020v2
- Open access article (no preprint linked):
  https://elifesciences.org/articles/76577
- Open access article with preprint (bonus link):
  https://elifesciences.org/articles/98992
- arXiv-backed CS paper on a publisher site (with Hugging Face / citation metrics):
  https://dl.acm.org/doi/10.1145/3442188.3445922
- PubMed search results (inline list badges):
  https://pubmed.ncbi.nlm.nih.gov/?term=crispr

## Settings

Click the extension icon, then "Settings", or right-click the icon →
"Options".

- **Unpaywall & OpenAlex contact email**: defaults to
  `find.the.preprint@gmail.com`. Used as a polite-pool contact only.
- **OpenAlex API key (optional)**: single lookups work without a key; adding a
  free OpenAlex key increases daily quota for list-page batch badges.
- **Library proxy URL prefix (optional)**: e.g.
  `https://ezproxy.example.edu/login?url=` or an OpenAthens redirector. Adds an
  "Open via library proxy" button in the popup for paywalled papers.
- **Paywall banner toggle**: on by default; injects only on paywalled pages
  when a preprint or free PDF exists (dismissible per-domain for 30 days).
- **Retraction warning banner toggle**: on by default; shows a top warning bar
  when a paper has a recorded retraction notice.
- **Search & reference list badges toggle**: on by default; adds inline pills
  on PubMed search, Google Scholar, bioRxiv/medRxiv listings, and reference
  lists.
- **Clear cache**: empties the IndexedDB cache.
- **Reset dismissed sites**: brings back paywall banners on domains where you
  clicked "×".

## Privacy

- Only the article identifier (DOI, arXiv ID, or PubMed PMID — or, on scholarly
  pages lacking an ID, the title and first author) leaves the browser.
- Endpoints contacted: `api.unpaywall.org`, `api.crossref.org`,
  `api.biorxiv.org`, `www.ebi.ac.uk/europepmc`, `api.semanticscholar.org`,
  `export.arxiv.org`, `api.openalex.org`, and `huggingface.co/api/papers`.
- No analytics, no telemetry, no user identifier, no browsing history.

Full policy: see [PRIVACY.md](PRIVACY.md).

## Tests & release packaging

Run the unit test suite (requires Node.js 22+, zero npm dependencies):

```
node --test test/*.test.js
```

To produce a Chrome Web Store upload zip:

```
./scripts/package.sh
```

This writes `find-preprint-v{version}.zip` containing only the files Chrome
needs to run the extension. Listing copy and permission justifications are in
[STORE_LISTING.md](STORE_LISTING.md); release notes are in
[CHANGELOG.md](CHANGELOG.md).

## Layout

```
manifest.json
src/
  background.js            service worker, lookup orchestration, badge, per-tab state
  content_script.js        DOI/PMID/arXiv extraction, SPA watcher, banners, list badges
  popup.html/.css/.js      toolbar popup UI (live loading, metrics, diff, cite, links)
  options.html/.js         settings page
  banner.css               injected banner styles (preprint, free PDF, retraction)
  list_badges.css          inline pill styles for search & reference lists
  lib/
    doi_extractor.js       meta-tag / JSON-LD / URL / PubMed / version extraction
    cache.js               IndexedDB cache with configurable TTL
    preprint_hosts.js      known preprint servers + DOI/host classifiers (incl. openRxiv)
    lookup_chain.js        bidirectional article/preprint lookup + batch OpenAlex runner
    metrics.js             popularity metrics & integrity notice merger
    citation_formatter.js  BibTeX, APA 7th, and RIS citation formatters
    abstract_diff.js       word-level LCS abstract diff + PreprintPaperTracker URL helper
    list_enhancer.js       inline badges for PubMed, Google Scholar, preprint & ref lists
    api_unpaywall.js
    api_crossref.js
    api_biorxiv.js
    api_europepmc.js
    api_semanticscholar.js
    api_arxiv.js
    api_openalex.js
    api_huggingface.js
    api_titlesearch.js
test/                      Node.js unit tests (zero external dependencies)
icons/                     toolbar icons
```
