import { branchName, contentPath, publicUrl, type PublishCategory } from "./slug.ts";

export type GitHubSettings = {
  owner: string;
  repo: string;
  token: string;
  baseBranch: string;
};

export type GitHubResponse = {
  status: number;
  json: unknown;
  text?: string;
};

export type GitHubRequest = (options: {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: string;
}) => Promise<GitHubResponse>;

export class PublishError extends Error {}

export type PublishInput = {
  category: PublishCategory;
  slug: string;
  title: string;
  content: string;
  prBody?: string;
};

export type PublishResult = {
  branch: string;
  path: string;
  prUrl: string;
  prNumber: number;
  url: string;

  autoMerge: boolean;
};

export function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function encodePath(path: string): string {
  return encodeURIComponent(path).replace(/%2F/g, "/");
}

function apiUrl(settings: GitHubSettings, path: string): string {
  const owner = settings.owner.trim();
  const repo = settings.repo.trim();
  if (!owner || !repo) {
    throw new PublishError("設定で GitHub のオーナーとリポジトリを指定してください。");
  }
  return `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}${path}`;
}

function headers(settings: GitHubSettings): Record<string, string> {
  return {
    authorization: `Bearer ${settings.token}`,
    accept: "application/vnd.github+json",
    "content-type": "application/json",
    "x-github-api-version": "2022-11-28"
  };
}

async function call(
  request: GitHubRequest,
  settings: GitHubSettings,
  method: string,
  path: string,
  body?: unknown
): Promise<GitHubResponse> {
  return request({
    url: apiUrl(settings, path),
    method,
    headers: headers(settings),
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
}

function messageOf(response: GitHubResponse): string {
  const payload = response.json as { message?: string } | null;
  return payload?.message ?? response.text?.slice(0, 200) ?? `HTTP ${response.status}`;
}

export async function publishNote(
  request: GitHubRequest,
  settings: GitHubSettings,
  input: PublishInput
): Promise<PublishResult> {
  const branch = branchName(input.category, input.slug);
  const path = contentPath(input.category, input.slug);
  const baseBranch = settings.baseBranch.trim() || "main";
  const encodedBranch = encodePath(branch);
  const encodedPath = encodePath(path);

  const base = await call(request, settings, "GET", `/git/ref/heads/${encodePath(baseBranch)}`);
  if (base.status === 404) {
    throw new PublishError(`ベースブランチ ${baseBranch} が見つかりません。`);
  }
  if (base.status !== 200) throw new PublishError(`ブランチを読めませんでした: ${messageOf(base)}`);
  const baseSha = (base.json as { object?: { sha?: string } } | null)?.object?.sha;
  if (!baseSha) throw new PublishError(`ブランチ ${baseBranch} の SHA を読めませんでした。`);

  const created = await call(request, settings, "POST", "/git/refs", {
    ref: `refs/heads/${branch}`,
    sha: baseSha
  });
  if (created.status !== 201) {
    if (created.status === 422) {
      throw new PublishError(`ブランチ ${branch} は既にあります。PR を確認してください。`);
    }
    throw new PublishError(`ブランチを作れませんでした: ${messageOf(created)}`);
  }

  const rollbackBranch = async (): Promise<void> => {
    try {
      await call(request, settings, "DELETE", `/git/refs/heads/${encodedBranch}`);
    } catch {
    }
  };

  let prJson: { html_url?: string; number?: number; node_id?: string } | null = null;
  try {
    const existing = await call(
      request,
      settings,
      "GET",
      `/contents/${encodedPath}?ref=${encodeURIComponent(branch)}`
    );
    const existingSha =
      existing.status === 200 ? (existing.json as { sha?: string } | null)?.sha : undefined;
    const put = await call(request, settings, "PUT", `/contents/${encodedPath}`, {
      message: `post: ${input.title || input.slug}`,
      content: toBase64(input.content),
      branch,
      ...(existingSha ? { sha: existingSha } : {})
    });
    if (put.status !== 201 && put.status !== 200) {
      throw new PublishError(`ファイルを書けませんでした: ${messageOf(put)}`);
    }

    const pr = await call(request, settings, "POST", "/pulls", {
      title: input.title || input.slug,
      head: branch,
      base: baseBranch,
      body: input.prBody ?? "執筆ツール（Obsidian）から投稿。"
    });
    if (pr.status !== 201) throw new PublishError(`PR を作れませんでした: ${messageOf(pr)}`);
    prJson = (pr.json as { html_url?: string; number?: number; node_id?: string } | null) ?? null;
  } catch (error) {
    await rollbackBranch();
    throw error;
  }

  let autoMerge = false;
  if (prJson?.node_id) {
    try {
      const gql = await request({
        url: "https://api.github.com/graphql",
        method: "POST",
        headers: headers(settings),
        body: JSON.stringify({
          query:
            "mutation($id: ID!) { enablePullRequestAutoMerge(input: { pullRequestId: $id, mergeMethod: SQUASH }) { clientMutationId } }",
          variables: { id: prJson.node_id }
        })
      });
      const payload = gql.json as {
        errors?: unknown[];
        data?: { enablePullRequestAutoMerge?: unknown };
      } | null;
      autoMerge =
        gql.status === 200 &&
        !payload?.errors?.length &&
        Boolean(payload?.data?.enablePullRequestAutoMerge);
    } catch {
      autoMerge = false;
    }
  }

  return {
    branch,
    path,
    prUrl: prJson?.html_url ?? "",
    prNumber: prJson?.number ?? 0,
    url: publicUrl(input.category, input.slug),
    autoMerge
  };
}

export type PublishOutcome =
  | { state: "pending" }
  | { state: "merged" }
  | { state: "failed"; reason: string };

const REQUIRED_CHECK = "ci";
const FAILED_CONCLUSIONS = new Set(["failure", "timed_out", "startup_failure", "action_required"]);

type CheckRun = {
  id?: number;
  name?: string;
  conclusion?: string | null;
  started_at?: string;
};

function latestCheckRun(checks: CheckRun[], name: string): CheckRun | undefined {
  const matching = checks.filter((check) => check.name === name);
  if (matching.length === 0) return undefined;
  return matching.reduce((latest, current) => {
    if (typeof latest.id === "number" && typeof current.id === "number") {
      return current.id >= latest.id ? current : latest;
    }
    if (latest.started_at && current.started_at) {
      return current.started_at >= latest.started_at ? current : latest;
    }
    return current;
  });
}

export async function readPublishOutcome(
  request: GitHubRequest,
  settings: GitHubSettings,
  prNumber: number
): Promise<PublishOutcome> {
  const pr = await call(request, settings, "GET", `/pulls/${prNumber}`);
  if (pr.status !== 200) return { state: "pending" };
  const json = pr.json as { merged?: boolean; state?: string; head?: { sha?: string } } | null;
  if (json?.merged) return { state: "merged" };
  if (json?.state === "closed") {
    return { state: "failed", reason: "PR がマージされずに閉じられました。" };
  }
  const sha = json?.head?.sha;
  if (!sha) return { state: "pending" };
  const runs = await call(request, settings, "GET", `/commits/${sha}/check-runs`);
  if (runs.status === 401 || runs.status === 403) {
    return {
      state: "failed",
      reason: "CI の状態を読めませんでした（GitHub トークンに Checks: Read-only 権限が必要です）。"
    };
  }
  if (runs.status !== 200) return { state: "pending" };
  const checks = (runs.json as { check_runs?: CheckRun[] } | null)?.check_runs ?? [];
  const latest = latestCheckRun(checks, REQUIRED_CHECK);
  const failed = Boolean(latest && FAILED_CONCLUSIONS.has(latest.conclusion ?? ""));
  return failed ? { state: "failed", reason: "CI が失敗しました。" } : { state: "pending" };
}
