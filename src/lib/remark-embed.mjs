import { decodeHtmlEntities, escapeHtml } from "./html.ts";

const VIDEO_ID = /^[A-Za-z0-9_-]{6,}$/;

function youtubeId(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const host = parsed.hostname.replace(/^(www\.|m\.)/, "");
  if (host === "youtu.be") {
    const id = parsed.pathname.slice(1).split("/")[0];
    return VIDEO_ID.test(id) ? id : null;
  }
  if (host !== "youtube.com") return null;
  if (parsed.pathname === "/watch") {
    const id = parsed.searchParams.get("v") ?? "";
    return VIDEO_ID.test(id) ? id : null;
  }
  const match = parsed.pathname.match(/^\/(?:shorts|live|embed)\/([A-Za-z0-9_-]{6,})/);
  return match ? match[1] : null;
}

function xPost(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const host = parsed.hostname.replace(/^www\./, "");
  if (host !== "x.com" && host !== "twitter.com") return null;
  const match = parsed.pathname.match(/^\/([A-Za-z0-9_]+)\/status\/(\d+)/);
  return match ? { user: match[1], id: match[2] } : null;
}

function spotifyItem(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.hostname !== "open.spotify.com") return null;

  const match = parsed.pathname.match(
    /^\/(?:intl-[A-Za-z]{2}(?:-[A-Za-z]{2})?\/)?(track|album|playlist|episode|show|artist)\/([A-Za-z0-9]{10,})/
  );
  return match ? { kind: match[1], id: match[2] } : null;
}

export function classifyEmbedUrl(raw) {
  const url = String(raw ?? "").trim();
  if (!/^https?:\/\/\S+$/.test(url)) return null;
  const video = youtubeId(url);
  if (video) return { type: "youtube", id: video, url };
  const item = spotifyItem(url);
  if (item) return { type: "spotify", ...item, url };
  const post = xPost(url);
  if (post) return { type: "x", ...post, url };
  return { type: "link", url };
}

export function youtubeEmbedHtml(id) {
  return `<div class="embed embed--youtube"><iframe src="https://www.youtube-nocookie.com/embed/${escapeHtml(id)}" title="YouTube video player" loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe></div>`;
}

export function spotifyEmbedHtml({ kind, id }) {

  const height = kind === "track" || kind === "episode" ? 152 : 352;
  return `<div class="embed embed--spotify"><iframe src="https://open.spotify.com/embed/${escapeHtml(kind)}/${escapeHtml(id)}" title="Spotify player" width="100%" height="${height}" loading="lazy" allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture" allowfullscreen></iframe></div>`;
}

export function xEmbedHtml({ url }) {
  const safe = escapeHtml(url);
  return `<div class="embed embed--x"><blockquote class="twitter-tweet" data-dnt="true"><a href="${safe}">${safe}</a></blockquote></div>`;
}

export function linkCardHtml({ url, ogp }) {
  let host = url;
  try {
    host = new URL(url).host;
  } catch {
  }
  const title = ogp?.title?.trim() || url;
  const description = ogp?.description?.trim()
    ? `<span class="link-card__desc">${escapeHtml(ogp.description.trim())}</span>`
    : "";
  const image = ogp?.image
    ? `<img class="link-card__image" src="${escapeHtml(ogp.image)}" alt="" loading="lazy" decoding="async">`
    : "";
  return `<a class="link-card" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${image}<span class="link-card__body"><span class="link-card__title">${escapeHtml(title)}</span>${description}<span class="link-card__host">${escapeHtml(host)}</span></span></a>`;
}

const ogpCache = new Map();


function parseMetaAttributes(tag) {
  const attrs = new Map();
  const body = tag.replace(/^<meta\b/i, "").replace(/\/?>$/, "");
  const pattern = /(?:^|\s)([a-zA-Z_:][a-zA-Z0-9_.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>\x60]+))/g;
  for (const match of body.matchAll(pattern)) {
    const name = match[1].toLowerCase();
    const value = match[2] ?? match[3] ?? match[4] ?? "";
    if (!attrs.has(name)) attrs.set(name, value);
  }
  return attrs;
}

function metaContent(html, keys) {
  const tags = html.match(/<meta(?=\s)(?:"[^"]*"|'[^']*'|[^>"'])*>/gi) ?? [];
  const byKey = new Map();
  for (const tag of tags) {
    const attrs = parseMetaAttributes(tag);
    const key = (attrs.get("property") ?? attrs.get("name") ?? "").toLowerCase();
    const content = attrs.get("content");
    if (key && content && !byKey.has(key)) {
      byKey.set(key, decodeHtmlEntities(content));
    }
  }
  for (const target of keys) {
    const found = byKey.get(target.toLowerCase());
    if (found) return found;
  }
  return "";
}

async function readBoundedText(response, maxBytes) {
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

function safeImageUrl(raw, base) {
  if (!raw) return "";
  try {
    const parsed = new URL(raw, base);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "";
    return parsed.href;
  } catch {
    return "";
  }
}

export async function fetchOgp(url) {
  if (process.env.SLYTXT_SKIP_OGP === "1") return null;
  if (ogpCache.has(url)) return ogpCache.get(url);
  const promise = (async () => {
    try {
      const response = await fetch(url, {
        redirect: "follow",
        signal: AbortSignal.timeout(5000),
        headers: {
          "user-agent": "Mozilla/5.0 (compatible; slytxt-lab/1.0; +https://slytxt.dev)",
          accept: "text/html,application/xhtml+xml"
        }
      });
      if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        return null;
      }
      const contentType = response.headers.get("content-type") ?? "";
      if (!contentType.includes("html")) {
        await response.body?.cancel().catch(() => {});
        return null;
      }
      const html = await readBoundedText(response, 200_000);
      const title =
        metaContent(html, ["og:title", "twitter:title"]) ||
        decodeHtmlEntities(html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1] ?? "");
      if (!title) return null;
      const description = metaContent(html, [
        "og:description",
        "twitter:description",
        "description"
      ]);
      const image = safeImageUrl(
        metaContent(html, ["og:image", "twitter:image"]),
        response.url || url
      );
      return { title, description, image };
    } catch {
      return null;
    }
  })();
  ogpCache.set(url, promise);
  return promise;
}

function paragraphUrl(node) {
  if (node?.type !== "paragraph" || !Array.isArray(node.children)) return null;
  if (node.children.length !== 1) return null;
  const child = node.children[0];
  if (child.type === "link") {
    const only = child.children?.length === 1 ? child.children[0] : null;
    if (only?.type === "text" && only.value.trim() === child.url) return child.url;
    return null;
  }
  if (child.type === "text") {
    const value = child.value.trim();
    return /^https?:\/\/\S+$/.test(value) ? value : null;
  }
  return null;
}

export async function embedHtmlForUrl(url, fetchOgpFn = fetchOgp) {
  const classified = classifyEmbedUrl(url);
  if (!classified) return null;
  if (classified.type === "youtube") return youtubeEmbedHtml(classified.id);
  if (classified.type === "spotify") return spotifyEmbedHtml(classified);
  if (classified.type === "x") return xEmbedHtml(classified);
  return linkCardHtml({ url: classified.url, ogp: await fetchOgpFn(classified.url) });
}

export const embedMdastPlugin = {
  name: "slytxt-embed",
  async paragraph(node, ctx) {
    const url = paragraphUrl(node);
    if (!url) return;
    const html = await embedHtmlForUrl(url);
    if (html) ctx.replaceNode(node, { type: "html", value: html });
  }
};
