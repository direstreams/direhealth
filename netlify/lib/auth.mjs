import { fail, hmac, matching, PATTERNS, randomId, safeEqual, sha256, text } from "./util.mjs";
import { readState, transact, writeLog } from "./store.mjs";

const SESSION_HOURS = 12;
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export const ROLES = ["owner", "manager", "dispatcher", "calltaker", "crew", "pending", "blocked"];
const PERMISSIONS = {
  owner: ["board", "dispatch", "take", "units", "radio", "epcr", "epcr.all", "pulse", "pulse.manage", "logs", "users", "settings", "delete"],
  manager: ["board", "dispatch", "take", "units", "radio", "epcr", "epcr.all", "pulse", "pulse.manage", "logs", "users", "settings", "delete"],
  dispatcher: ["board", "dispatch", "take", "units", "radio", "epcr", "epcr.all", "pulse"],
  calltaker: ["board", "take", "pulse"],
  crew: ["epcr", "pulse"],
  pending: [],
  blocked: [],
};
export const permissionsFor = (role) => PERMISSIONS[role] || [];
export const can = (user, permission) => permissionsFor(user.role).includes(permission);
export const need = (user, permission) => { if (!can(user, permission)) fail(403, "Your account is not allowed to do that."); };

export const owners = (env) => String(env.OWNER_ROBLOX_IDS || "").split(/[,\s]+/).filter((id) => PATTERNS.userId.test(id));

async function sessionSecret(ctx) {
  if (ctx.env.SESSION_SECRET && ctx.env.SESSION_SECRET.length >= 16) return ctx.env.SESSION_SECRET;
  let found = await ctx.store.getWithMetadata("secret/session", { type: "json" });
  if (!found) {
    await ctx.store.setJSON("secret/session", { value: randomId(32) }, { onlyIfNew: true });
    found = await ctx.store.getWithMetadata("secret/session", { type: "json" });
  }
  return found.data.value;
}

async function sign(ctx, payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return body + "." + hmac(await sessionSecret(ctx), body);
}

async function unsign(ctx, token) {
  if (typeof token !== "string") return null;
  const [body, mac] = token.split(".");
  if (!body || !mac || !safeEqual(mac, hmac(await sessionSecret(ctx), body))) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    return payload.exp > Date.now() ? payload : null;
  } catch { return null; }
}

export function readCookie(request, name) {
  for (const part of (request.headers.get("cookie") || "").split(";")) {
    const at = part.indexOf("=");
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return null;
}

export function cookie(request, name, value, maxAge) {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

export async function sessionCookie(ctx, request, user) {
  const token = await sign(ctx, { uid: user.id, sv: user.sv, exp: Date.now() + SESSION_HOURS * 3600e3 });
  return cookie(request, "dh_session", token, SESSION_HOURS * 3600);
}

/** The signed-in user, read fresh so a role change takes effect immediately. */
export async function currentUser(ctx, request, state) {
  const session = await unsign(ctx, readCookie(request, "dh_session"));
  if (!session) return null;
  const user = Object.hasOwn(state.users, session.uid) ? state.users[session.uid] : null;
  if (!user || user.sv !== session.sv) return null;
  if (owners(ctx.env).includes(user.id)) return { ...user, role: "owner" };
  // someone removed from OWNER_ROBLOX_IDS loses owner rights
  return user.role === "owner" ? { ...user, role: "pending" } : { ...user };
}

async function signIn(ctx, profile, how) {
  const isOwner = owners(ctx.env).includes(profile.id);
  const { result } = await transact(ctx, (state, log) => {
    let user = Object.hasOwn(state.users, profile.id) ? state.users[profile.id] : null;
    if (!user) {
      user = state.users[profile.id] = { id: profile.id, role: "pending", sv: 1, desk: "", createdAt: Date.now() };
      log({ id: profile.id, name: profile.username }, "account.created", profile.username);
    }
    if (isOwner) user.role = "owner";
    else if (user.role === "owner") user.role = "pending";
    Object.assign(user, { name: profile.username, display: profile.display, picture: profile.picture || user.picture || "", lastLogin: Date.now() });
    log(user, "account.login", how);
    return { ...user };
  });
  return result;
}

// ---------------------------------------------------------------- Roblox OAuth 2.0 (with PKCE)
export const oauthReady = (env) => Boolean(env.ROBLOX_CLIENT_ID && env.ROBLOX_CLIENT_SECRET);
export const siteUrl = (ctx, request) => String(ctx.env.SITE_URL || ctx.env.URL || new URL(request.url).origin).replace(/\/+$/, "");
const redirect = (to, cookies = []) => {
  const headers = new Headers({ location: to, "cache-control": "no-store" });
  for (const value of cookies) headers.append("set-cookie", value);
  return new Response(null, { status: 302, headers });
};

export async function startOAuth(ctx, request) {
  if (!oauthReady(ctx.env)) return redirect("/#login=unset");
  const state = randomId(24), verifier = randomId(48);
  const url = new URL("https://apis.roblox.com/oauth/v1/authorize");
  url.search = new URLSearchParams({
    client_id: ctx.env.ROBLOX_CLIENT_ID, redirect_uri: siteUrl(ctx, request) + "/api/auth/callback",
    scope: "openid profile", response_type: "code", state, code_challenge: sha256(verifier), code_challenge_method: "S256",
  }).toString();
  const flow = await sign(ctx, { state, verifier, exp: Date.now() + 10 * 60e3 });
  return redirect(url.toString(), [cookie(request, "dh_oauth", flow, 600)]);
}

export async function finishOAuth(ctx, request) {
  const query = new URL(request.url).searchParams;
  const flow = await unsign(ctx, readCookie(request, "dh_oauth"));
  const clear = cookie(request, "dh_oauth", "", 0);
  if (!oauthReady(ctx.env) || !flow || !query.get("code") || !safeEqual(query.get("state") || "", flow.state)) {
    return redirect("/#login=failed", [clear]);
  }
  const send = ctx.fetch || fetch;
  try {
    const tokenResponse = await send("https://apis.roblox.com/oauth/v1/token", {
      method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "authorization_code", code: query.get("code"), code_verifier: flow.verifier,
        client_id: ctx.env.ROBLOX_CLIENT_ID, client_secret: ctx.env.ROBLOX_CLIENT_SECRET }),
    });
    if (!tokenResponse.ok) return redirect("/#login=failed", [clear]);
    const tokens = await tokenResponse.json();
    const infoResponse = await send("https://apis.roblox.com/oauth/v1/userinfo", {
      headers: { authorization: "Bearer " + tokens.access_token },
    });
    if (!infoResponse.ok) return redirect("/#login=failed", [clear]);
    const info = await infoResponse.json();
    const id = String(info.sub || "");
    if (!PATTERNS.userId.test(id)) return redirect("/#login=failed", [clear]);
    const picture = typeof info.picture === "string" && /^https:\/\/[a-z0-9.-]+\.rbxcdn\.com\//i.test(info.picture) ? info.picture : "";
    const user = await signIn(ctx, { id, username: String(info.preferred_username || id).slice(0, 40),
      display: String(info.nickname || info.name || "").slice(0, 60), picture }, "Roblox sign-in");
    return redirect("/", [await sessionCookie(ctx, request, user), clear]);
  } catch (error) {
    console.error("OAuth failed", error.message);
    return redirect("/#login=failed", [clear]);
  }
}

// ---------------------------------------------------------------- one-time codes from the game
export async function createLoginCode(ctx, body) {
  const userId = matching(String(body.userId ?? ""), PATTERNS.userId, "User");
  const username = text(body.username, 40, { required: true, name: "Username" });
  const display = text(body.display, 60);
  const bytes = Buffer.from(randomId(12), "base64url");
  const code = Array.from({ length: 8 }, (_, i) => CODE_ALPHABET[bytes[i] % 32]).join("");
  await transact(ctx, (state, log) => {
    const now = Date.now();
    for (const [key, entry] of Object.entries(state.codes)) {
      if (entry.exp < now || entry.userId === userId) delete state.codes[key];
    }
    if (Object.keys(state.codes).length >= 200) fail(429, "Too many codes waiting. Try again shortly.");
    state.codes[sha256(code)] = { userId, username, display, exp: now + 5 * 60e3 };
    log({ id: userId, name: username }, "account.code", "Website login code issued in game");
  });
  return { code: code.slice(0, 4) + "-" + code.slice(4), minutes: 5 };
}

export async function loginWithCode(ctx, body) {
  const code = text(body.code, 20).toUpperCase().replace(/[^A-Z0-9]/g, "");
  const limitKey = "rate/" + sha256(ctx.ip || "unknown");
  const now = Date.now();
  const record = (await ctx.store.getWithMetadata(limitKey, { type: "json" }))?.data;
  const tries = record && record.reset > now ? record : { count: 0, reset: now + 10 * 60e3 };
  if (tries.count >= 10) fail(429, "Too many attempts. Wait 10 minutes.");

  const { state } = await readState(ctx.store);
  const entry = code.length === 8 && Object.hasOwn(state.codes, sha256(code)) ? state.codes[sha256(code)] : null;
  if (!entry || entry.exp < now) {
    await ctx.store.setJSON(limitKey, { count: tries.count + 1, reset: tries.reset });
    fail(401, "That code is wrong or has expired.");
  }
  // use it up first, so it can never be used twice
  await transact(ctx, (latest) => {
    if (!Object.hasOwn(latest.codes, sha256(code))) fail(401, "That code is wrong or has expired.");
    delete latest.codes[sha256(code)];
  });
  return signIn(ctx, { id: entry.userId, username: entry.username, display: entry.display }, "Game code");
}

export async function logout(ctx, user) {
  await writeLog(ctx, user, "account.logout");
}
