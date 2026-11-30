// The Roblox game server talks to one endpoint: it reports units and events, and gets back
// only fixed codes and its own location names. Free text typed on the website is never sent.
import { OUTCOMES } from "../../public/shared/defaults.js";
import * as cad from "./cad.mjs";
import { can, permissionsFor } from "./auth.mjs";
import { readState, transact } from "./store.mjs";
import { fail, HttpError, matching, number, oneOf, own, PATTERNS, text } from "./util.mjs";

// Roblox sends an empty Lua table as [] or {}, so both mean "nothing".
const list = (value, max, name, items = "object") => {
  if (value === undefined || value === null) return [];
  if (typeof value === "object" && !Array.isArray(value) && !Object.keys(value).length) return [];
  if (!Array.isArray(value) || value.length > max) fail(400, `${name} list is not valid.`);
  if (items === "object" && value.some((v) => !v || typeof v !== "object")) fail(400, `${name} list is not valid.`);
  return value;
};

function parseUnits(state, body) {
  const seen = new Set();
  return list(body.units, 60, "Unit").map((u) => {
    const callsign = matching(u.callsign, PATTERNS.callsign, "Callsign");
    if (seen.has(callsign)) fail(400, "Callsign listed twice.");
    seen.add(callsign);
    const crew = list(u.crew, 4, "Crew").map((c) => ({
      id: matching(String(c.id), PATTERNS.userId, "Crew id"), name: text(c.name, 40, { required: true, name: "Crew name" }),
    }));
    return {
      callsign, crew,
      type: matching(u.type, PATTERNS.slug, "Vehicle type"),
      x: number(u.x ?? 0, -1e7, 1e7, "Position"), z: number(u.z ?? 0, -1e7, 1e7, "Position"),
      nearest: text(u.nearest, 80),
      channel: u.channel ? matching(u.channel, PATTERNS.slug, "Channel") : "",
    };
  });
}

function parseLocations(body) {
  if (body.locations === undefined) return null;
  const out = {};
  for (const item of list(body.locations, 250, "Location")) {
    const name = text(item.name, 80, { required: true, name: "Location name" });
    if (["__proto__", "constructor", "prototype"].includes(name)) continue;
    out[name] = { name, x: number(item.x, -1e7, 1e7), z: number(item.z, -1e7, 1e7), hospital: item.hospital === true };
  }
  return out;
}

const crewKey = (crew) => crew.map((c) => c.id).join(",");

/** Skip the write when nothing has happened: it keeps the site fast and cheap. */
function needsWrite(state, serverId, units, events, locations, closing, now) {
  const server = own(state.servers, serverId);
  if (!server || events.length || locations || closing || cad.hasStaleServer(state, now)) return true;
  const mine = Object.values(state.units).filter((u) => u.serverId === serverId);
  if (mine.length !== units.length) return true;
  let moved = false;
  for (const u of units) {
    const known = own(state.units, u.callsign);
    if (!known || known.serverId !== serverId || crewKey(known.crew) !== crewKey(u.crew) || known.channel !== u.channel) return true;
    if (Math.hypot(known.x - u.x, known.z - u.z) > 30) moved = true;
  }
  return now - server.lastSeen > (moved ? 9e3 : 25e3);
}

export async function sync(ctx, body) {
  const serverId = matching(body.serverId, /^[A-Za-z0-9-]{4,64}$/, "Server id");
  const events = list(body.events, 40, "Event");
  const locations = parseLocations(body);
  const closing = body.closing === true;
  const players = list(body.players, 120, "Player", "id").map((id) => matching(String(id), PATTERNS.userId, "Player id"));

  let { state } = await readState(ctx.store);
  let units = parseUnits(state, body);
  let rejected = [];
  let failures = [];

  if (needsWrite(state, serverId, units, events, locations, closing, Date.now())) {
    ({ state } = await transact(ctx, (live, log) => {
      rejected = [];
      failures = [];
      const now = Date.now();
      cad.pruneServers(live, log, now);
      if (closing) {
        cad.dropServer(live, log, serverId, "game server closed");
        return;
      }
      const server = (live.servers[serverId] ||= { id: serverId, since: now });
      server.lastSeen = now;
      if (locations) {
        server.locations = Object.keys(locations);
        // keep locations from other live servers, replace the rest
        const keep = new Set(Object.values(live.servers).flatMap((s) => s.locations || []));
        for (const name of Object.keys(live.locations)) if (!keep.has(name)) delete live.locations[name];
        Object.assign(live.locations, locations);
      }
      // units
      const types = new Set(live.settings.vehicleTypes.map((v) => v.id));
      const present = new Set();
      for (const u of units) {
        let unit = own(live.units, u.callsign);
        if (unit && unit.source === "web" && !unit.callId && u.crew.length) {
          delete live.units[u.callsign]; // an in-game crew takes over a website placeholder
          unit = undefined;
        }
        if (unit && unit.serverId !== serverId) {
          rejected.push(u.callsign);
          continue;
        }
        if (!u.crew.length) continue;
        if (!unit) {
          unit = live.units[u.callsign] = { callsign: u.callsign, status: "station", since: now, callId: "", source: "game",
            serverId, desk: "", messages: [] };
          log({ id: u.crew[0].id, name: u.crew[0].name }, "unit.bookon", `${u.callsign}: ${u.crew.map((c) => c.name).join(", ")}`);
        }
        Object.assign(unit, { type: types.has(u.type) ? u.type : live.settings.vehicleTypes[0].id, crew: u.crew, x: u.x, z: u.z,
          nearest: u.nearest, channel: u.channel });
        present.add(u.callsign);
      }
      for (const unit of Object.values(live.units)) {
        if (unit.serverId === serverId && !present.has(unit.callsign)) {
          cad.removeUnit(live, log, { id: "0", name: "System" }, unit, "booked off");
        }
      }
      // events, each applied once even if the game retries
      for (const event of events) {
        const id = matching(event.id, PATTERNS.shortId, "Event id");
        const key = serverId + ":" + id;
        if (live.processed.includes(key)) continue;
        live.processed.push(key);
        const snapshot = structuredClone({ calls: live.calls, units: live.units, closed: live.closed, radio: live.radio, seq: live.seq, day: live.day });
        try {
          applyEvent(live, log, serverId, event);
        } catch (error) {
          if (!(error instanceof HttpError)) throw error;
          Object.assign(live, snapshot);
          failures.push({ id, userId: String(event.by?.id || ""), error: error.message });
        }
      }
      if (live.processed.length > 600) live.processed.splice(0, live.processed.length - 600);
      cad.autoAllocate(live, log);
    }));
  }

  return reply(state, serverId, players, events, rejected, failures);
}

function applyEvent(state, log, serverId, event) {
  const actor = { id: matching(String(event.by?.id), PATTERNS.userId, "User"), name: text(event.by?.name, 40, { required: true, name: "Name" }) };
  if (event.kind === "999") {
    const open = Object.values(state.calls).find((c) => c.callerId === actor.id && c.serverId === serverId);
    if (open) fail(409, "You already have an open 999 call.");
    const complaint = cad.complaintById(state, event.complaint) ? event.complaint : "other";
    cad.createCall(state, log, actor, {
      complaint, answers: event.answers, place: own(state.locations, event.place) ? event.place : "",
      address: own(state.locations, event.place) ? "" : text(event.place, 80) || "Location unknown",
      patient: "", details: "", callback: actor.name,
    }, { source: "999", serverId, callerId: actor.id });
    return;
  }
  const unit = cad.getUnit(state, event.callsign);
  if (unit.serverId !== serverId || !unit.crew.some((c) => c.id === actor.id)) fail(403, "You are not crew on that unit.");
  if (event.kind === "status") {
    cad.progress(state, log, actor, unit, event.status, { destination: event.destination,
      outcome: own(OUTCOMES, event.outcome) ? event.outcome : undefined });
  } else if (event.kind === "message") {
    cad.crewMessage(state, log, actor, unit, event.code);
  } else if (event.kind === "emergency") {
    unit.emergency = event.on === true ? { t: Date.now(), by: actor.name } : null;
    cad.radioEvent(state, { from: "crew", callsign: unit.callsign, code: event.on ? "EMERGENCY" : "EMERGENCY_CANCEL", by: actor.name, open: event.on === true });
    log(actor, "radio.emergency", `${unit.callsign} emergency ${event.on ? "ACTIVATED" : "cancelled"}`);
  } else if (event.kind === "tx") {
    const channel = oneOf(event.channel, state.settings.radioChannels.map((c) => c.id), "Channel");
    cad.radioEvent(state, { from: "voice", callsign: unit.callsign, channel, seconds: number(event.seconds, 0, 600), by: actor.name });
  } else {
    fail(400, "Unknown event.");
  }
}

function reply(state, serverId, players, events, rejected, failures) {
  const units = {};
  const calls = {};
  for (const unit of Object.values(state.units)) {
    if (unit.serverId !== serverId) continue;
    units[unit.callsign] = { status: unit.status, callId: unit.callId, emergency: Boolean(unit.emergency),
      messages: (unit.messages || []).map((m) => ({ id: m.id, code: m.code })) };
    const call = unit.callId ? own(state.calls, unit.callId) : null;
    if (call) {
      // A deliberately small list of fields: ids, codes and this game's own place names.
      calls[call.id] = { id: call.id, category: call.category, complaint: call.complaint, secondary: call.secondary,
        risk: call.risk, place: call.place, notes: call.notes, units: call.units,
        age: Math.round((Date.now() - call.created) / 1000) };
    }
  }
  const callers = {};
  for (const call of Object.values(state.calls)) {
    if (call.serverId !== serverId || !call.callerId) continue;
    const there = call.units.some((c) => ["atscene", "conveying", "atdest"].includes(state.units[c]?.status));
    callers[call.callerId] = { callId: call.id, stage: there ? "onscene" : call.units.length ? "assigned" : "received" };
  }
  const control = players.filter((id) => Object.hasOwn(state.users, id) && permissionsFor(state.users[id].role).includes("dispatch"));
  return { ok: true, units, calls, callers, control, csp: state.settings.csp,
    acked: events.map((e) => e.id), rejected, failures,
    needLocations: !own(state.servers, serverId)?.locations?.length };
}
