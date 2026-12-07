import { decodeHtmlEntities } from "../html.ts";
import type { FeedImage, FeedLink } from "./types.ts";

export const MAX_BODY_LENGTH = 2000;

export const MAX_IMAGES = 4;

export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

export const IMAGE_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/gif": "gif",
  "image/webp": "webp"
};

export const MEDIA_KEY = /^[0-9a-f]{32}\.(?:jpg|png|gif|webp)$/;

const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

function cryptoRandom(): number {
  const value = new Uint32Array(1);
  crypto.getRandomValues(value);
  return value[0] / 0x1_0000_0000;
}

export function feedPostId(now: number, random: () => number = cryptoRandom): string {
  let time = "";
  let rest = Math.max(0, Math.floor(now));
  for (let index = 0; index < 10; index += 1) {
    time = CROCKFORD[rest % 32] + time;
    rest = Math.floor(rest / 32);
  }
  let tail = "";
  for (let index = 0; index < 16; index += 1) {
    tail += CROCKFORD[Math.floor(random() * 32)];
  }
  return time + tail;
}

export function feedMediaKey(
  contentType: string,
  random: () => number = cryptoRandom
): string | null {
  const ext = IMAGE_TYPES[contentType];
  if (!ext) return null;
  let hex = "";
  for (let index = 0; index < 32; index += 1) {
    hex += Math.floor(random() * 16).toString(16);
  }
  return `${hex}.${ext}`;
}

export function firstUrl(body: string): string | null {
  const match = body.match(/https?:\/\/[^\s<>"'）)】]+/);
  return match ? match[0] : null;
}

function isPrivateIpv4(host: string): boolean {
  const match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!match) return false;
  const octets = match.slice(1).map(Number);
  if (octets.some((n) => n > 255)) return true;
  const [a, b] = octets;
  if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

function isPrivateIpv6(host: string): boolean {
  if (host === "::1" || host === "::" || host === "0:0:0:0:0:0:0:1" || host === "0:0:0:0:0:0:0:0") {
    return true;
  }
  if (
    /^f[cd][0-9a-f]{2}:/.test(host) ||
    /^fe[89ab][0-9a-f]:/.test(host) ||
    /^ff[0-9a-f]{2}:/.test(host) ||
    /^64:ff9b(?::1)?:/.test(host) ||
    /^2001:db8:/.test(host) ||
    /^2001:(?:0?:|0000:)/.test(host)
  ) {
    return true;
  }
  const embeddedDotted = host.match(/^::(?:ffff:(?:0:)?)?(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/);
  if (embeddedDotted) return isPrivateIpv4(embeddedDotted[1]);
  const embeddedHex = host.match(/^::(?:ffff:(?:0:)?)?([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (embeddedHex) {
    const hi = Number.parseInt(embeddedHex[1], 16);
    const lo = Number.parseInt(embeddedHex[2], 16);
    return isPrivateIpv4(`${hi >> 8}.${hi & 0xff}.${lo >> 8}.${lo & 0xff}`);
  }
  return false;
}

export function isPublicHttpUrl(raw: string): boolean {
  let url;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  const host = url.hostname.toLowerCase().replace(/^\[(.*)\]$/, "$1");
  if (!host) return false;
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return false;
  }
  if (host.includes(":")) return !isPrivateIpv6(host);
  if (isPrivateIpv4(host)) return false;
  return true;
}

function metaContent(html: string, key: string): string | undefined {
  const target = key.toLowerCase();
  const tags = html.match(/<meta\b[^>]*>/gi) ?? [];
  for (const tag of tags) {
    const attr =
      tag.match(/\b(?:property|name)\s*=\s*"([^"]*)"/i)?.[1] ??
      tag.match(/\b(?:property|name)\s*=\s*'([^']*)'/i)?.[1];
    if (!attr || attr.toLowerCase() !== target) continue;
    const raw =
      tag.match(/\bcontent\s*=\s*"([^"]*)"/i)?.[1] ??
      tag.match(/\bcontent\s*=\s*'([^']*)'/i)?.[1];
    if (raw !== undefined) {
      const value = decodeHtmlEntities(raw).trim();
      if (value) return value;
    }
  }
  return undefined;
}

function resolveUrl(raw: string | undefined, base: string): string | undefined {
  if (!raw) return undefined;
  try {
    const parsed = new URL(raw, base);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return undefined;
    return parsed.href;
  } catch {
    return undefined;
  }
}

export function parseOgp(html: string, pageUrl: string): FeedLink {
  const title =
    metaContent(html, "og:title") ??
    (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]
      ? decodeHtmlEntities(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "").trim()
      : undefined);
  const description =
    metaContent(html, "og:description") ?? metaContent(html, "description");
  const image = resolveUrl(metaContent(html, "og:image"), pageUrl);
  const site = metaContent(html, "og:site_name");
  let host;
  try {
    host = new URL(pageUrl).hostname.replace(/^www\./, "");
  } catch {
    host = undefined;
  }
  return {
    url: pageUrl,
    ...(title ? { title: title.slice(0, 200) } : {}),
    ...(description ? { description: description.slice(0, 300) } : {}),
    ...(image ? { image } : {}),
    ...(site || host ? { site: (site ?? host)?.slice(0, 100) } : {})
  };
}

export type ComposeInput = {
  body?: unknown;
  images?: unknown;
};

export type ComposeResult =
  | { ok: true; body: string; images: FeedImage[] }
  | { ok: false; error: string };

export function normalizeCompose(input: unknown): ComposeResult {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, error: "本文が空です。" };
  }
  const record = input as ComposeInput;
  const body = typeof record.body === "string" ? record.body.trim() : "";
  if (!body) return { ok: false, error: "本文が空です。" };
  if ([...body].length > MAX_BODY_LENGTH) {
    return { ok: false, error: `本文は${MAX_BODY_LENGTH}文字までです。` };
  }
  const rawImages = record.images === undefined ? [] : record.images;
  if (!Array.isArray(rawImages)) return { ok: false, error: "images は配列で送ってください。" };
  if (rawImages.length > MAX_IMAGES) {
    return { ok: false, error: `画像は${MAX_IMAGES}枚までです。` };
  }
  const images: FeedImage[] = [];
  for (const item of rawImages) {
    const key = item && typeof item === "object" ? (item as FeedImage).key : undefined;
    if (typeof key !== "string" || !MEDIA_KEY.test(key)) {
      return { ok: false, error: "画像のキーが不正です。アップロードからやり直してください。" };
    }
    const alt = item && typeof (item as FeedImage).alt === "string" ? (item as FeedImage).alt.trim() : "";
    if ([...alt].length > 200) return { ok: false, error: "alt は200文字までです。" };
    images.push({ key, alt });
  }
  return { ok: true, body, images };
}
