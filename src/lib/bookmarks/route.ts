import { handleFeed, type FeedFormat } from "./page.ts";
import type { BookmarksEnv } from "./types.ts";
import type { WorkerContext } from "../worker-context.ts";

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

export function handleBookmarkFeed(context: WorkerContext<BookmarksEnv>): Response | Promise<Response> {
  const raw = context.params.path;
  const segments = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const key = segments.join("/");
  const format = Object.hasOwn(FORMATS, key) ? FORMATS[key] : undefined;
  if (!format) return new Response("Not Found", { status: 404 });
  return handleFeed(context, format);
}
