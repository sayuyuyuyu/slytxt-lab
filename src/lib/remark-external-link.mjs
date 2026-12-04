const FAVICON = "https://www.google.com/s2/favicons";

export function externalLinkData(rawUrl, siteHost) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl ?? ""));
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  const host = parsed.hostname.replace(/^www\./, "").toLowerCase();
  if (!host) return null;
  if (host === String(siteHost ?? "").replace(/^www\./, "").toLowerCase()) return null;
  return { host, icon: `${FAVICON}?domain=${host}&sz=32` };
}

export function externalLinkProperties(rawUrl, siteHost) {
  const data = externalLinkData(rawUrl, siteHost);
  if (!data) return null;
  return {
    className: ["external-link"],
    style: `--link-icon:url("${data.icon}")`
  };
}

export function markExternalLink(node, ctx, siteHost) {
  if (node?.type !== "link") return;
  const properties = externalLinkProperties(node.url, siteHost);
  if (!properties) return;
  const previous = node.data?.hProperties ?? {};
  const names = Array.isArray(previous.className)
    ? previous.className
    : previous.className
      ? [previous.className]
      : [];
  ctx.setField(node, "data", {
    ...node.data,
    hProperties: { ...previous, ...properties, className: [...names, "external-link"] }
  });
}

export function externalLinkPlugin(siteHost) {
  return {
    name: "slytxt-external-link",
    link(node, ctx) {
      markExternalLink(node, ctx, siteHost);
    }
  };
}
