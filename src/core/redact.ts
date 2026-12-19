// Secret masking. Everything the hook stores (and everything sent to Haiku) goes
// through redact() first, so known secret formats never reach the disk.

export const MASK = '********';

const PATTERNS: RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
  /\bsk-(?:ant-)?[A-Za-z0-9_-]{20,}/g, // OpenAI / Anthropic
  /\bAKIA[0-9A-Z]{16}\b/g, // AWS access key id
  /\bgh[pousr]_[A-Za-z0-9]{30,}\b/g, // GitHub tokens
  /\bgithub_pat_[A-Za-z0-9_]{30,}\b/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g, // Slack
  /\bAIza[0-9A-Za-z_-]{35}\b/g, // Google API key
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, // JWT
];

// "password = hunter2", "api_key: 'abc…'", "TOKEN=…": the name stays, the value is masked.
// Quoted values are masked after "=" or ":". Unquoted ones only after "=" and when they
// do not look like code, so diffs such as `password: string` or `token = getToken()` stay readable.
const NAME = String.raw`[A-Za-z0-9_.-]*(?:password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|client[_-]?secret)[A-Za-z0-9_.-]*["']?`;
const QUOTED = new RegExp(String.raw`\b(${NAME}\s*[:=]\s*)(["'])([^"'\s]{4,})\2`, 'gi');
const UNQUOTED = new RegExp(String.raw`\b(${NAME}\s*=\s*)([^\s"'\`,;(){}\[\].]{4,})(?=[\s,;]|$)`, 'gim');
const BEARER = /\b(Bearer\s+)[A-Za-z0-9._~+/=-]{16,}/g;

/** Replaces known secret formats with ********. */
export function redact(text: string): string;
export function redact(text: string | undefined): string | undefined;
export function redact(text: string | undefined): string | undefined {
  if (!text) return text;
  let out = text;
  for (const re of PATTERNS) out = out.replace(re, MASK);
  out = out.replace(BEARER, `$1${MASK}`);
  out = out.replace(QUOTED, (m, name: string, quote: string, value: string) => (value === MASK ? m : `${name}${quote}${MASK}${quote}`));
  out = out.replace(UNQUOTED, (m, name: string, value: string) => (value === MASK ? m : `${name}${MASK}`));
  return out;
}
