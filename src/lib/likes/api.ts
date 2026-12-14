import { addLike, readLikeCount } from "./store.ts";
import type { LikeCount, LikesEnv } from "./types.ts";

export const VISITOR_COOKIE = "slytxt_visitor";

const VISITOR_MAX_AGE = 60 * 60 * 24 * 365;

const MAX_BODY_BYTES = 1024;

const SLUG = /^(?:tech|misc|comic|game|anime)\/[a-z0-9][a-z0-9-]{0,119}$/;

const VISITOR_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const SLUG_HINT = "slug は記事のパス（例 tech/2026-11-04）で指定してください。";

const DB_HINT = "いいねのデータベース（D1）が未設定か、テーブルがありません。";

export type LikesContext = {
  request: Request;
  env: LikesEnv;
};

function json(
  payload: unknown,
  status = 200,
  headers: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...headers
    }
  });
}

function error(message: string, status: number): Response {
  return json({ error: message }, status);
}

function readVisitor(request: Request): string {
  const header = request.headers.get("cookie") ?? "";
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    if (part.slice(0, index).trim() !== VISITOR_COOKIE) continue;
    const value = part.slice(index + 1).trim();
    return VISITOR_ID.test(value) ? value : "";
  }
  return "";
}

function visitorCookie(id: string): string {
  return `${VISITOR_COOKIE}=${id}; Path=/api/likes; HttpOnly; Secure; SameSite=Lax; Max-Age=${VISITOR_MAX_AGE}`;
}

function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

function isJsonContentType(request: Request): boolean {
  const type = (request.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  return type === "application/json";
}

function validSlug(value: string): boolean {
  return SLUG.test(value);
}

function slugFromQuery(request: Request): string {
  return new URL(request.url).searchParams.get("slug")?.trim() ?? "";
}

type BodyResult = { ok: true; slug: string } | { ok: false; status: number; message: string };

async function readBoundedText(request: Request, limit: number): Promise<string | null> {
  const reader = request.body?.getReader();
  if (!reader) {
    const text = await request.text();
    return new TextEncoder().encode(text).byteLength > limit ? null : text;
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
  return new TextDecoder().decode(merged);
}

async function slugFromBody(request: Request): Promise<BodyResult> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    return { ok: false, status: 413, message: "本文が大きすぎます。" };
  }
  const text = await readBoundedText(request, MAX_BODY_BYTES);
  if (text === null) {
    return { ok: false, status: 413, message: "本文が大きすぎます。" };
  }
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return { ok: false, status: 400, message: "本文が JSON として読めません。" };
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, status: 400, message: "本文が JSON として読めません。" };
  }
  const slug = (body as { slug?: unknown }).slug;
  if (typeof slug !== "string") {
    return { ok: false, status: 400, message: "本文が JSON として読めません。" };
  }
  return { ok: true, slug: slug.trim() };
}

async function read(context: LikesContext): Promise<Response> {
  const slug = slugFromQuery(context.request);
  if (!validSlug(slug)) return error(SLUG_HINT, 400);
  if (!context.env.FEED) return error(DB_HINT, 500);
  try {
    const result = await readLikeCount(context.env.FEED, slug, readVisitor(context.request));
    return json(result);
  } catch {
    return error(DB_HINT, 503);
  }
}

async function write(context: LikesContext): Promise<Response> {
  if (!sameOrigin(context.request)) return error("別のサイトからは送れません。", 403);
  if (!isJsonContentType(context.request)) {
    return error("JSON で送ってください。", 415);
  }
  const parsed = await slugFromBody(context.request);
  if (!parsed.ok) return error(parsed.message, parsed.status);
  const slug = parsed.slug;
  if (!validSlug(slug)) return error(SLUG_HINT, 400);
  if (!context.env.FEED) return error(DB_HINT, 500);

  const known = readVisitor(context.request);
  const visitor = known || crypto.randomUUID();
  let result: LikeCount;
  try {
    result = await addLike(context.env.FEED, slug, visitor, new Date().toISOString());
  } catch {
    return error(DB_HINT, 503);
  }
  const headers: Record<string, string> = known ? {} : { "set-cookie": visitorCookie(visitor) };
  return json(result, 200, headers);
}

export async function handleLikes(context: LikesContext): Promise<Response> {
  const method = context.request.method;
  if (method === "GET") return read(context);
  if (method === "POST") return write(context);
  return json({ error: "GET か POST で送ってください。" }, 405, { allow: "GET, POST" });
}
