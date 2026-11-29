const MASK = '•••';
const MAX_READ = 4_000;

const TOKEN_SHAPES: readonly RegExp[] = [
  /\bsk-[\w-]{16,}/g,
  /\b(?:ghp|gho|ghu|ghs|ghr)_\w{16,}/g,
  /\bgithub_pat_\w{16,}/g,
  /\bglpat-[\w-]{16,}/g,
  /\bpk_\d+_\w{16,}/g,
  /\bxox[abeoprs]-[\w-]{10,}/g,
  /\bAKIA[\dA-Z]{12,}/g,
  /\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]*/g,
];

const CREDENTIAL_IN_ADDRESS = /(\/\/[^\s:/@]+:)[^\s/@]+@/g;
const AUTHORIZATION = /\b(bearer|basic)\s+[\w+./=~-]{6,}/gi;
const NAMED_SECRET =
  /\b([\w-]*(?:password|passwd|secret|token|apikey|api_key|api-key|credential)[\w-]*)(["']?\s*[:=]\s*["']?)[^\s"',;&]+/gi;
const SECRET_OPTION = /(--(?:password|token|secret|api-key)\s+)\S+/gi;

export function withSecretsMasked(text: string): string {
  let masked = text.slice(0, MAX_READ);
  masked = masked.replace(AUTHORIZATION, `$1 ${MASK}`);
  masked = masked.replace(CREDENTIAL_IN_ADDRESS, `$1${MASK}@`);
  masked = masked.replace(SECRET_OPTION, `$1${MASK}`);
  masked = masked.replace(NAMED_SECRET, `$1$2${MASK}`);
  for (const shape of TOKEN_SHAPES) masked = masked.replace(shape, MASK);
  return masked;
}

export function oneLine(text: string, length: number): string {
  const flat = withSecretsMasked(text).replace(/\s+/g, ' ').trim();
  return flat.length > length ? `${flat.slice(0, length - 1)}…` : flat;
}
