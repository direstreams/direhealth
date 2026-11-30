import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export const fail = (status, message) => { throw new HttpError(status, message); };

export const sha256 = (text) => createHash("sha256").update(text).digest("base64url");
export const hmac = (secret, text) => createHmac("sha256", secret).update(text).digest("base64url");
export const randomId = (bytes = 9) => randomBytes(bytes).toString("base64url");
export function safeEqual(a, b) {
  const x = createHash("sha256").update(String(a)).digest();
  const y = createHash("sha256").update(String(b)).digest();
  return timingSafeEqual(x, y);
}

// Input checks: every value from a browser or game server goes through one of these.
export function text(value, max, { required = false, name = "Field" } = {}) {
  if (value === undefined || value === null) value = "";
  if (typeof value !== "string") fail(400, `${name} must be text.`);
  const out = value.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").trim();
  if (required && !out) fail(400, `${name} is required.`);
  if (out.length > max) fail(400, `${name} is too long (limit ${max}).`);
  return out;
}
export function oneOf(value, allowed, name = "Value") {
  if (!allowed.includes(value)) fail(400, `${name} is not a valid choice.`);
  return value;
}
export function matching(value, pattern, name = "Value") {
  if (typeof value !== "string" || !pattern.test(value)) fail(400, `${name} is not valid.`);
  return value;
}
export const own = (object, key) => (Object.hasOwn(object, key) ? object[key] : undefined);
export function number(value, min, max, name = "Number") {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) fail(400, `${name} is out of range.`);
  return value;
}

export const PATTERNS = {
  userId: /^[1-9][0-9]{0,19}$/,
  slug: /^[a-z][a-z0-9_]{0,23}$/,
  callsign: /^[A-Z0-9][A-Z0-9-]{1,7}$/,
  callId: /^DH[0-9]{4}-[0-9]{4,6}$/,
  shortId: /^[A-Za-z0-9_-]{4,40}$/,
  code: /^[A-Z][A-Z0-9_]{1,29}$/,
};
