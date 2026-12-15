const REDACTED = "[REDACTED]";

const PATTERNS: RegExp[] = [
  /\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi,
  /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g,
  /\b(sk_live|sk_test|rk_live|rk_test)_[A-Za-z0-9]+\b/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bAuthorization:\s*.+$/gim,
  /https?:\/\/[^/\s:]+:[^@/\s]+@[^\s]+/gi,
  /([?&](?:token|key|secret|password|auth|access_token|api_key)=)[^&\s]+/gi,
];

const ENV_LINE = /^([A-Za-z_]*(?:KEY|TOKEN|SECRET|PASSWORD|AUTH)[A-Za-z0-9_]*)\s*=\s*(.+)$/i;

/**
 * Redact secrets from free-form text before it is persisted.
 */
export function redactSecrets(text: string): string {
  let out = text;
  for (const pattern of PATTERNS) {
    out = out.replace(pattern, (match, g1?: string) => {
      if (match.includes("://") && match.includes("@")) {
        return match.replace(/\/\/[^@]+@/, `//${REDACTED}@`);
      }
      if (typeof g1 === "string" && (g1.startsWith("?") || g1.startsWith("&"))) {
        return `${g1}${REDACTED}`;
      }
      return REDACTED;
    });
  }
  return out
    .split(/\r?\n/)
    .map((line) => {
      const env = ENV_LINE.exec(line);
      if (env?.[1]) {
        return `${env[1]}=${REDACTED}`;
      }
      return line;
    })
    .join("\n");
}

export function redactUnknown(value: unknown): unknown {
  if (typeof value === "string") {
    return redactSecrets(value);
  }
  if (Array.isArray(value)) {
    return value.map((v) => redactUnknown(v));
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (/(KEY|TOKEN|SECRET|PASSWORD|AUTH)/i.test(k) && typeof v === "string") {
        out[k] = REDACTED;
      } else {
        out[k] = redactUnknown(v);
      }
    }
    return out;
  }
  return value;
}
