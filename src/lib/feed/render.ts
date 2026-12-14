import { escapeHtml } from "../html.ts";
import type { FeedImage, FeedLink, FeedPost } from "./types.ts";

export const FEED_START = "<!--feed:start-->";
export const FEED_END = "<!--feed:end-->";

export const MEDIA_ORIGIN = "https://media.slytxt.dev";

const URL_IN_TEXT = /https?:\/\/[^\s<>"'）)】」』\]、。]+/g;

function linkify(text: string): string {
  let result = "";
  let lastIndex = 0;
  for (const match of text.matchAll(URL_IN_TEXT)) {
    const start = match.index ?? 0;
    const rawUrl = match[0];
    result += escapeHtml(text.slice(lastIndex, start));
    const safeUrl = escapeHtml(rawUrl);
    result += `<a href="${safeUrl}" rel="noopener noreferrer" target="_blank">${safeUrl}</a>`;
    lastIndex = start + rawUrl.length;
  }
  return result + escapeHtml(text.slice(lastIndex));
}

function stripCardUrl(body: string, cardUrl: string): string {
  const matches = [...body.matchAll(URL_IN_TEXT)].map((match) => ({
    url: match[0],
    start: match.index ?? 0,
    end: (match.index ?? 0) + match[0].length
  }));
  if (matches.length === 0) return body;
  const target = cardUrl.replace(/\/$/, "");
  const exact = matches.filter((item) => item.url.replace(/\/$/, "") === target);
  const toRemove = exact.length > 0 ? exact : [matches[0]];
  let result = body;
  for (let index = toRemove.length - 1; index >= 0; index -= 1) {
    const { start, end } = toRemove[index];
    result = result.slice(0, start) + result.slice(end);
  }
  return result;
}

function renderBody(body: string, cardUrl?: string): string {
  let text = body;
  if (cardUrl) {
    text = stripCardUrl(text, cardUrl)
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n[ \t]+/g, "\n")
      .replace(/[ \t]{2,}/g, " ");
  }
  return text
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
    .map((paragraph) => `<p>${paragraph.split("\n").map(linkify).join("<br />")}</p>`)
    .join("\n");
}

function renderImages(images: FeedImage[]): { thumb: string; thumbs: string } {
  if (images.length === 0) return { thumb: "", thumbs: "" };
  const img = (image: FeedImage, cls: string) =>
    `<figure class="${cls}"><img src="${MEDIA_ORIGIN}/${escapeHtml(
      image.key
    )}" alt="${escapeHtml(image.alt)}" loading="lazy" decoding="async" /></figure>`;
  const thumb = img(images[0], "feed-item__thumb");
  const rest = images.slice(1);
  const thumbs =
    rest.length > 0
      ? `<div class="feed-item__thumbs">${rest.map((image) => img(image, "feed-item__figure")).join("")}</div>`
      : "";
  return { thumb, thumbs };
}

function renderLink(link: FeedLink | undefined): string {
  if (!link) return "";
  const parts = [
    link.image
      ? `<img class="feed-card__image" src="${escapeHtml(link.image)}" alt="" loading="lazy" decoding="async" />`
      : "",
    `<span class="feed-card__text">`,
    link.site ? `<span class="feed-card__site">${escapeHtml(link.site)}</span>` : "",
    link.title ? `<span class="feed-card__title">${escapeHtml(link.title)}</span>` : "",
    link.description
      ? `<span class="feed-card__description">${escapeHtml(link.description)}</span>`
      : "",
    `</span>`
  ].join("");
  return `<a class="feed-card" href="${escapeHtml(
    link.url
  )}" target="_blank" rel="noopener noreferrer">${parts}</a>`;
}

export function formatTimestamp(iso: string): { label: string; datetime: string } {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return { label: iso, datetime: iso };
  const label = new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  }).format(date);
  return { label, datetime: date.toISOString() };
}

function renderPost(post: FeedPost): string {
  const { label, datetime } = formatTimestamp(post.createdAt);
  const { thumb, thumbs } = renderImages(post.images);
  return `<li class="feed-item"><article>
${thumb}
<div class="feed-item__body">
${renderBody(post.body, post.link?.url)}
</div>
${thumbs}
${renderLink(post.link)}
<footer class="feed-item__foot"><time datetime="${escapeHtml(datetime)}">${escapeHtml(
    label
  )}</time></footer>
</article></li>`;
}

export type FeedItemsOptions = {

  nextHref?: string | null;
};

export function renderFeedItems(posts: FeedPost[], options: FeedItemsOptions = {}): string {

  if (posts.length === 0) {
    return '<p class="feed-empty">No posts yet</p>';
  }
  const more = options.nextHref
    ? `<a class="feed-more button" href="${escapeHtml(options.nextHref)}">もっと見る</a>`
    : "";
  return `<ol class="feed-list">${posts.map(renderPost).join("\n")}</ol>${more}`;
}

export function injectFeed(shell: string, itemsHtml: string): string | null {
  const start = shell.indexOf(FEED_START);
  const end = shell.indexOf(FEED_END, start + FEED_START.length);
  if (start === -1 || end === -1) return null;
  return `${shell.slice(0, start + FEED_START.length)}${itemsHtml}${shell.slice(end)}`;
}
