import { createFeedPost, decodeFeedCursor, deleteFeedPost, readFeedPage } from "./store.ts";
import {
  IMAGE_TYPES,
  MAX_IMAGE_BYTES,
  feedMediaKey,
  feedPostId,
  firstUrl,
  isPublicHttpUrl,
  normalizeCompose,
  parseOgp
} from "./compose.ts";
import { FEED_PAGE_SIZE, type FeedDatabase, type FeedEnv, type FeedPost } from "./types.ts";

const MAX_HTML_BYTES = 300 * 1024;

const MAX_REDIRECTS = 5;

const OGP_TIMEOUT_MS = 5000;

const DB_ERROR = "フィードのデータベース（D1）の操作に失敗しました。";

const MEDIA_ERROR = "画像の保存先（R2）の操作に失敗しました。";

export type MediaBucket = {
  put(
    key: string,
    value: ArrayBuffer | Uint8Array | ReadableStream,
    options?: { httpMetadata?: { contentType?: string } }
  ): Promise<unknown>;
  head(key: string): Promise<unknown>;
};

export type FeedApiEnv = FeedEnv & {
  MEDIA?: MediaBucket;

  FETCH?: typeof fetch;
};

export type FeedApiContext = {
  request: Request;
  env: FeedApiEnv;
};

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store"
    }
  });
}

function error(message: string, status: number): Response {
  return json({ error: message }, status);
}

export function writeAllowed(request: Request): boolean {
  if (request.headers.get("x-slytxt-client") !== "1") return false;
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

const STATE_CHANGING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

type JsonBodyResult = { ok: true; value: unknown } | { ok: false; status: number; message: string };

async function readBoundedBytes(request: Request, limit: number): Promise<Uint8Array | null> {
  const reader = request.body?.getReader();
  if (!reader) {
    const buffer = await request.arrayBuffer();
    return buffer.byteLength > limit ? null : new Uint8Array(buffer);
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      total += value.byteLength;
      if (total > limit) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

async function readJson(request: Request, limit = 100_000): Promise<JsonBodyResult> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > limit) {
    return { ok: false, status: 413, message: "リクエストが大きすぎます" };
  }
  const bytes = await readBoundedBytes(request, limit);
  if (!bytes) {
    return { ok: false, status: 413, message: "リクエストが大きすぎます" };
  }
  const text = new TextDecoder().decode(bytes);
  if (!text) return { ok: true, value: {} };
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, status: 400, message: "JSON を読めません" };
  }
}

async function readBoundedText(response: Response, maxBytes: number): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return (await response.text()).slice(0, maxBytes);
  const decoder = new TextDecoder();
  let total = 0;
  let text = "";
  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      const remaining = maxBytes - total;
      const chunk = value.byteLength > remaining ? value.subarray(0, remaining) : value;
      text += decoder.decode(chunk, { stream: true });
      total += chunk.byteLength;
      if (total >= maxBytes) {
        await reader.cancel();
        break;
      }
    }
    text += decoder.decode();
  } finally {
    reader.releaseLock();
  }
  return text;
}

async function uploadMedia(request: Request, env: FeedApiEnv): Promise<Response> {
  if (!env.MEDIA) return error("画像の保存先（R2）が未設定です。", 500);
  const contentType = (request.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  const key = feedMediaKey(contentType);
  if (!key) {
    return error(`画像は ${Object.keys(IMAGE_TYPES).join(" / ")} のいずれかにしてください。`, 415);
  }
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > MAX_IMAGE_BYTES) {
    return error(`画像は${Math.floor(MAX_IMAGE_BYTES / 1024 / 1024)}MBまでです。`, 413);
  }
  const body = await readBoundedBytes(request, MAX_IMAGE_BYTES);
  if (!body) {
    return error(`画像は${Math.floor(MAX_IMAGE_BYTES / 1024 / 1024)}MBまでです。`, 413);
  }
  if (body.byteLength === 0) return error("画像が空です。", 400);
  try {
    await env.MEDIA.put(`pub/${key}`, body, { httpMetadata: { contentType } });
  } catch {
    return error(MEDIA_ERROR, 503);
  }
  return json({ key, url: `https://media.slytxt.dev/${key}` }, 201);
}

async function fetchLink(env: FeedApiEnv, url: string): Promise<FeedPost["link"]> {
  if (!isPublicHttpUrl(url)) return undefined;
  const doFetch = env.FETCH ?? fetch;
  let current = url;
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      if (!isPublicHttpUrl(current)) return undefined;
      const response = await doFetch(current, {
        redirect: "manual",
        signal: AbortSignal.timeout(OGP_TIMEOUT_MS),
        headers: { "user-agent": "slytxt-feed/1.0 (+https://slytxt.dev/)" }
      });
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        await response.body?.cancel().catch(() => {});
        if (!location || hop === MAX_REDIRECTS) return undefined;
        current = new URL(location, current).href;
        continue;
      }
      if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        return { url: current };
      }
      const contentType = response.headers.get("content-type") ?? "";
      if (contentType && !/^(?:text\/(?:html|plain)|application\/xhtml\+xml)/i.test(contentType)) {
        await response.body?.cancel().catch(() => {});
        return { url: response.url || current };
      }
      const html = await readBoundedText(response, MAX_HTML_BYTES);
      return parseOgp(html, response.url || current);
    }
    return undefined;
  } catch {
    return undefined;
  }
}

async function mediaExists(env: FeedApiEnv, keys: string[]): Promise<boolean> {
  if (keys.length === 0) return true;
  if (!env.MEDIA) return false;
  for (const key of keys) {
    if (!(await env.MEDIA.head(`pub/${key}`))) return false;
  }
  return true;
}

async function createPost(request: Request, env: FeedApiEnv): Promise<Response> {
  if (!env.FEED) return error("フィードのデータベース（D1）が未設定です。", 500);
  const parsed = await readJson(request);
  if (!parsed.ok) return error(parsed.message, parsed.status);
  const composed = normalizeCompose(parsed.value);
  if (!composed.ok) return error(composed.error, 400);

  let exists: boolean;
  try {
    exists = await mediaExists(env, composed.images.map((image) => image.key));
  } catch {
    return error(MEDIA_ERROR, 503);
  }
  if (!exists) {
    return error("添付した画像が見つかりません。アップロードからやり直してください。", 400);
  }

  const url = firstUrl(composed.body);
  const link = url ? await fetchLink(env, url) : undefined;
  const post: FeedPost = {
    id: feedPostId(Date.now()),
    body: composed.body,
    createdAt: new Date().toISOString(),
    images: composed.images,
    ...(link ? { link } : {})
  };
  try {
    await createFeedPost(env.FEED as FeedDatabase, post);
  } catch {
    return error(DB_ERROR, 503);
  }
  return json({ post }, 201);
}

async function listPosts(request: Request, env: FeedApiEnv): Promise<Response> {
  if (!env.FEED) return error("フィードのデータベース（D1）が未設定です。", 500);
  const cursor = decodeFeedCursor(new URL(request.url).searchParams.get("before"));
  if (cursor === null) {
    return error(
      "before はページ送りのカーソル（例 2026-11-16T10:00:00.000Z~01JC0000000000000000000001）で指定してください。",
      400
    );
  }
  try {
    const { posts, nextBefore } = await readFeedPage(env.FEED, {
      before: cursor.before,
      beforeId: cursor.beforeId,
      limit: FEED_PAGE_SIZE
    });
    return json({ posts, nextBefore });
  } catch {
    return error(DB_ERROR, 503);
  }
}

const POST_ID = /^[0-9A-HJKMNP-TV-Z]{26}$/;

async function deletePost(env: FeedApiEnv, id: string): Promise<Response> {
  if (!env.FEED) return error("フィードのデータベース（D1）が未設定です。", 500);
  if (!POST_ID.test(id)) return error("投稿 ID が不正です。", 400);
  try {
    const removed = await deleteFeedPost(env.FEED, id, new Date().toISOString());
    if (!removed) return error("投稿が見つかりません。", 404);
    return json({ id, deleted: true });
  } catch {
    return error(DB_ERROR, 503);
  }
}

export async function handleFeedApi({ request, env }: FeedApiContext): Promise<Response> {
  const { pathname } = new URL(request.url);
  const method = request.method ?? "GET";

  if (STATE_CHANGING.has(method) && !writeAllowed(request)) {
    return error("別のオリジンからの書き込みは受け付けません。", 403);
  }

  const post = pathname.match(/^\/api\/posts\/([^/]+)$/);
  if (post && method === "DELETE") return deletePost(env, post[1]);

  if (pathname === "/api/posts" && method === "GET") return listPosts(request, env);
  if (pathname === "/api/posts" && method === "POST") return createPost(request, env);
  if (pathname === "/api/media" && method === "POST") return uploadMedia(request, env);
  return error("not found", 404);
}
