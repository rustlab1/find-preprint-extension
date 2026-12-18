import { formatCompactNumber, popularityBadgeLabel } from "./lib/metrics.js";
import { formatBibtex, formatApa, formatRis } from "./lib/citation_formatter.js";
import { computeAbstractDiff } from "./lib/abstract_diff.js";

const SVG_NS = "http://www.w3.org/2000/svg";

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function getResultForTab(tabId) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ type: "popup-get-result", tabId }, (res) => {
      resolve(res || null);
    });
  });
}

async function getPopupOptions() {
  const o = await chrome.storage.sync.get({ proxyPrefix: "" });
  return {
    proxyPrefix: (o.proxyPrefix && o.proxyPrefix.trim()) || "",
  };
}

function safeHref(url) {
  if (!url) return null;
  const s = String(url).trim();
  if (/^https?:\/\//i.test(s)) return s;
  return null;
}

function buildProxyUrl(prefix, targetUrl) {
  const cleanPrefix = safeHref(prefix);
  const cleanTarget = safeHref(targetUrl);
  if (!cleanPrefix || !cleanTarget) return null;
  if (cleanPrefix.includes("{url}")) {
    return cleanPrefix.replace(/\{url\}/g, encodeURIComponent(cleanTarget));
  }
  if (/openathens/i.test(cleanPrefix)) {
    return `${cleanPrefix}${encodeURIComponent(cleanTarget)}`;
  }
  return `${cleanPrefix}${cleanTarget}`;
}

function el(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null) continue;
    if (k === "class") e.className = v;
    else if (k === "disabled") e.disabled = Boolean(v);
    else if (k.startsWith("on")) e.addEventListener(k.slice(2).toLowerCase(), v);
    else e.setAttribute(k, String(v));
  }
  for (const c of children) {
    if (c == null || c === false) continue;
    e.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
  }
  return e;
}

function linkButton(label, url, className = "btn") {
  const href = safeHref(url);
  if (!href) return null;
  return el(
    "a",
    {
      class: className,
      href,
      target: "_blank",
      rel: "noopener noreferrer",
    },
    label
  );
}

function makeCopyButton(label, getText, className = "btn secondary") {
  const btn = el("button", { class: className, type: "button" }, label);
  let timer = null;
  btn.addEventListener("click", async () => {
    const text = typeof getText === "function" ? getText() : getText;
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      btn.textContent = "Copied";
      clearTimeout(timer);
      timer = setTimeout(() => {
        btn.textContent = label;
      }, 1200);
    } catch {
      // ignore clipboard errors
    }
  });
  return btn;
}

function formatPreprintVersion(version) {
  if (!version) return null;
  const s = String(version).trim();
  if (/^\d+$/.test(s)) return `v${s}`;
  if (/^v\d+$/i.test(s)) return s.toLowerCase();
  return null;
}

function renderIntegrityAlert(root, integrity) {
  if (!integrity) return;
  const hasRetraction = Boolean(integrity.retracted);
  const hasEoc = !hasRetraction && Boolean(integrity.expressionOfConcern);
  const hasCorrection = !hasRetraction && !hasEoc && Boolean(integrity.correction);
  if (!hasRetraction && !hasEoc && !hasCorrection) return;

  const cls = hasRetraction
    ? "alert alert-danger"
    : hasEoc
      ? "alert alert-warn"
      : "alert alert-info";
  const heading = hasRetraction
    ? "Retracted"
    : hasEoc
      ? "Expression of concern"
      : "Correction published";
  const matchingKind = hasRetraction
    ? "retraction"
    : hasEoc
      ? "expression-of-concern"
      : "correction";

  const notices = (integrity.notices || []).filter((n) => n.kind === matchingKind);
  const box = el("div", { class: cls });
  box.appendChild(el("div", { class: "alert-title" }, heading));

  if (notices.length) {
    const first = notices[0];
    const parts = [first.label || heading];
    if (first.date) parts.push(first.date);
    if (first.source) parts.push(first.source);
    const body = el("div", {}, parts.join(" · "));
    const noticeHref = safeHref(first.url);
    if (noticeHref) {
      body.appendChild(document.createTextNode(" "));
      body.appendChild(
        el(
          "a",
          {
            class: "alert-link",
            href: noticeHref,
            target: "_blank",
            rel: "noopener noreferrer",
          },
          "View notice ↗"
        )
      );
    }
    box.appendChild(body);
  } else {
    box.appendChild(
      el(
        "div",
        {},
        hasRetraction
          ? "Indexed metadata flags this work as retracted."
          : hasEoc
            ? "An expression of concern has been issued for this work."
            : "A correction or erratum has been published for this work."
      )
    );
  }

  root.appendChild(box);
}

function renderVersionAlert(root, versionInfo) {
  if (!versionInfo?.hasNewer || !versionInfo.latestVersion) return;
  const box = el("div", { class: "alert alert-warn" });
  box.appendChild(el("div", { class: "alert-title" }, "Newer preprint version"));
  const dateSuffix = versionInfo.latestDate ? ` (${versionInfo.latestDate})` : "";
  box.appendChild(
    el(
      "div",
      {},
      `Version v${versionInfo.latestVersion} is available${dateSuffix} — you're viewing v${versionInfo.viewedVersion}.`
    )
  );
  if (safeHref(versionInfo.latestUrl)) {
    box.appendChild(
      el(
        "div",
        { class: "row" },
        linkButton(`Open v${versionInfo.latestVersion}`, versionInfo.latestUrl, "btn warn-btn compact")
      )
    );
  }
  root.appendChild(box);
}

function renderPreprintPage(root, r, opts) {
  const statusRow = el("div", { class: "row" });
  statusRow.appendChild(el("span", { class: "pill preprint" }, "PREPRINT"));
  if (r.published) {
    statusRow.appendChild(el("span", { class: "pill published" }, "PEER-REVIEWED"));
    if (r.published.confidence === "likely") {
      statusRow.appendChild(el("span", { class: "pill likely" }, "LIKELY MATCH"));
    }
  }
  if (r.integrity?.retracted) {
    statusRow.appendChild(el("span", { class: "pill retracted" }, "RETRACTED"));
  }
  root.appendChild(statusRow);

  renderIntegrityAlert(root, r.integrity);
  renderVersionAlert(root, r.versionInfo);

  const sec = el("div", { class: "section" });
  if (r.published) {
    sec.appendChild(el("h3", {}, "Peer-reviewed version"));
    const note =
      r.published.confidence === "likely"
        ? "You're viewing the preprint. A likely peer-reviewed version was found."
        : "You're viewing the preprint. A peer-reviewed version of this work is published.";
    sec.appendChild(el("div", { class: "note" }, note));

    const meta = [];
    if (r.published.journal) meta.push(r.published.journal);
    if (r.published.date) meta.push(r.published.date);
    if (r.published.oa === true) meta.push("Open access");
    else if (r.published.oa === false) meta.push("Paywalled");
    if (meta.length) {
      sec.appendChild(el("div", { class: "meta" }, meta.join(" · ")));
    }

    const actions = el(
      "div",
      { class: "row" },
      linkButton("Open peer-reviewed version", r.published.url, "btn"),
      makeCopyButton("Copy link", r.published.url),
      r.published.doi ? makeCopyButton("Copy DOI", r.published.doi) : null
    );
    sec.appendChild(actions);

    if (r.published.oa === false) {
      const altRow = el("div", { class: "row" });
      if (r.freeAccess) {
        const freeUrl = r.freeAccess.pdfUrl || r.freeAccess.url;
        const freeLabel = r.freeAccess.pdfUrl
          ? `Open free PDF (${r.freeAccess.source})`
          : `Open via ${r.freeAccess.source}`;
        altRow.appendChild(linkButton(freeLabel, freeUrl, "btn oa-btn compact"));
      }
      const proxied = buildProxyUrl(opts.proxyPrefix, r.published.url);
      if (proxied) {
        altRow.appendChild(linkButton("Open via library proxy", proxied, "btn secondary compact"));
      }
      if (altRow.childNodes.length) sec.appendChild(altRow);
    }
  } else {
    sec.appendChild(el("h3", {}, "Preprint"));
    const serverLabel =
      r.preprintServer && r.preprintServer !== "Preprint"
        ? ` on ${r.preprintServer}`
        : "";
    sec.appendChild(
      el(
        "div",
        { class: "empty" },
        `You're viewing the preprint${serverLabel}. No peer-reviewed version was found yet.`
      )
    );
    if (r.versionInfo?.latestVersion && !r.versionInfo.hasNewer) {
      const vParts = [`Version v${r.versionInfo.viewedVersion || r.versionInfo.latestVersion}`];
      if (r.versionInfo.versionCount > 1) vParts.push(`of ${r.versionInfo.versionCount}`);
      if (r.versionInfo.latestDate) vParts.push(`· ${r.versionInfo.latestDate}`);
      sec.appendChild(el("div", { class: "meta", style: "margin-top:6px;" }, vParts.join(" ")));
    }
  }
  root.appendChild(sec);
}

function renderArticlePage(root, r, opts, pageUrl) {
  const statusRow = el("div", { class: "row" });
  if (r.oa) {
    statusRow.appendChild(el("span", { class: "pill oa" }, "OPEN ACCESS"));
  } else if (r.doi || r.pmid) {
    statusRow.appendChild(el("span", { class: "pill paywall" }, "PAYWALLED"));
  }
  if (r.preprint) {
    statusRow.appendChild(el("span", { class: "pill preprint" }, "PREPRINT FOUND"));
    if (r.preprint.confidence === "likely") {
      statusRow.appendChild(el("span", { class: "pill likely" }, "LIKELY MATCH"));
    }
  } else if (!r.oa && r.freeAccess) {
    statusRow.appendChild(
      el("span", { class: "pill oa" }, r.freeAccess.pdfUrl ? "FREE PDF" : "FREE COPY")
    );
  }
  if (r.integrity?.retracted) {
    statusRow.appendChild(el("span", { class: "pill retracted" }, "RETRACTED"));
  }
  root.appendChild(statusRow);

  renderIntegrityAlert(root, r.integrity);

  const sec = el("div", { class: "section" });
  const proxyTarget = pageUrl || (r.doi ? `https://doi.org/${r.doi}` : null);
  const proxiedUrl = !r.oa ? buildProxyUrl(opts.proxyPrefix, proxyTarget) : null;

  if (r.oa && !r.preprint) {
    sec.appendChild(el("h3", {}, "Open access"));
    sec.appendChild(
      el(
        "div",
        { class: "empty" },
        "This article is open access, so a preprint is not needed."
      )
    );
    const oaUrl = r.freeAccess?.pdfUrl || r.bestOaUrl || r.freeAccess?.url;
    if (oaUrl) {
      sec.appendChild(
        el(
          "div",
          { class: "row", style: "margin-top:8px;" },
          linkButton(r.freeAccess?.pdfUrl ? "Open free PDF" : "Open free version", oaUrl, "btn oa-btn")
        )
      );
    }
  } else if (r.preprint) {
    sec.appendChild(el("h3", {}, r.oa ? "Preprint (bonus)" : "Preprint"));
    const meta = [r.preprint.server];
    const ver = formatPreprintVersion(r.preprint.version);
    if (ver) meta.push(ver);
    if (r.preprint.date) meta.push(r.preprint.date);
    sec.appendChild(el("div", { class: "meta" }, meta.join(" · ")));

    const preRow = el(
      "div",
      { class: "row" },
      linkButton("Open preprint", r.preprint.url, "btn"),
      r.preprint.pdfUrl && r.preprint.pdfUrl !== r.preprint.url
        ? linkButton("PDF", r.preprint.pdfUrl, "btn secondary")
        : null,
      makeCopyButton("Copy link", r.preprint.url),
      r.preprint.doi ? makeCopyButton("Copy DOI", r.preprint.doi) : null
    );
    sec.appendChild(preRow);

    if (!r.oa && (r.freeAccess || proxiedUrl)) {
      const altRow = el("div", { class: "row" });
      if (r.freeAccess) {
        const freeUrl = r.freeAccess.pdfUrl || r.freeAccess.url;
        const freeLabel = r.freeAccess.pdfUrl
          ? `Open free PDF (${r.freeAccess.source})`
          : `Open via ${r.freeAccess.source}`;
        altRow.appendChild(linkButton(freeLabel, freeUrl, "btn oa-btn compact"));
      }
      if (proxiedUrl) {
        altRow.appendChild(linkButton("Open via library proxy", proxiedUrl, "btn secondary compact"));
      }
      if (altRow.childNodes.length) sec.appendChild(altRow);
    }
  } else if (r.freeAccess) {
    sec.appendChild(el("h3", {}, "Free full text"));
    const verNote = r.freeAccess.version ? ` (${r.freeAccess.version})` : "";
    sec.appendChild(
      el(
        "div",
        { class: "note" },
        `No preprint found, but a free copy is available via ${r.freeAccess.source}${verNote}.`
      )
    );
    const freeUrl = r.freeAccess.pdfUrl || r.freeAccess.url;
    sec.appendChild(
      el(
        "div",
        { class: "row" },
        linkButton(r.freeAccess.pdfUrl ? "Open free PDF" : "Open free copy", freeUrl, "btn oa-btn"),
        makeCopyButton("Copy link", freeUrl),
        proxiedUrl ? linkButton("Library proxy", proxiedUrl, "btn secondary") : null
      )
    );
  } else if (r.bestOaUrl) {
    sec.appendChild(el("h3", {}, "Free version"));
    sec.appendChild(
      el(
        "div",
        { class: "note" },
        "No preprint found, but a free version is available."
      )
    );
    sec.appendChild(
      el(
        "div",
        { class: "row" },
        linkButton("Open free version", r.bestOaUrl, "btn oa-btn"),
        proxiedUrl ? linkButton("Library proxy", proxiedUrl, "btn secondary") : null
      )
    );
  } else {
    sec.appendChild(el("h3", {}, "No preprint found"));
    const sources = (r.sources || []).length
      ? `Checked ${(r.sources || []).join(", ")}.`
      : "No metadata sources responded.";
    sec.appendChild(el("div", { class: "empty" }, sources));
    if (proxiedUrl) {
      sec.appendChild(
        el(
          "div",
          { class: "row", style: "margin-top:8px;" },
          linkButton("Open via library proxy", proxiedUrl, "btn secondary")
        )
      );
    }
  }
  root.appendChild(sec);
}

function buildSparklineSvg(countsByYear) {
  const rows = countsByYear.slice(-5);
  if (rows.length < 2) return null;
  const max = Math.max(...rows.map((d) => d.count), 1);

  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "sparkline-svg");
  svg.setAttribute("viewBox", "0 0 200 30");
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("role", "img");
  svg.setAttribute(
    "aria-label",
    `Citations per year from ${rows[0].year} to ${rows[rows.length - 1].year}`
  );

  const n = rows.length;
  const gap = 4;
  const barW = (200 - gap * (n - 1)) / n;

  rows.forEach((d, idx) => {
    const h = Math.max(2, Math.round((d.count / max) * 26));
    const x = idx * (barW + gap);
    const y = 28 - h;
    const rect = document.createElementNS(SVG_NS, "rect");
    rect.setAttribute("x", x.toFixed(1));
    rect.setAttribute("y", String(y));
    rect.setAttribute("width", barW.toFixed(1));
    rect.setAttribute("height", String(h));
    rect.setAttribute("rx", "2");
    rect.setAttribute("fill", idx === n - 1 ? "#1565c0" : "#90b4df");

    const title = document.createElementNS(SVG_NS, "title");
    title.textContent = `${d.year}: ${d.count.toLocaleString()} citations`;
    rect.appendChild(title);
    svg.appendChild(rect);
  });

  const wrap = el("div", { class: "sparkline-wrap" });
  wrap.appendChild(
    el(
      "div",
      { class: "sparkline-head" },
      el("span", {}, `Citations by year (${rows[0].year}–${rows[n - 1].year})`),
      el("span", {}, `Peak: ${formatCompactNumber(max)}/yr`)
    )
  );
  wrap.appendChild(svg);
  return wrap;
}

function renderMetricsSection(root, r) {
  const m = r.metrics;
  if (!m) return;

  const sec = el("div", { class: "section" });
  sec.appendChild(el("h3", {}, "Impact & popularity"));

  const grid = el("div", { class: "metrics-grid" });

  if (typeof m.citations === "number") {
    const citedUrl =
      safeHref(m.citedByUrl) ||
      (r.doi || r.title
        ? `https://scholar.google.com/scholar?q=${encodeURIComponent(r.doi || r.title)}`
        : null);
    const label = `${formatCompactNumber(m.citations)} citation${m.citations === 1 ? "" : "s"}`;
    const chip = citedUrl
      ? el(
          "a",
          {
            class: "stat-chip",
            href: citedUrl,
            target: "_blank",
            rel: "noopener noreferrer",
            title: `${m.citations.toLocaleString()} citations — view citing works`,
          },
          el("strong", {}, formatCompactNumber(m.citations)),
          `citation${m.citations === 1 ? "" : "s"} ↗`
        )
      : el("span", { class: "stat-chip", title: label }, el("strong", {}, formatCompactNumber(m.citations)), "citations");
    grid.appendChild(chip);
  }

  if (typeof m.influentialCitations === "number" && m.influentialCitations > 0) {
    grid.appendChild(
      el(
        "span",
        {
          class: "stat-chip",
          title: `${m.influentialCitations.toLocaleString()} highly influential citations (Semantic Scholar)`,
        },
        el("strong", {}, formatCompactNumber(m.influentialCitations)),
        "influential"
      )
    );
  }

  const badge = popularityBadgeLabel(m);
  if (badge) {
    grid.appendChild(
      el(
        "span",
        {
          class: "pill rank",
          title: "Field- and year-normalized citation rank (OpenAlex)",
        },
        badge
      )
    );
  }

  if (typeof m.fwci === "number" && Number.isFinite(m.fwci)) {
    grid.appendChild(
      el(
        "span",
        {
          class: "stat-chip",
          title: `Field-Weighted Citation Impact: ${m.fwci}× the global average for this field and year`,
        },
        "FWCI",
        el("strong", {}, `${m.fwci}×`)
      )
    );
  }

  if (typeof m.hfUpvotes === "number") {
    const hfText =
      m.hfComments > 0
        ? `${m.hfUpvotes} upvotes · ${m.hfComments} comments`
        : `${m.hfUpvotes} upvote${m.hfUpvotes === 1 ? "" : "s"}`;
    const hfHref = safeHref(m.hfUrl);
    if (hfHref) {
      grid.appendChild(
        el(
          "a",
          {
            class: "stat-chip hf",
            href: hfHref,
            target: "_blank",
            rel: "noopener noreferrer",
            title: "Hugging Face Daily Papers community engagement",
          },
          `HF ${hfText} ↗`
        )
      );
    } else {
      grid.appendChild(el("span", { class: "stat-chip hf" }, `HF ${hfText}`));
    }
  }

  if (safeHref(m.githubRepo)) {
    grid.appendChild(
      el(
        "a",
        {
          class: "stat-chip code",
          href: safeHref(m.githubRepo),
          target: "_blank",
          rel: "noopener noreferrer",
          title: "Linked code repository",
        },
        "Code ↗"
      )
    );
  }

  if (grid.childNodes.length) sec.appendChild(grid);

  if (Array.isArray(m.countsByYear) && m.countsByYear.length >= 2) {
    const spark = buildSparklineSvg(m.countsByYear);
    if (spark) sec.appendChild(spark);
  }

  if (sec.childNodes.length > 1) {
    root.appendChild(sec);
  }
}

function renderComparisonSection(root, r) {
  const diff = r.abstracts
    ? computeAbstractDiff(r.abstracts.preprint, r.abstracts.published)
    : null;
  const trackerHref = safeHref(r.trackerUrl);
  if (!diff && !trackerHref) return;

  const sec = el("div", { class: "section" });
  sec.appendChild(el("h3", {}, "Preprint vs. published"));

  let diffContainer = null;
  let toggleBtn = null;

  if (diff) {
    const deltaSign = diff.wordDelta > 0 ? `+${diff.wordDelta}` : String(diff.wordDelta);
    const levelLabel =
      diff.changeLevel === "unchanged"
        ? "Virtually unchanged"
        : diff.changeLevel === "major"
          ? "Major revisions"
          : "Minor revisions";

    sec.appendChild(
      el(
        "div",
        { class: "diff-summary" },
        `Abstract similarity: ${diff.similarityPct}% · ${deltaSign} words · ${levelLabel}`
      )
    );

    diffContainer = el("div", { style: "display:none;" });
    diffContainer.appendChild(
      el(
        "div",
        { class: "diff-legend" },
        el("span", {}, "Red strikethrough = preprint only"),
        el("span", {}, "Green = added in published")
      )
    );
    const box = el("div", { class: "diff-box" });
    diff.chunks.forEach((chunk, idx) => {
      if (idx > 0) box.appendChild(document.createTextNode(" "));
      if (chunk.type === "del") {
        box.appendChild(el("del", {}, chunk.text));
      } else if (chunk.type === "add") {
        box.appendChild(el("ins", {}, chunk.text));
      } else {
        box.appendChild(document.createTextNode(chunk.text));
      }
    });
    diffContainer.appendChild(box);

    let open = false;
    toggleBtn = el(
      "button",
      {
        class: "btn secondary compact",
        type: "button",
        onclick: () => {
          open = !open;
          diffContainer.style.display = open ? "block" : "none";
          toggleBtn.textContent = open ? "Hide abstract diff" : "Compare abstracts";
        },
      },
      "Compare abstracts"
    );
  }

  const row = el("div", { class: "row" });
  if (toggleBtn) row.appendChild(toggleBtn);
  if (trackerHref) {
    row.appendChild(linkButton("PreprintPaperTracker ↗", trackerHref, "btn secondary compact"));
  }
  sec.appendChild(row);
  if (diffContainer) sec.appendChild(diffContainer);

  root.appendChild(sec);
}

function renderCiteSection(root, r) {
  const hasPublishedBiblio = Boolean(r.publishedBiblio);
  const hasBaseBiblio = Boolean(r.biblio);
  if (!hasPublishedBiblio && !hasBaseBiblio) return;

  // On published preprints, default to citing the peer-reviewed version.
  let activeBiblio = hasPublishedBiblio ? r.publishedBiblio : r.biblio;

  const sec = el("div", { class: "section" });
  const head = el("div", { class: "section-head" }, el("h3", {}, "Cite"));

  if (hasPublishedBiblio && hasBaseBiblio) {
    const pubBtn = el("button", { class: "active", type: "button" }, "Published");
    const preBtn = el("button", { type: "button" }, "Preprint");
    pubBtn.addEventListener("click", () => {
      activeBiblio = r.publishedBiblio;
      pubBtn.className = "active";
      preBtn.className = "";
    });
    preBtn.addEventListener("click", () => {
      activeBiblio = r.biblio;
      preBtn.className = "active";
      pubBtn.className = "";
    });
    head.appendChild(el("div", { class: "seg-toggle" }, pubBtn, preBtn));
  }
  sec.appendChild(head);

  sec.appendChild(
    el(
      "div",
      { class: "row" },
      makeCopyButton("BibTeX", () => formatBibtex(activeBiblio), "btn secondary compact"),
      makeCopyButton("APA", () => formatApa(activeBiblio), "btn secondary compact"),
      makeCopyButton("RIS", () => formatRis(activeBiblio), "btn secondary compact")
    )
  );
  root.appendChild(sec);
}

function renderDiscussionLinks(root, r) {
  const links = [];

  const reviews = r.integrity?.reviews || [];
  if (reviews.length === 1 && safeHref(reviews[0].url)) {
    links.push(
      el(
        "a",
        { href: safeHref(reviews[0].url), target: "_blank", rel: "noopener noreferrer" },
        "Open peer review ↗"
      )
    );
  } else if (reviews.length > 1) {
    const firstHref = safeHref(reviews[0].url);
    if (firstHref) {
      links.push(
        el(
          "a",
          { href: firstHref, target: "_blank", rel: "noopener noreferrer" },
          `Open peer reviews (${reviews.length}) ↗`
        )
      );
    }
  }

  const targetDoi = r.published?.doi || r.doi;
  if (targetDoi) {
    links.push(
      el(
        "a",
        {
          href: `https://pubpeer.com/search?q=${encodeURIComponent(targetDoi)}`,
          target: "_blank",
          rel: "noopener noreferrer",
        },
        "Check PubPeer ↗"
      )
    );
  }

  const preprintDoi = r.pageType === "preprint" ? r.doi : r.preprint?.doi;
  if (preprintDoi) {
    links.push(
      el(
        "a",
        {
          href: `https://sciety.org/articles/activity/${encodeURIComponent(preprintDoi)}`,
          target: "_blank",
          rel: "noopener noreferrer",
        },
        "Sciety evaluations ↗"
      )
    );
  }

  if (!links.length) return;
  const sec = el("div", { class: "section" });
  sec.appendChild(el("div", { class: "links-strip" }, ...links));
  root.appendChild(sec);
}

function renderFooter(root, sourcesList = []) {
  const sources = sourcesList.join(", ");
  root.appendChild(
    el(
      "div",
      { class: "footer" },
      el("div", { class: "footer-sources" }, sources ? `Sources: ${sources}` : ""),
      el(
        "a",
        {
          href: "#",
          onclick: (e) => {
            e.preventDefault();
            chrome.runtime.openOptionsPage();
          },
        },
        "Settings"
      )
    )
  );
}

function render(state) {
  const root = document.getElementById("root");
  root.innerHTML = "";

  if (state.error) {
    root.appendChild(el("div", { class: "empty" }, state.error));
    renderFooter(root);
    return;
  }

  if (state.loading) {
    const article = state.article || {};
    if (article.title) {
      root.appendChild(el("div", { class: "title" }, article.title));
    }
    const idParts = [];
    if (article.doi) idParts.push(`DOI: ${article.doi}`);
    else if (article.arxivId) idParts.push(`arXiv: ${article.arxivId}`);
    if (article.pmid) idParts.push(`PMID: ${article.pmid}`);
    if (idParts.length) {
      root.appendChild(el("div", { class: "doi" }, idParts.join(" · ")));
    }
    root.appendChild(
      el(
        "div",
        { class: "loading-box" },
        el("span", { class: "spinner" }),
        el("span", {}, "Looking up paper metadata…")
      )
    );
    renderFooter(root);
    return;
  }

  if (!state.result) {
    root.appendChild(
      el(
        "div",
        { class: "empty" },
        "No article detected on this page. Open a journal article, PubMed record, or preprint and try again."
      )
    );
    renderFooter(root);
    return;
  }

  const r = state.result;
  const header = el("div", { class: "header-row" });
  header.appendChild(
    el("div", { class: "title" }, r.title || (r.doi ? `DOI ${r.doi}` : "Detected paper"))
  );
  if (state.onRefresh) {
    header.appendChild(
      el(
        "button",
        {
          class: "icon-btn",
          type: "button",
          title: "Refresh lookup (bypass cache)",
          "aria-label": "Refresh lookup",
          onclick: state.onRefresh,
        },
        "↻"
      )
    );
  }
  root.appendChild(header);

  const idParts = [];
  if (r.doi) idParts.push(`DOI: ${r.doi}`);
  else if (r.arxivId) idParts.push(`arXiv: ${r.arxivId}`);
  if (r.pmid) idParts.push(`PMID: ${r.pmid}`);
  if (idParts.length) {
    root.appendChild(el("div", { class: "doi" }, idParts.join(" · ")));
  }

  const opts = state.opts || { proxyPrefix: "" };

  if (r.pageType === "preprint") {
    renderPreprintPage(root, r, opts);
  } else {
    renderArticlePage(root, r, opts, state.pageUrl);
  }

  renderMetricsSection(root, r);
  renderComparisonSection(root, r);
  renderCiteSection(root, r);
  renderDiscussionLinks(root, r);
  renderFooter(root, r.sources || []);
}

(async () => {
  try {
    const [tab, opts] = await Promise.all([getActiveTab(), getPopupOptions()]);
    if (!tab) {
      render({ error: "No active tab." });
      return;
    }

    const triggerRefresh = () => {
      render({ loading: true, opts });
      chrome.runtime.sendMessage({ type: "refresh-lookup", tabId: tab.id }, (res) => {
        if (chrome.runtime.lastError) {
          render({ error: chrome.runtime.lastError.message, opts });
          return;
        }
        if (res?.ok && res.result) {
          render({
            result: res.result,
            opts,
            pageUrl: tab.url,
            onRefresh: triggerRefresh,
          });
        } else if (res && !res.ok) {
          render({ error: res.error || "Refresh failed.", opts });
        }
      });
    };

    const applyTabState = (tabState) => {
      if (!tabState) {
        render({ result: null, opts });
        return;
      }
      if (tabState.status === "loading") {
        render({ loading: true, article: tabState.article, opts });
        return;
      }
      render({
        result: tabState.result || null,
        opts,
        pageUrl: tabState.url || tab.url,
        onRefresh: triggerRefresh,
      });
    };

    // Subscribe to live session-storage updates so the popup transitions
    // automatically from loading spinner to full results without reopening.
    const storageKey = `tab:${tab.id}`;
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== "session") return;
      if (Object.prototype.hasOwnProperty.call(changes, storageKey)) {
        applyTabState(changes[storageKey].newValue || null);
      }
    });

    const initial = await getResultForTab(tab.id);
    applyTabState(initial);
  } catch (e) {
    render({ error: String(e) });
  }
})();
