export function matchesSecret(candidate: string | undefined, expected: string | undefined): boolean {
  if (!expected || !candidate) return false;
  const maxLength = Math.max(candidate.length, expected.length);
  let diff = candidate.length ^ expected.length;
  for (let index = 0; index < maxLength; index += 1) {
    const left = index < candidate.length ? candidate.charCodeAt(index) : 0;
    const right = index < expected.length ? expected.charCodeAt(index) : 0;
    diff |= left ^ right;
  }
  return diff === 0;
}

export function randomToken(bytes = 24): string {
  const buffer = new Uint8Array(bytes);
  crypto.getRandomValues(buffer);
  return base64Url(buffer);
}

export function base64Url(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}
