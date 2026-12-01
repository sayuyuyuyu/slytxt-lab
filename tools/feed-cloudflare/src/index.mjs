import { handleFeedApi } from "../../../src/lib/feed/api.ts";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      return handleFeedApi({ request, env });
    }
    if (!env.ASSETS) {
      return new Response("投稿画面が見つかりません（ASSETS 未設定）。", {
        status: 500,
        headers: { "content-type": "text/plain; charset=utf-8" }
      });
    }
    return env.ASSETS.fetch(request);
  }
};
