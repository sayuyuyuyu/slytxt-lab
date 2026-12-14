const PUBLIC_PREFIX = "pub/";
const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;

const KEY_PATTERN =
  /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{32})\.(jpg|png|gif|webp)$/;

const CONTENT_TYPES = new Map([
  ["jpg", "image/jpeg"],
  ["png", "image/png"],
  ["gif", "image/gif"],
  ["webp", "image/webp"]
]);

function notFound() {
  return new Response("not found", {
    status: 404,
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" }
  });
}

function jsonError(status, message) {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
  });
}

function matchesToken(candidate, expected) {
  if (!candidate || !expected) return false;
  const maxLength = Math.max(candidate.length, expected.length);
  let diff = candidate.length ^ expected.length;
  for (let i = 0; i < maxLength; i += 1) {
    const left = i < candidate.length ? candidate.charCodeAt(i) : 0;
    const right = i < expected.length ? expected.charCodeAt(i) : 0;
    diff |= left ^ right;
  }
  return diff === 0;
}

async function readBoundedBytes(request, limit) {
  const reader = request.body?.getReader();
  if (!reader) {
    const buffer = await request.arrayBuffer();
    return buffer.byteLength > limit ? null : new Uint8Array(buffer);
  }
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      total += value.byteLength;
      if (total > limit) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

async function handleUpload(request, env, name) {
  const token = env.UPLOAD_TOKEN;
  if (!token) return jsonError(503, "アップロードは有効になっていません。");
  if (!matchesToken(request.headers.get("authorization") ?? "", `Bearer ${token}`)) {
    return jsonError(401, "トークンが違います。");
  }
  const ext = name.split(".").pop();
  const expectedType = CONTENT_TYPES.get(ext);
  const contentType = (request.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (!expectedType || contentType !== expectedType) {
    return jsonError(415, "画像の形式がキーと一致しません。");
  }
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > MAX_UPLOAD_BYTES) {
    return jsonError(413, "画像が 8MB を超えています。");
  }
  const body = await readBoundedBytes(request, MAX_UPLOAD_BYTES);
  if (!body) return jsonError(413, "画像が 8MB を超えています。");
  if (body.byteLength === 0) return jsonError(400, "画像が空です。");
  await env.MEDIA.put(`${PUBLIC_PREFIX}${name}`, body, {
    httpMetadata: { contentType: expectedType }
  });
  return new Response(JSON.stringify({ key: name, url: `https://media.slytxt.dev/${name}` }), {
    status: 201,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    let name;
    try {
      name = decodeURIComponent(url.pathname.replace(/^\//, ""));
    } catch {

      return notFound();
    }
    if (request.method === "PUT") {
      if (!KEY_PATTERN.test(name)) return notFound();
      return handleUpload(request, env, name);
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("method not allowed", {
        status: 405,
        headers: { allow: "GET, HEAD, PUT" }
      });
    }
    if (!KEY_PATTERN.test(name)) return notFound();

    const object =
      request.method === "HEAD"
        ? await env.MEDIA.head(`${PUBLIC_PREFIX}${name}`)
        : await env.MEDIA.get(`${PUBLIC_PREFIX}${name}`);
    if (!object) return notFound();

    const ext = name.split(".").pop();
    const headers = {
      "content-type":
        object.httpMetadata?.contentType ?? CONTENT_TYPES.get(ext) ?? "application/octet-stream",

      "cache-control": "public, max-age=31536000, s-maxage=300, immutable",
      "x-content-type-options": "nosniff",
      etag: object.httpEtag
    };
    if (request.method === "HEAD") {
      return new Response(null, { headers: { ...headers, "content-length": String(object.size) } });
    }
    return new Response(object.body, { headers });
  }
};
