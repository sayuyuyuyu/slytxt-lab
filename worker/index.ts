import { bookmarkParams, handleBookmarkFeed } from "../src/lib/bookmarks/route.ts";
import { handleCallback, handleConnect } from "../src/lib/bookmarks/oauth-routes.ts";
import type { PagesEnv } from "../src/lib/bookmarks/types.ts";
import { handleFeedPage, handleHomeFeed } from "../src/lib/feed/page.ts";
import type { FeedEnv } from "../src/lib/feed/types.ts";
import { handleLikes } from "../src/lib/likes/api.ts";
import type { LikesEnv } from "../src/lib/likes/types.ts";

type AssetsBinding = {
  fetch(input: string | URL | Request): Promise<Response>;
};

export type WorkerEnv = FeedEnv & PagesEnv & LikesEnv & {
  ASSETS: AssetsBinding;
};

export type WorkerRequestContext = {
  request: Request;
  env: WorkerEnv;
  params: Record<string, string>;
  next: () => Promise<Response>;
  waitUntil: (promise: Promise<unknown>) => void;
};

type ExecutionContext = {
  waitUntil(promise: Promise<unknown>): void;
};

export async function route(context: WorkerRequestContext): Promise<Response> {
  const { request, env } = context;
  const path = new URL(request.url).pathname;

  if (path === "/api/likes") return handleLikes({ request, env });
  if (path === "/api/bookmarks/connect") return handleConnect(context);
  if (path === "/api/bookmarks/callback") return handleCallback(context);

  const bookmark = bookmarkParams(path);
  if (bookmark) return handleBookmarkFeed({ ...context, params: bookmark });

  if (path === "/feed" || path === "/feed/") return handleFeedPage(context);
  if (path === "/") return handleHomeFeed(context);

  return env.ASSETS.fetch(request);
}

const worker = {
  fetch(request: Request, env: WorkerEnv, ctx: ExecutionContext): Promise<Response> {
    return route({
      request,
      env,
      params: {},
      next: () => env.ASSETS.fetch(request),
      waitUntil: (promise) => ctx.waitUntil(promise)
    });
  }
};

export default worker;
