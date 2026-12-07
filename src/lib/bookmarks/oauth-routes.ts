import { authorizeUrl, createPkce, exchangeCode, fetchUserId, STATE_KEY } from "./oauth.ts";
import { oauthResultPage } from "./oauth-page.ts";
import { matchesSecret, randomToken } from "./secret.ts";
import { SNAPSHOT_KEY } from "./feed.ts";
import { escapeHtml } from "../html.ts";
import { TOKEN_KEY } from "./x.ts";
import type { BookmarksEnv } from "./types.ts";
import type { WorkerContext } from "../worker-context.ts";

export async function handleConnect(context: WorkerContext<BookmarksEnv>): Promise<Response> {
  const url = new URL(context.request.url);
  const key = url.searchParams.get("key") ?? context.request.headers.get("x-admin-token");
  if (!matchesSecret(key ?? undefined, context.env.BOOKMARKS_ADMIN_TOKEN)) {
    return new Response("Not Found", {
      status: 404,
      headers: { "cache-control": "private, no-store" }
    });
  }
  if (!context.env.X_CLIENT_ID) {
    return oauthResultPage("設定が足りません", "<p>X_CLIENT_ID が設定されていません。</p>", 500);
  }

  const state = randomToken(16);
  const { verifier, challenge } = await createPkce();
  await context.env.BOOKMARKS.put(`${STATE_KEY}${state}`, verifier, { expirationTtl: 600 });

  const redirectUri = new URL("/api/bookmarks/callback", url.origin).href;
  const location = authorizeUrl({
    clientId: context.env.X_CLIENT_ID,
    redirectUri,
    state,
    challenge
  });
  return new Response(null, {
    status: 302,
    headers: {
      location,
      "cache-control": "private, no-store"
    }
  });
}

export async function handleCallback(context: WorkerContext<BookmarksEnv>): Promise<Response> {
  const url = new URL(context.request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const clientId = context.env.X_CLIENT_ID;

  if (!clientId) return oauthResultPage("設定が足りません", "<p>X_CLIENT_ID が設定されていません。</p>", 500);
  if (!code || !state) {
    const reason = url.searchParams.get("error") ?? "認可コードがありません";
    return oauthResultPage("接続できませんでした", `<p>${escapeHtml(reason)}</p>`, 400);
  }

  const verifier = await context.env.BOOKMARKS.get(`${STATE_KEY}${state}`);
  if (!verifier) {
    return oauthResultPage("接続できませんでした", "<p>認可の有効期限が切れています。もう一度やり直してください。</p>", 400);
  }
  await context.env.BOOKMARKS.delete(`${STATE_KEY}${state}`);

  try {
    const doFetch = fetch.bind(globalThis);
    const tokens = await exchangeCode({
      clientId,
      clientSecret: context.env.X_CLIENT_SECRET,
      code,
      redirectUri: new URL("/api/bookmarks/callback", url.origin).href,
      verifier,
      fetch: doFetch,
      now: () => Date.now()
    });
    tokens.userId = await fetchUserId(doFetch, tokens.accessToken);
    await context.env.BOOKMARKS.put(TOKEN_KEY, JSON.stringify(tokens));

    await context.env.BOOKMARKS.delete(SNAPSHOT_KEY);
  } catch (error) {
    const message = error instanceof Error ? error.message : "不明なエラー";
    return oauthResultPage("接続できませんでした", `<p>${escapeHtml(message)}</p>`, 400);
  }

  const target = context.env.BOOKMARKS_SECRET
    ? `/bm/${encodeURIComponent(context.env.BOOKMARKS_SECRET)}/`
    : "/";
  return oauthResultPage(
    "接続しました",
    `<p>ブックマークを取得できるようになりました。</p><p><a href="${escapeHtml(target)}">一覧を見る</a></p>`
  );
}
