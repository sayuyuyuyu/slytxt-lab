import { handleFeedApi } from "../../../src/lib/feed/api.ts";

const SECURITY_HEADERS = [
  ["strict-transport-security", "max-age=31536000; includeSubDomains"],
  ["x-content-type-options", "nosniff"],
  ["referrer-policy", "strict-origin-when-cross-origin"],
  ["x-frame-options", "DENY"],
  ["content-security-policy", "frame-ancestors 'none'"]
];

function withSecurityHeaders(response) {
  const headers = new Headers(response.headers);
  for (const [name, value] of SECURITY_HEADERS) {
    if (!headers.has(name)) headers.set(name, value);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    let response;
    if (url.pathname.startsWith("/api/")) {
      response = await handleFeedApi({ request, env });
    } else if (!env.ASSETS) {
      response = new Response("投稿画面が見つかりません（ASSETS 未設定）。", {
        status: 500,
        headers: { "content-type": "text/plain; charset=utf-8" }
      });
    } else {
      response = await env.ASSETS.fetch(request);
    }
    return withSecurityHeaders(response);
  }
};
