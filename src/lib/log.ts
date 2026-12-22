// Structured server logs: one JSON line per event, with secrets taken out first. Keys named like a secret are
// replaced, and so is anything inside a string that looks like an API key, a bearer token or an email address.
const SECRET_KEY = /(key|token|secret|password|authorization|cookie|refresh)/i;
const SECRET_TEXT: [RegExp, string][] = [
  [/AIza[0-9A-Za-z_-]{20,}/g, 'AIza…'],
  [/sk-(ant-)?[0-9A-Za-z_-]{16,}/g, 'sk-…'],
  [/\b(gsk_|xai-|csk-|tgp_v1_)[0-9A-Za-z_-]{16,}/g, '$1…'],
  [/\bBearer\s+[^\s"']+/gi, 'Bearer …'],
  [/ya29\.[0-9A-Za-z_-]+/g, 'ya29.…'],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '<email>'],
];

/** A copy with secrets removed, safe to print. Pure. */
export function redact(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return SECRET_TEXT.reduce((s, [re, to]) => s.replace(re, to), value);
  if (value instanceof Error) return { name: value.name, message: redact(value.message) };
  if (!value || typeof value !== 'object' || depth > 4) return value;
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [k, SECRET_KEY.test(k) ? '[redacted]' : redact(v, depth + 1)]),
  );
}

export function log(level: 'info' | 'warn' | 'error', scope: string, msg: string, data?: Record<string, unknown>) {
  const line = JSON.stringify({
    at: new Date().toISOString(),
    level,
    scope,
    msg: redact(msg),
    ...(data ? { data: redact(data) } : {}),
  });
  (level === 'error' ? console.error : level === 'warn' ? console.warn : console.log)(line);
}
