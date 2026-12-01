import { FEED_PAGE_SIZE, HOME_FEED_SIZE, type FeedEnv } from "./types.ts";
import { decodeFeedCursor, readFeedPage } from "./store.ts";
import { FEED_END, FEED_START, injectFeed, renderFeedItems } from "./render.ts";

export type PagesContext<Env> = {
  request: Request;
  env: Env;
  next: () => Promise<Response>;
  waitUntil: (promise: Promise<unknown>) => void;
};

export type PagesFunction<Env> = (context: PagesContext<Env>) => Response | Promise<Response>;

const SHELL_PATH = "/feed/index.html";
const HOME_SHELL_PATH = "/index.html";

const CURSOR_HINT =
  "before はページ送りのカーソル（例 2026-11-16T10:00:00.000Z~01JC0000000000000000000001）で指定してください。";

function html(body: string, status = 200, cache = "public, max-age=60"): Response {
  return new Response(body, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": cache
    }
  });
}

function text(body: string, status: number): Response {
  return new Response(body, {
    status,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store"
    }
  });
}

export function beforeFromRequest(
  request: Request
): { before: string | null; beforeId: string | null } | { error: string } {
  const raw = new URL(request.url).searchParams.get("before");
  const cursor = decodeFeedCursor(raw);
  if (cursor === null) return { error: CURSOR_HINT };
  return cursor;
}

export function feedHref(cursor: string): string {
  return `/feed/?before=${encodeURIComponent(cursor)}`;
}

async function readShell(
  context: PagesContext<FeedEnv>,
  shellPath: string,
  label: string
): Promise<{ shell: string } | { error: Response }> {
  if (!context.env.ASSETS) {
    return { error: text(`${label}の外枠を読めません（ASSETS 未設定）。`, 500) };
  }

  const shellResponse = await context.env.ASSETS.fetch(new URL(shellPath, context.request.url));
  if (!shellResponse.ok) {
    return { error: text(`${label}の外枠が見つかりません（${shellPath}）。`, 500) };
  }
  return { shell: await shellResponse.text() };
}

const HOME_SECTION_START = "<!--feed:section:start-->";
const HOME_SECTION_END = "<!--feed:section:end-->";

function withoutHomeSection(shell: string): string {
  const start = shell.indexOf(HOME_SECTION_START);
  const end = shell.indexOf(HOME_SECTION_END);
  if (start < 0 || end < start) return shell;
  return shell.slice(0, start) + shell.slice(end + HOME_SECTION_END.length);
}

function missingMarkers(label: string): Response {
  return text(`${label}の外枠に差し込み位置（${FEED_START} … ${FEED_END}）がありません。`, 500);
}

export async function handleFeedPage(context: PagesContext<FeedEnv>): Promise<Response> {
  const cursor = beforeFromRequest(context.request);
  if ("error" in cursor) return text(cursor.error, 400);

  let feed;
  try {
    feed = await readFeedPage(context.env.FEED, {
      before: cursor.before,
      beforeId: cursor.beforeId,
      limit: FEED_PAGE_SIZE
    });
  } catch (error) {

    console.error("feed: D1 の読み取りに失敗しました", error);
    const detail = error instanceof Error ? error.message : String(error);
    return text(`フィードのデータベースを読めませんでした: ${detail}`, 503);
  }
  const { posts, nextBefore } = feed;

  const result = await readShell(context, SHELL_PATH, "フィード");
  if ("error" in result) return result.error;
  const page = injectFeed(
    result.shell,
    renderFeedItems(posts, { nextHref: nextBefore ? feedHref(nextBefore) : null })
  );
  if (page === null) return missingMarkers("フィード");
  return html(page);
}

export async function handleHomeFeed(context: PagesContext<FeedEnv>): Promise<Response> {

  let items: string | null;
  try {
    const { posts } = await readFeedPage(context.env.FEED, { limit: HOME_FEED_SIZE });
    items = posts.length === 0 ? null : renderFeedItems(posts);
  } catch (error) {
    console.error("feed: トップページの D1 読み取りに失敗しました", error);
    items = null;
  }

  const result = await readShell(context, HOME_SHELL_PATH, "トップページ");
  if ("error" in result) return result.error;
  if (items === null) return html(withoutHomeSection(result.shell));
  const page = injectFeed(result.shell, items);
  if (page === null) return missingMarkers("トップページ");
  return html(page);
}
