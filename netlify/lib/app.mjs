import { CONTROL_MESSAGES, FREE_STATUSES, OUTCOMES, STATUSES } from "../../public/shared/defaults.js";
import * as auth from "./auth.mjs";
import * as cad from "./cad.mjs";
import * as game from "./game.mjs";
import * as records from "./records.mjs";
import { applySettings, gameConfig } from "./settings.mjs";
import { readState, transact, writeLog } from "./store.mjs";
import { fail, HttpError, matching, oneOf, own, PATTERNS, safeEqual, text } from "./util.mjs";

const json = (body, status = 200, extra = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store",
    "x-content-type-options": "nosniff", ...extra } });

async function readBody(request) {
  const raw = await request.text();
  if (raw.length > 200_000) fail(413, "Too much data.");
  if (!raw) return {};
  try {
    const body = JSON.parse(raw);
    if (body && typeof body === "object" && !Array.isArray(body)) return body;
  } catch { /* fall through */ }
  fail(400, "The request was not valid JSON.");
}

const publicUser = (u) => ({ id: u.id, name: u.name, display: u.display, role: u.role, picture: u.picture || "", desk: u.desk || "" });

/** What each role is allowed to see. */
export function view(state, user) {
  const allow = (p) => auth.can(user, p);
  const out = { rev: state.rev, now: Date.now(), me: { ...publicUser(user), permissions: auth.permissionsFor(user.role) } };
  if (!auth.permissionsFor(user.role).length) {
    out.settings = { trustName: state.settings.trustName };
    return out;
  }
  out.settings = state.settings;
  out.locations = Object.values(state.locations);
  if (allow("board")) {
    out.calls = Object.values(state.calls);
    out.units = Object.values(state.units);
    out.closed = state.closed;
    out.radio = allow("radio") ? state.radio : [];
  } else {
    // crews see only their own unit and its call
    out.units = Object.values(state.units).filter((u) => u.crew.some((c) => c.id === user.id));
    const ids = new Set(out.units.map((u) => u.callId));
    out.calls = Object.values(state.calls).filter((c) => ids.has(c.id));
    const mine = new Set(out.units.map((u) => u.callsign));
    out.closed = state.closed.filter((c) => !c.deleted && Object.keys(c.times).some((u) => mine.has(u))).slice(0, 15);
    out.radio = [];
  }
  out.servers = Object.keys(state.servers).length;
  out.pulse = state.pulse;
  out.epcr = records.epcrList(state, user);
  out.staff = Object.values(state.users).filter((u) => !["pending", "blocked"].includes(u.role))
    .map((u) => ({ id: u.id, name: u.name, display: u.display, role: u.role, desk: u.desk || "", picture: u.picture || "" }));
  if (allow("users")) out.users = Object.values(state.users).map((u) => ({ ...publicUser(u), createdAt: u.createdAt, lastLogin: u.lastLogin }));
  return out;
}

async function act(ctx, user, change) {
  // The user is checked again inside the transaction in case their role changed meanwhile.
  const { state } = await transact(ctx, async (live, log) => {
    const fresh = own(live.users, user.id);
    if (!fresh || fresh.sv !== user.sv || (user.role !== "owner" && fresh.role !== user.role)) fail(401, "Your access changed. Sign in again.");
    cad.pruneServers(live, log);
    await change(live, log);
    cad.autoAllocate(live, log);
  });
  return state;
}

function callAction(state, log, user, id, action, body) {
  const needs = (p) => auth.need(user, p);
  if (action === "update") { needs("dispatch"); return cad.editCall(state, log, user, id, body); }
  if (action === "note") { needs("take"); return cad.addNote(state, log, user, id, body); }
  if (action === "mdt") { needs("dispatch"); return cad.sendNoteCode(state, log, user, id, body); }
  const call = cad.getCall(state, id);
  if (action === "allocate") {
    needs("dispatch");
    return cad.allocate(state, log, user, call, cad.getUnit(state, body.callsign));
  }
  if (action === "standdown") {
    needs("dispatch");
    const unit = cad.getUnit(state, body.callsign);
    if (unit.callId !== call.id) fail(409, "That unit is not on this call.");
    call.held = true; // do not send an automatic replacement straight back
    cad.release(state, log, user, unit, "stood down");
    return;
  }
  if (action === "close") {
    needs("dispatch");
    return cad.closeCall(state, log, user, call, oneOf(body.outcome, Object.keys(OUTCOMES), "Outcome"));
  }
  if (action === "delete") {
    needs("delete");
    const reason = text(body.reason, 200, { required: true, name: "Reason" });
    cad.note(call, "note", "Delete reason: " + reason, user);
    return cad.closeCall(state, log, user, call, "standdown", true);
  }
  fail(404, "Unknown action.");
}

function unitAction(state, log, user, callsign, action, body) {
  auth.need(user, "units");
  const unit = cad.getUnit(state, callsign);
  if (action === "status") {
    const status = oneOf(body.status, [...Object.keys(STATUSES).filter((s) => s !== "allocated"), "clear"], "Status");
    return cad.progress(state, log, user, unit, status, body);
  }
  if (action === "message") return cad.messageUnit(state, log, user, unit, oneOf(body.code, Object.keys(CONTROL_MESSAGES), "Message"));
  if (action === "desk") {
    unit.desk = body.desk ? oneOf(body.desk, state.settings.desks, "Desk") : "";
    log(user, "unit.desk", `${unit.callsign} ${unit.desk || "no desk"}`);
    return;
  }
  if (action === "acknowledge") {
    if (unit.emergency) log(user, "radio.emergency", `${unit.callsign} emergency resolved by Control`);
    else log(user, "radio.ack", `${unit.callsign} request acknowledged`);
    unit.emergency = null;
    unit.rts = null;
    for (const entry of state.radio) if (entry.callsign === unit.callsign) entry.open = false;
    cad.messageUnit(state, log, user, unit, "ALL_RECEIVED");
    return;
  }
  if (action === "remove") {
    if (unit.source === "game") fail(409, "This unit is crewed in game. Ask the crew to book off.");
    return cad.removeUnit(state, log, user, unit, "removed by " + user.name);
  }
  fail(404, "Unknown action.");
}

function userAction(state, log, env, actor, id, body) {
  auth.need(actor, "users");
  const target = own(state.users, matching(id, PATTERNS.userId, "User"));
  if (!target) fail(404, "That account does not exist.");
  if (auth.owners(env).includes(target.id)) fail(403, "Owners are set in Netlify and cannot be changed here.");
  if (target.id === actor.id) fail(403, "You cannot change your own account.");
  if (target.role === "manager" && actor.role !== "owner") fail(403, "Only an owner can change a manager.");
  if (body.role !== undefined) {
    const role = oneOf(body.role, auth.ROLES.filter((r) => r !== "owner"), "Role");
    if (role === "manager" && actor.role !== "owner") fail(403, "Only an owner can make a manager.");
    const seats = state.settings.dispatcherSeats;
    if (role === "dispatcher" && target.role !== "dispatcher" && seats > 0) {
      const used = Object.values(state.users).filter((u) => u.role === "dispatcher").length;
      if (used >= seats) fail(409, `All ${seats} dispatcher accounts are in use.`);
    }
    if (role !== target.role) {
      log(actor, "account.role", `${target.name}: ${target.role} → ${role}`);
      target.role = role;
      if (role === "blocked") target.sv += 1; // signs them out everywhere
    }
  }
  if (body.desk !== undefined) target.desk = body.desk ? oneOf(body.desk, state.settings.desks, "Desk") : "";
}

async function route(request, ctx) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\//, "").replace(/\/+$/, "").split("/");
  const method = request.method;

  // ---- game server: authenticated with the shared key, never with cookies
  if (path[0] === "game") {
    const key = ctx.env.GAME_API_KEY || "";
    if (key.length < 20) fail(503, "Set GAME_API_KEY (20 or more characters) in Netlify.");
    if (method !== "POST" || !safeEqual(request.headers.get("x-game-key") || "", key)) fail(401, "Not allowed.");
    const body = await readBody(request);
    if (path[1] === "sync") return json(await game.sync(ctx, body));
    if (path[1] === "code") return json(await auth.createLoginCode(ctx, body));
    fail(404, "Not found.");
  }

  if (method === "POST") {
    // blocks other websites from posting with your cookie
    const origin = request.headers.get("origin");
    if (request.headers.get("x-dh-request") !== "1" || (origin && new URL(origin).host !== url.host)) fail(403, "Request blocked.");
  } else if (method !== "GET") fail(405, "Method not allowed.");

  if (path[0] === "config" && method === "GET") {
    const { state } = await readState(ctx.store);
    return json({ trustName: state.settings.trustName, roblox: auth.oauthReady(ctx.env),
      configured: auth.owners(ctx.env).length > 0 && (ctx.env.GAME_API_KEY || "").length >= 20 });
  }
  if (path[0] === "auth") {
    if (path[1] === "roblox" && method === "GET") return auth.startOAuth(ctx, request);
    if (path[1] === "callback" && method === "GET") return auth.finishOAuth(ctx, request);
    if (path[1] === "code" && method === "POST") {
      const user = await auth.loginWithCode(ctx, await readBody(request));
      return json({ ok: true }, 200, { "set-cookie": await auth.sessionCookie(ctx, request, user) });
    }
    if (path[1] === "logout" && method === "POST") {
      const { state } = await readState(ctx.store);
      const user = await auth.currentUser(ctx, request, state);
      if (user) await auth.logout(ctx, user);
      return json({ ok: true }, 200, { "set-cookie": auth.cookie(request, "dh_session", "", 0) });
    }
    fail(404, "Not found.");
  }

  let { state } = await readState(ctx.store);
  const user = await auth.currentUser(ctx, request, state);
  if (!user) fail(401, "Please sign in.");

  if (method === "GET") {
    if (path[0] === "state") {
      if (cad.hasStaleServer(state)) ({ state } = await transact(ctx, (live, log) => { cad.pruneServers(live, log); cad.autoAllocate(live, log); }));
      if (url.searchParams.get("rev") === String(state.rev) && url.searchParams.get("role") === user.role) {
        return json({ unchanged: true, now: Date.now() });
      }
      return json(view(state, user));
    }
    if (path[0] === "epcr" && path[1]) return json(await records.epcrGet(ctx, state, user, path[1]));
    if (path[0] === "logs") { auth.need(user, "logs"); return json(await records.readLogs(ctx, url.searchParams)); }
    if (path[0] === "export") {
      auth.need(user, "settings");
      await writeLog(ctx, user, "settings.export");
      return new Response(gameConfig(state.settings, auth.siteUrl(ctx, request)),
        { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "content-disposition": 'attachment; filename="Config.lua"' } });
    }
    fail(404, "Not found.");
  }

  const body = await readBody(request);
  let extra = {};
  let next;
  if (path[0] === "calls" && !path[1]) {
    auth.need(user, "take");
    const source = body.source === "calltaker" || !auth.can(user, "dispatch") ? "calltaker" : "dispatcher";
    next = await act(ctx, user, (live, log) => {
      // call takers cannot override the triage category
      const input = source === "calltaker" ? { ...body, category: undefined } : body;
      extra.callId = cad.createCall(live, log, user, input, { source }).id;
    });
  } else if (path[0] === "calls") {
    next = await act(ctx, user, (live, log) => callAction(live, log, user, path[1], path[2], body));
  } else if (path[0] === "units" && !path[1]) {
    auth.need(user, "units");
    next = await act(ctx, user, (live, log) => {
      const callsign = matching(String(body.callsign || "").toUpperCase(), PATTERNS.callsign, "Callsign");
      const known = live.settings.callsigns.find((c) => c.id === callsign);
      if (!known) fail(400, "Pick a callsign from the list.");
      if (own(live.units, callsign)) fail(409, `${callsign} is already booked on.`);
      live.units[callsign] = { callsign, type: known.type, status: "available", since: Date.now(), callId: "", source: "web",
        serverId: "", desk: "", messages: [], crew: [], nearest: "", channel: "", x: null, z: null };
      log(user, "unit.bookon", `${callsign} added on the website`);
    });
  } else if (path[0] === "units") {
    next = await act(ctx, user, (live, log) => unitAction(live, log, user, path[1], path[2], body));
  } else if (path[0] === "broadcast") {
    auth.need(user, "radio");
    next = await act(ctx, user, (live, log) => {
      const code = oneOf(body.code, Object.keys(CONTROL_MESSAGES), "Message");
      const units = Object.values(live.units).filter((u) => u.source === "game");
      if (!units.length) fail(409, "No in-game units are booked on.");
      for (const unit of units) cad.messageUnit(live, log, user, unit, code);
    });
  } else if (path[0] === "epcr") {
    let saved;
    next = await act(ctx, user, async (live, log) => {
      saved = records.epcrPrepare(live, log, user, body);
      await ctx.store.setJSON(saved.summary.dataKey, saved.data);
    });
    extra.id = saved.summary.id;
  } else if (path[0] === "pulse") {
    next = await act(ctx, user, (live, log) => records.pulse(live, log, user, path[1], body));
  } else if (path[0] === "users") {
    next = await act(ctx, user, (live, log) => userAction(live, log, ctx.env, user, path[1], body));
  } else if (path[0] === "settings") {
    auth.need(user, "settings");
    next = await act(ctx, user, (live, log) => {
      const changed = applySettings(live, body);
      if (changed.length) log(user, "settings.changed", changed.join(", "));
    });
  } else fail(404, "Not found.");

  const fresh = await auth.currentUser(ctx, request, next);
  return json({ ok: true, ...extra, state: fresh ? view(next, fresh) : null });
}

export async function handle(request, ctx) {
  try {
    return await route(request, ctx);
  } catch (error) {
    if (error instanceof HttpError) return json({ error: error.message }, error.status);
    console.error(error);
    return json({ error: "Something went wrong on the server." }, 500);
  }
}
