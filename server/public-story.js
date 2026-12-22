// Initial HTML for publicly published stories. The existing React reader takes
// over when its script loads; the same article is readable without JavaScript.
export const escapeHTML = value => String(value ?? "").replace(/[&<>"']/g, c =>
  ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const esc = escapeHTML;
export const storyURL = (origin, slug) => origin + "/story/" + encodeURIComponent(slug);
const validHTTPS = value => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : "";
  } catch { return ""; }
};
const inline = text => String(text).split(/(\[[^\]\n]+\]\(https:\/\/[^\s)]+\))/g).map(part => {
  const match = part.match(/^\[([^\]\n]+)\]\((https:\/\/[^\s)]+)\)$/);
  const href = match && validHTTPS(match[2]);
  return href ? `<a href="${esc(href)}" rel="noopener noreferrer">${esc(match[1])}</a>` : esc(part);
}).join("");
const imageBlock = block => block.match(/^!\[([^\]]*)\]\((https:\/\/[^\s)]+)\)$/);
function paragraphs(content) {
  return String(content).split(/\n\s*\n/).map(s => s.trim()).filter(Boolean);
}
function blockHTML(block, i) {
  const image = imageBlock(block);
  const src = image && validHTTPS(image[2]);
  if (src) return `<figure data-paragraph="${i}"><img loading="lazy" src="${esc(src)}" alt="${esc(image[1])}"><figcaption>${esc(image[1])}</figcaption></figure>`;
  if (block.startsWith("## ")) return `<h2 data-paragraph="${i}">${inline(block.slice(3))}</h2>`;
  return `<p data-paragraph="${i}">${inline(block)}</p>`;
}
const shell = (head, html) => `<!doctype html><html lang="ru"><head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="theme-color" content="#09090b">${head}
<link rel="stylesheet" href="/assets/archive.css"><script type="module" src="/assets/archive-app.js"></script>
</head><body><div id="root"><div class="app theme-dark">${html}</div></div></body></html>`;
const nav = `<header class="site-header"><a class="logo" href="/"><span>Архивные истории</span><strong>Тёмный архив</strong></a><nav class="nav" aria-label="Главная навигация"><a href="/">Истории</a><a href="/series">Серии</a></nav></header>`;
const footer = `<footer class="footer">Тёмный архив · Авторские мистические рассказы</footer>`;
export function renderPublicStory(article, origin) {
  if (!article || article.status !== "published") throw new Error("Only published stories may be rendered");
  const blocks = paragraphs(article.content);
  const title = article.title + " — Тёмный архив";
  const description = String(article.excerpt || blocks.find(b => !imageBlock(b)) || article.title).replace(/\s+/g," ").trim().slice(0, 180);
  const canonical = storyURL(origin, article.slug);
  const cover = validHTTPS(article.cover);
  const coverInContent = blocks.some(block => validHTTPS(imageBlock(block)?.[2]) === cover && cover);
  const head = `<title>${esc(title)}</title><meta name="description" content="${esc(description)}"><link rel="canonical" href="${esc(canonical)}">
<meta property="og:type" content="article"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}"><meta property="og:url" content="${esc(canonical)}">${cover ? `<meta property="og:image" content="${esc(cover)}">` : ""}`;
  const day = article.date instanceof Date ? article.date.toISOString().slice(0,10) : String(article.date || "").slice(0,10);
  return shell(head, nav + `<main id="main" class="container"><article class="article-page"><a class="back-link" href="/">← Все истории</a><div class="article-shell">
${cover && !coverInContent ? `<img class="article-cover" src="${esc(cover)}" alt="">` : ""}
<div class="article-content"><div class="article-meta"><time datetime="${esc(day)}">${esc(day)}</time></div><h1>${esc(article.title)}</h1><div class="reader-text">${blocks.map(blockHTML).join("\n")}</div>
${validHTTPS(article.sourceUrl) ? `<p><a href="${esc(validHTTPS(article.sourceUrl))}" rel="noopener noreferrer">Эта история в Дзене ↗</a></p>` : ""}
</div></div></article></main>` + footer);
}
export function renderStoryError(status) {
  const text = status === 404 ? "История не найдена." : "История временно недоступна.";
  return shell(`<title>${text} — Тёмный архив</title>${status === 404 ? `<meta name="robots" content="noindex">` : ""}`, nav + `<main id="main" class="container"><h1>${text}</h1><a href="/">Вернуться в архив</a></main>` + footer);
}
export function publicOrigin(siteURL, host, production = Boolean(process.env.VERCEL)) {
  if (siteURL) return new URL(siteURL).origin;
  if (production) return "https://dark-archive.vercel.app";
  return new URL("http://" + (host || "localhost")).origin;
}
export async function servePublicStory(request, response, db, rawSlug, origin) {
  let slug;
  try { slug = decodeURIComponent(rawSlug); } catch { slug = ""; }
  // Reject malformed path segments and never look up private stories.
  const row = slug && !slug.includes("/") && slug.length <= 200
    ? (await db.query("SELECT title,slug,excerpt,cover,content,status,date,source_url AS \"sourceUrl\" FROM articles WHERE slug=$1 AND status='published'", [slug])).rows[0]
    : null;
  response.setHeader("Content-Type","text/html; charset=utf-8");
  response.setHeader("Cache-Control","no-store");
  response.statusCode = row ? 200 : 404;
  if (!row) response.setHeader("X-Robots-Tag","noindex");
  return response.end(request.method === "HEAD" ? undefined : row ? renderPublicStory(row, origin) : renderStoryError(404));
}
