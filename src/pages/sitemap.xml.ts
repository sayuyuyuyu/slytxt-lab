import type { APIContext } from "astro";
import { PAGE_SIZE, pageCount, paginateEntries } from "@/lib/pagination";
import {
  ARTICLE_COLLECTIONS,
  getArticles,
  getEntryDate,
  getEntryPath,
  getProjects,
  sortArticles,
  sortEntries
} from "@/lib/content";
import type { SiteEntry } from "@/lib/content";
import { escapeXml } from "@/lib/xml";

function urlNode(site: URL, path: string, lastmod?: Date): string {
  const loc = new URL(path, site).href;
  return `<url><loc>${escapeXml(loc)}</loc>${lastmod ? `<lastmod>${lastmod.toISOString()}</lastmod>` : ""}</url>`;
}

function latestDate(entries: SiteEntry[]): Date | undefined {
  let latest: Date | undefined;
  for (const entry of entries) {
    const date = getEntryDate(entry);
    if (!latest || date.getTime() > latest.getTime()) latest = date;
  }
  return latest;
}

function pagedUrls(entries: SiteEntry[], basePath: string) {
  return Array.from(
    { length: Math.max(0, pageCount(entries.length) - 1) },
    (_, index) => {
      const page = index + 2;
      const pageEntries = paginateEntries(entries, basePath, page, PAGE_SIZE).entries;
      return { path: `${basePath}/page/${page}/`, lastmod: latestDate(pageEntries) };
    }
  );
}

export async function GET(context: APIContext) {
  const site = context.site ?? new URL("https://slytxt.dev");
  const [projects, ...perCategory] = await Promise.all([
    getProjects(),
    ...ARTICLE_COLLECTIONS.map((collection) => getArticles(collection))
  ]);
  const articles = sortArticles(perCategory.flat());
  const entries = sortEntries([...articles, ...projects]);
  const categoryEntries = ARTICLE_COLLECTIONS.map((collection, index) => ({
    collection,
    entries: perCategory[index]
  }));
  const allLatest = latestDate(entries);

  const staticUrls: { path: string; lastmod?: Date }[] = [
    { path: "/", lastmod: allLatest },
    ...(articles.length > 0 ? [{ path: "/articles/", lastmod: latestDate(articles) }] : []),
    ...categoryEntries.flatMap(({ collection, entries: list }) =>
      list.length > 0
        ? [{ path: `/articles/${collection}/`, lastmod: latestDate(list) }]
        : []
    ),

    { path: "/feed/" },
    ...(projects.length > 0 ? [{ path: "/projects/", lastmod: latestDate(projects) }] : []),
    { path: "/about/" }
  ];

  const pageUrls = [
    ...pagedUrls(articles, "/articles"),
    ...categoryEntries.flatMap(({ collection, entries: list }) =>
      pagedUrls(list, `/articles/${collection}`)
    ),
    ...pagedUrls(projects, "/projects")
  ];

  const urls = [
    ...staticUrls.map((url) => urlNode(site, url.path, url.lastmod)),
    ...pageUrls.map((url) => urlNode(site, url.path, url.lastmod)),
    ...entries.map((entry) => urlNode(site, getEntryPath(entry), getEntryDate(entry)))
  ];

  return new Response(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.join("\n")}
</urlset>`, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8"
    }
  });
}
