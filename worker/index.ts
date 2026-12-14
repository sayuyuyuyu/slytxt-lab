import { bookmarkParams, handleBookmarkFeed } from "../src/lib/bookmarks/route.ts";
import { handleCallback, handleConnect } from "../src/lib/bookmarks/oauth-routes.ts";
import type { BookmarksEnv } from "../src/lib/bookmarks/types.ts";
import { handleFeedPage, handleHomeFeed } from "../src/lib/feed/page.ts";
import type { FeedEnv } from "../src/lib/feed/types.ts";
import { handleLikes } from "../src/lib/likes/api.ts";
import type { LikesEnv } from "../src/lib/likes/types.ts";
import type { WorkerContext } from "../src/lib/worker-context.ts";

type AssetsBinding = {
  fetch(input: string | URL | Request): Promise<Response>;
};

export type WorkerEnv = FeedEnv & BookmarksEnv & LikesEnv & {
  ASSETS: AssetsBinding;
};

export type WorkerRequestContext = WorkerContext<WorkerEnv>;

type ExecutionContext = {
  waitUntil(promise: Promise<unknown>): void;
};

const SECURITY_HEADERS: ReadonlyArray<readonly [string, string]> = [
  ["strict-transport-security", "max-age=31536000; includeSubDomains"],
  ["x-content-type-options", "nosniff"],
  ["referrer-policy", "strict-origin-when-cross-origin"],
  ["x-frame-options", "DENY"],
  ["content-security-policy", "frame-ancestors 'none'"]
];

function isPrivateBookmarkPath(path: string): boolean {
  return path.startsWith("/bm/") || path.startsWith("/api/bookmarks/");
}

function withSecurityHeaders(response: Response, path: string): Response {
  const headers = new Headers(response.headers);
  for (const [name, value] of SECURITY_HEADERS) {
    if (!headers.has(name)) headers.set(name, value);
  }
  if (isPrivateBookmarkPath(path)) {
    headers.set("referrer-policy", "no-referrer");
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

function methodNotAllowed(allow = "GET, HEAD"): Response {
  return new Response("Method Not Allowed", {
    status: 405,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      allow,
      "cache-control": "no-store"
    }
  });
}

function isReadMethod(method: string): boolean {
  return method === "GET" || method === "HEAD";
}

async function dispatch(context: WorkerRequestContext, path: string): Promise<Response> {
  const { request, env } = context;

  if (path === "/api/likes") return handleLikes({ request, env });

  if (path === "/api/bookmarks/connect") {
    return request.method === "GET" ? handleConnect(context) : methodNotAllowed("GET");
  }
  if (path === "/api/bookmarks/callback") {
    return request.method === "GET" ? handleCallback(context) : methodNotAllowed("GET");
  }

  const bookmark = bookmarkParams(path);
  if (bookmark) {
    return isReadMethod(request.method)
      ? handleBookmarkFeed({ ...context, params: bookmark })
      : methodNotAllowed();
  }

  if (path === "/feed" || path === "/feed/") {
    return isReadMethod(request.method) ? handleFeedPage(context) : methodNotAllowed();
  }
  if (path === "/") {
    return isReadMethod(request.method) ? handleHomeFeed(context) : methodNotAllowed();
  }

  return env.ASSETS.fetch(request);
}

export async function route(context: WorkerRequestContext): Promise<Response> {
  const path = new URL(context.request.url).pathname;
  const response = await dispatch(context, path);
  return withSecurityHeaders(response, path);
}

const worker = {
  fetch(request: Request, env: WorkerEnv, _ctx: ExecutionContext): Promise<Response> {
    return route({
      request,
      env,
      params: {}
    });
  }
};

export default worker;
