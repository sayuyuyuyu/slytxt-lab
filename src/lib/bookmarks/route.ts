import { handleFeed, type FeedFormat } from "./page.ts";
import type { PagesContext, PagesEnv } from "./types.ts";

const FORMATS: Record<string, FeedFormat> = {
  "": "html",
  "rss.xml": "rss",
  "bookmarks.json": "json",
  "embed.js": "js"
};

export function bookmarkParams(pathname: string): { secret: string; path: string } | null {
  const match = pathname.match(/^\/bm\/([^/]+)(?:\/(.*))?$/);
  if (!match) return null;
  let secret: string;
  try {
    secret = decodeURIComponent(match[1]);
  } catch {
    return null;
  }
  return { secret, path: match[2] ?? "" };
}

export function handleBookmarkFeed(context: PagesContext<PagesEnv>): Response | Promise<Response> {
  const raw = context.params.path;
  const segments = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const format = FORMATS[segments.join("/")];
  if (!format) return new Response("Not Found", { status: 404 });
  return handleFeed(context, format);
}
