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
  const ext = Object.hasOwn(IMAGE_TYPES, contentType) ? IMAGE_TYPES[contentType] : undefined;
  if (!ext) return null;
  let hex = "";
  for (let index = 0; index < 32; index += 1) {
    hex += Math.floor(random() * 16).toString(16);
  }
  return `${hex}.${ext}`;
}

export const FEED_URL_PATTERN = /https?:\/\/[^\s<>"'）)】」』\]、。]+/g;

export function firstUrl(body: string): string | null {
  const match = body.match(/https?:\/\/[^\s<>"'）)】」』\]、。]+/);
  return match ? match[0] : null;
}

function isPrivateIpv4Octets(octets: number[]): boolean {
  if (octets.length !== 4 || octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b, c] = octets;
  if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
  if (a === 192 && b === 168) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 198 && b === 51 && c === 100) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  return false;
}

function isPrivateIpv4(host: string): boolean {
  const match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!match) return false;
  return isPrivateIpv4Octets(match.slice(1).map(Number));
}

function parseIpv6Groups(host: string): number[] | null {
  let normalized = host;
  const ipv4Tail = normalized.match(/:(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Tail) {
    const octets = ipv4Tail.slice(1).map(Number);
    if (octets.some((n) => n > 255)) return null;
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    normalized = normalized.slice(0, ipv4Tail.index) + `:${hi}:${lo}`;
  }

  const halves = normalized.split("::");
  if (halves.length > 2) return null;

  const parseSide = (part: string): number[] | null => {
    if (!part) return [];
    const items = part.split(":");
    const values: number[] = [];
    for (const item of items) {
      if (!/^[0-9a-f]{1,4}$/.test(item)) return null;
      values.push(Number.parseInt(item, 16));
    }
    return values;
  };

  const left = parseSide(halves[0]);
  if (!left) return null;
  if (halves.length === 1) return left.length === 8 ? left : null;

  const right = parseSide(halves[1]);
  if (!right) return null;
  const fill = 8 - left.length - right.length;
  if (fill < 1) return null;
  return [...left, ...new Array<number>(fill).fill(0), ...right];
}

function isPrivateIpv6(host: string): boolean {
  const groups = parseIpv6Groups(host);
  if (!groups) return true;
  const [g0, g1, g2, g3, g4, g5, g6, g7] = groups;

  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0xffff) {
    return isPrivateIpv4Octets([g6 >> 8, g6 & 0xff, g7 >> 8, g7 & 0xff]);
  }
  if ((g0 & 0xe000) !== 0x2000) return true;
  if (g0 === 0x2001 && ((g1 & 0xfe00) === 0 || g1 === 0x0db8)) return true;
  if (g0 === 0x2002) return true;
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
  const host = url.hostname.toLowerCase().replace(/^\[(.*)\]$/, "$1").replace(/\.+$/, "");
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

function parseMetaAttributes(tag: string): Map<string, string> {
  const attrs = new Map<string, string>();
  const body = tag.replace(/^<meta\b/i, "").replace(/\/?>$/, "");
  const pattern = /(?:^|\s)([a-zA-Z_:][a-zA-Z0-9_.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>\x60]+))/g;
  for (const match of body.matchAll(pattern)) {
    const name = match[1].toLowerCase();
    const value = match[2] ?? match[3] ?? match[4] ?? "";
    if (!attrs.has(name)) attrs.set(name, value);
  }
  return attrs;
}

function metaContent(html: string, key: string): string | undefined {
  const target = key.toLowerCase();
  const tags = html.match(/<meta(?=\s)(?:"[^"]*"|'[^']*'|[^>"'])*>/gi) ?? [];
  for (const tag of tags) {
    const attrs = parseMetaAttributes(tag);
    const attr = attrs.get("property") ?? attrs.get("name");
    if (!attr || attr.toLowerCase() !== target) continue;
    const raw = attrs.get("content");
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
