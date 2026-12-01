import { publicUrl, type PublishCategory } from "./slug.ts";

export function xIntentUrl(title: string, articleUrl: string): string {
  return `https://twitter.com/intent/tweet?text=${encodeURIComponent(String(title ?? ""))}&url=${encodeURIComponent(articleUrl)}`;
}

export type ShareTarget = {
  articleUrl: string;
  xUrl: string;
};

export function shareTarget(
  category: PublishCategory,
  slug: string,
  title: string,
): ShareTarget {
  const articleUrl = publicUrl(category, slug);
  return { articleUrl, xUrl: xIntentUrl(title, articleUrl) };
}
