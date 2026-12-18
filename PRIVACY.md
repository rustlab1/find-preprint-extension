# Privacy Policy — Find Preprint

_Last updated: 2026-12-18_

This policy describes version 0.2.0. For version 0.1.0, see the [previous policy](https://github.com/rustlab1/find-preprint-extension/blob/0225744/PRIVACY.md).

Find Preprint is a Chrome extension that helps you find freely available
preprints or open-access PDFs for paywalled journal articles, links preprints
to their peer-reviewed published versions, and surfaces scholarly impact and
retraction metadata. This page describes exactly what data the extension
handles and where it is sent.

## What data leaves your browser

When the extension detects a scholarly article, PubMed record, preprint, or supported scholarly list page, it sends the paper's identifier (DOI, arXiv ID, or PubMed PMID) or, on scholarly pages without an identifier, the article title and first author to public scholarly APIs. Some requests also include a contact email or an optional user-supplied OpenAlex API key, as described below. These requests do not include browsing history or page content beyond the identifier, title, or first author.

The endpoints contacted are:

| Service | URL | What is sent | Why |
| --- | --- | --- | --- |
| Unpaywall | `api.unpaywall.org` | DOI + a polite-pool email | Open-access status and free PDF locations |
| Crossref | `api.crossref.org` | DOI or scholarly title | Preprint/published relations, retraction & correction notices (incl. Retraction Watch), open peer-review links, citations, bibliographic metadata |
| OpenAlex | `api.openalex.org` | DOI(s), PMID(s), or arXiv ID (+ polite-pool email or optional user API key) | OA & preprint locations, citation counts, field-normalized percentiles, FWCI, yearly citation trends, retraction flags, abstracts, and batched list-page badges |
| bioRxiv / medRxiv | `api.biorxiv.org` | DOI | Direct published↔preprint mapping, version history, and preprint abstracts |
| Europe PMC | `www.ebi.ac.uk/europepmc` | DOI, PMID, or internal preprint id | Preprint/published links, PubMed Central full text, and retraction/correction notices |
| Semantic Scholar | `api.semanticscholar.org` | DOI or arXiv ID | Linked arXiv IDs, open-access PDF links, and influential citation counts |
| arXiv | `export.arxiv.org` | arXiv ID | Published journal DOI, latest version number, and abstract for arXiv preprints |
| Hugging Face Papers | `huggingface.co/api/papers` | arXiv ID (only when an arXiv ID is present) | Community upvotes, discussion count, and linked code repositories |

The polite-pool email is included with Unpaywall, Crossref, and OpenAlex
requests per their terms of use. The extension defaults to a project email
(`find.the.preprint@gmail.com`); you can replace it (or optionally supply your
own OpenAlex API key) in the Settings page.

External links you explicitly click inside the popup (such as PreprintPaperTracker,
PubPeer, Sciety, OpenAlex citing works, Google Scholar, or your configured
university library proxy) open in a new tab only when you click them — no
background requests are sent to those sites.

## Data storage

- **Lookup results** are cached in the browser's IndexedDB (30 days for
  articles and published preprints; 7 days for unpublished preprints and
  list-page batch entries) to avoid repeated API calls. You can clear this
  cache from the Settings page.
- **Per-tab state** is stored temporarily in `chrome.storage.session` and
  cleared automatically when tabs navigate or close.
- **Settings** (contact email, optional OpenAlex API key, optional library
  proxy prefix, banner/list-badge toggles, and dismissed domains) are stored
  via `chrome.storage.sync`, which Chrome may sync across your signed-in
  browsers if you have sync enabled. The contact email and optional API key may be included in requests as described above.

## What data is NOT collected

- No page content beyond scholarly identifiers (DOI, arXiv ID, PMID) or the
  scholarly article title/first author when no identifier is present.
- No browsing history, cookies, or form data.

- No analytics or telemetry of any kind.
- No advertising identifiers.

## Pages where the extension runs

The extension's content script runs on web pages in order to detect scholarly
metadata across thousands of publisher domains, but it sends data to the APIs
above **only** when the page is recognized as a scholarly article, preprint,
PubMed record, or a supported search/reference list (PubMed search, Google
Scholar, bioRxiv/medRxiv listings, or article reference lists with `doi.org`
links). Non-scholarly pages (such as news articles or general websites) fail
the scholarly metadata check and contact no external services.

## Third-party privacy policies

Each API has its own terms and privacy policy:

- Unpaywall: https://unpaywall.org/legal/privacy
- Crossref: https://www.crossref.org/operations-and-sustainability/privacy/
- OpenAlex: https://openalex.org/about#privacy
- bioRxiv / medRxiv: https://www.biorxiv.org/about/FAQ
- Europe PMC: https://europepmc.org/Help#privacy
- Semantic Scholar: https://www.semanticscholar.org/about/privacy
- arXiv: https://info.arxiv.org/help/policies/privacy_policy.html
- Hugging Face: https://huggingface.co/privacy

## Source code and contact

Find Preprint is open source under the MIT license. The full source code
is available at https://github.com/rustlab1/find-preprint-extension.
For privacy questions, open an issue on the repository.
