// Hugging Face Papers public API. Free, no key required.
// Provides community popularity signals (upvotes, discussion comments, linked
// GitHub repo) for arXiv papers indexed on huggingface.co/papers.

export async function lookupHuggingFacePaper(arxivId) {
  if (!arxivId) return null;
  const cleanId = String(arxivId).trim().replace(/^arxiv:/i, "").replace(/v\d+$/i, "");
  if (!/^\d{4}\.\d{4,5}$/.test(cleanId)) return null;

  const url = `https://huggingface.co/api/papers/${encodeURIComponent(cleanId)}`;
  let res;
  try {
    res = await fetch(url);
  } catch {
    return null;
  }
  if (!res.ok) return null;
  let data;
  try {
    data = await res.json();
  } catch {
    return null;
  }

  const upvotes = typeof data?.upvotes === "number" ? data.upvotes : null;
  const comments = typeof data?.numComments === "number" ? data.numComments : null;
  if (upvotes == null && comments == null) return null;

  return {
    upvotes,
    comments,
    githubRepo: data?.githubRepo || null,
    projectPage: data?.projectPage || null,
    url: `https://huggingface.co/papers/${cleanId}`,
  };
}
