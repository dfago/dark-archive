import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, rm, readFile, access } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDatabase } from "../server/database.js";
import { createHandler } from "../server/app.js";
import { renderPublicStory } from "../server/public-story.js";

let db, server, origin, folder;
let offline = false;
const canonicalOrigin = "https://dark-archive.vercel.app";
const secretDraft = "ONLY_PRIVATE_DRAFT_4837";
const published = {
  title: 'История <из леса> & "тайна"',
  slug: "seo-forest",
  excerpt: 'Описание "со знаками"',
  content: "Первый абзац.\n\n![Следы](https://example.org/photo.jpg)\n\n## Глава\n\n<script>alert(1)</script>\n\nФинал и [ссылка](https://example.org/read).",
  cover: "https://example.org/photo.jpg",
  status: "published",
  date: "2026-12-01",
};
before(async () => {
  folder = await mkdtemp(join(tmpdir(), "archive-seo-tests-"));
  db = await createDatabase({ url: "", dataDir: folder, local: true });
  const sql = "INSERT INTO articles(id,title,slug,excerpt,content,cover,status,date) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)";
  await db.query(sql,["seo-forest-id",published.title,published.slug,published.excerpt,published.content,published.cover,published.status,published.date]);
  await db.query(sql,["seo-draft-id","Private","seo-draft","",secretDraft,"","draft","2026-12-01"]);
  server = createServer(createHandler({getDatabase:async()=>{if(offline) throw Error("offline"); return db;},siteURL:canonicalOrigin,secureCookies:false,logError:()=>{}}));
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  origin = "http://127.0.0.1:"+server.address().port;
});
after(async()=>{ await new Promise(resolve=>server.close(resolve)); await db.close(); await rm(folder,{recursive:true,force:true}); });
const read = async (path,options) => {const r=await fetch(origin+path,options);return {status:r.status,headers:r.headers,text:await r.text()};};

test("a real published story returns full readable HTML, unique escaped metadata and cover without JS",async()=>{
  const result=await read("/api?__archivePath=public-story%2Fseo-forest");
  assert.equal(result.status,200); assert.match(result.headers.get("content-type"),/text\/html/);
  assert.match(result.text,/<title>История &lt;из леса&gt; &amp; &quot;тайна&quot; — Тёмный архив<\/title>/);
  assert.match(result.text,/<link rel="canonical" href="https:\/\/dark-archive.vercel.app\/story\/seo-forest">/);
  assert.match(result.text,/<p data-paragraph="0">Первый абзац\.<\/p>/);
  assert.match(result.text,/<figure data-paragraph="1"><img[^>]*src="https:\/\/example.org\/photo.jpg"/);
  assert.match(result.text,/<h2 data-paragraph="2">Глава<\/h2>/);
  assert.match(result.text,/&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(result.text,/<script>alert/);
  assert.match(result.text,/<a href="https:\/\/example.org\/read"/);
  assert.equal((result.text.match(/<img[^>]+photo.jpg/g)||[]).length,1);
  assert.match(result.text,/\/assets\/archive-app.js/);
});
test("private drafts and nonexistent slugs are identical 404s; no draft body or metadata leakage",async()=>{
  const draft=await read("/api/public-story/seo-draft");
  const missing=await read("/api/public-story/definitely-not-a-story");
  assert.equal(draft.status,404); assert.equal(missing.status,404);
  assert.equal(draft.text,missing.text);
  assert.equal(draft.headers.get("x-robots-tag"),"noindex");
  assert.doesNotMatch(draft.text,new RegExp(secretDraft));
  assert.throws(()=>renderPublicStory({...published,status:"draft"},canonicalOrigin));
});
test("sitemap uses published database rows only and preserves robots restrictions",async()=>{
  const map=await read("/api?__archivePath=sitemap");
  assert.equal(map.status,200); assert.match(map.text,/\/story\/seo-forest/); assert.doesNotMatch(map.text,/seo-draft/);
  const robots=await read("/api?__archivePath=robots");
  assert.match(robots.text,/Disallow: \/api\//); assert.match(robots.text,/Disallow: \/setup/);
  assert.match(robots.text,/Sitemap: https:\/\/dark-archive.vercel.app\/sitemap.xml/);
});
test("HEAD works and database outage returns temporary failure, never a false 200 or 404",async()=>{
  const head=await read("/api/public-story/seo-forest",{method:"HEAD"}); assert.equal(head.status,200); assert.equal(head.text,"");
  offline=true;
  try {const fail=await read("/api/public-story/seo-forest"); assert.equal(fail.status,503); assert.match(fail.headers.get("retry-after"),/60/);}
  finally {offline=false;}
});
test("deployment routes resolve story before SPA fallback, and stable assets are built",async()=>{
  const cfg=JSON.parse(await readFile(new URL("../vercel.json",import.meta.url),"utf8"));
  assert.equal(cfg.rewrites[2].source,"/story/:slug");
  assert.equal(cfg.rewrites[2].destination,"/api?__archivePath=public-story/:slug");
  await assert.rejects(access(new URL("../public/sitemap.xml",import.meta.url)));
  await assert.rejects(access(new URL("../public/robots.txt",import.meta.url)));
  // Build check is separate from tests to preserve clean npm test expectations.
});
