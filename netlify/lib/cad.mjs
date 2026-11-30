// Calls, units and allocation. Every function here changes the state inside a transaction.
import { CONTROL_NOTES, FREE_STATUSES, OUTCOMES, READY_STATUSES, STATUSES, CREW_MESSAGES } from "../../public/shared/defaults.js";
import { triage } from "../../public/shared/triage.js";
import { fail, matching, oneOf, own, PATTERNS, randomId, text } from "./util.mjs";

const SYSTEM = { id: "0", name: "System" };
const STALE_AFTER = 75e3;

export const complaintById = (state, id) => state.settings.complaints.find((c) => c.id === id);
const category = (state, id) => state.settings.categories.find((c) => c.id === id);

export function note(call, type, message, actor = SYSTEM) {
  call.timeline.push({ t: Date.now(), type, text: message, by: actor.name });
  if (call.timeline.length > 200) call.timeline.splice(1, 1);
  call.updated = Date.now();
}

export function getCall(state, id) {
  const call = own(state.calls, matching(id, PATTERNS.callId, "Call number"));
  if (!call) fail(404, "That call is no longer open.");
  return call;
}
export function getUnit(state, callsign) {
  const unit = own(state.units, matching(callsign, PATTERNS.callsign, "Callsign"));
  if (!unit) fail(404, "That resource is not booked on.");
  return unit;
}

function nextNumber(state) {
  const date = new Date();
  const day = String(date.getUTCDate()).padStart(2, "0") + String(date.getUTCMonth() + 1).padStart(2, "0");
  if (state.day !== day) { state.day = day; state.seq = 0; }
  let id;
  do {
    state.seq += 1;
    id = `DH${day}-${String(state.seq).padStart(4, "0")}`;
  } while (own(state.calls, id) || state.closed.some((c) => c.id === id));
  return id;
}

/** Fields shared by "new call" and "edit call". */
function callFields(state, input) {
  const complaint = complaintById(state, input.complaint);
  if (!complaint) fail(400, "Choose a complaint.");
  const secondary = input.secondary ? complaintById(state, input.secondary) : null;
  if (input.secondary && !secondary) fail(400, "Secondary complaint is not a valid choice.");
  const risk = oneOf(input.risk || "none", state.settings.risks.map((r) => r.id), "Risk marker");
  const desk = input.desk ? oneOf(input.desk, state.settings.desks, "Desk") : state.settings.desks[0] || "";
  const place = text(input.place, 80);
  if (place && !own(state.locations, place)) fail(400, "That map location is not known. Pick one from the list.");
  const address = text(input.address, 140);
  if (!place && !address) fail(400, "A location is required.");
  return { complaint: complaint.id, secondary: secondary ? secondary.id : "", risk, desk, place, address,
    patient: text(input.patient, 80), details: text(input.details, 600), callback: text(input.callback, 60) };
}

export function createCall(state, log, actor, input, extra = {}) {
  if (Object.keys(state.calls).length >= 150) fail(409, "Too many open calls. Close some first.");
  const complaint = complaintById(state, input.complaint);
  if (!complaint) fail(400, "Choose a complaint.");
  const answers = {};
  for (const [key, value] of Object.entries(input.answers || {}).slice(0, 20)) {
    if (/^[a-z][a-z0-9_.]{0,48}$/.test(key) && ["yes", "no", "unsure"].includes(value)) answers[key] = value;
  }
  const result = triage(complaint, answers);
  let cat = result.category;
  if (input.category !== undefined && input.category !== null && input.category !== "") {
    cat = oneOf(Number(input.category), state.settings.categories.map((c) => c.id), "Category");
  }
  const id = nextNumber(state);
  const call = {
    id, created: Date.now(), updated: Date.now(), source: extra.source || "dispatcher", category: cat, status: "waiting",
    ...callFields(state, input), notes: result.notes, answers, units: [], times: {}, timeline: [],
    serverId: extra.serverId || "", callerId: extra.callerId || "", destination: "", outcome: "",
  };
  state.calls[id] = call;
  const where = call.place || call.address;
  const how = call.source === "999" ? "999 call from in game" : call.source === "calltaker" ? "Call taken and triaged" : "Created by dispatcher";
  note(call, "created", `${how}: ${complaint.label} at ${where} (${category(state, cat).name})`, actor);
  log(actor, "call.created", `${id} ${complaint.label} ${category(state, cat).name}`);
  return call;
}

export function editCall(state, log, actor, id, input) {
  const call = getCall(state, id);
  const fields = callFields(state, { ...call, ...input });
  const changed = Object.keys(fields).filter((key) => fields[key] !== call[key]);
  Object.assign(call, fields);
  if (input.category !== undefined) {
    const cat = oneOf(Number(input.category), state.settings.categories.map((c) => c.id), "Category");
    if (cat !== call.category) {
      changed.push(`category ${call.category}→${cat}`);
      call.category = cat;
    }
  }
  if (changed.length) {
    note(call, "edited", "Updated: " + changed.join(", "), actor);
    log(actor, "call.edited", `${id}: ${changed.join(", ")}`);
  }
  return call;
}

export function addNote(state, log, actor, id, input) {
  const call = getCall(state, id);
  const message = text(input.text, 500, { required: true, name: "Note" });
  note(call, "note", message, actor);
  log(actor, "call.note", `${id}: ${message}`);
}

export function sendNoteCode(state, log, actor, id, input) {
  const call = getCall(state, id);
  const code = oneOf(input.code, CONTROL_NOTES, "MDT update");
  call.notes = [...call.notes.filter((c) => c !== code), code];
  if (code === "WORSENING") call.notes = call.notes.filter((c) => c !== "IMPROVING");
  if (code === "IMPROVING") call.notes = call.notes.filter((c) => c !== "WORSENING");
  note(call, "mdt", "Sent to MDT: " + code.replaceAll("_", " ").toLowerCase(), actor);
  log(actor, "call.mdt", `${id}: ${code}`);
}

function setUnitStatus(unit, status) {
  unit.status = status;
  unit.since = Date.now();
}

export function allocate(state, log, actor, call, unit, label = "Allocated") {
  if (unit.callId === call.id) fail(409, `${unit.callsign} is already on this call.`);
  if (unit.callId) fail(409, `${unit.callsign} is on ${unit.callId}. Stand it down first.`);
  if (unit.status === "unavailable") fail(409, `${unit.callsign} is out of service.`);
  if (call.serverId && unit.serverId && unit.serverId !== call.serverId) fail(409, `${unit.callsign} is in a different game server.`);
  const was = STATUSES[unit.status];
  unit.callId = call.id;
  setUnitStatus(unit, "allocated");
  call.units.push(unit.callsign);
  call.times[unit.callsign] = { allocated: Date.now() };
  call.status = "dispatched";
  call.held = false;
  note(call, "dispatched", `${label}: ${unit.callsign} (was ${was.toLowerCase()})`, actor);
  log(actor, "unit.allocated", `${unit.callsign} → ${call.id}${label === "Allocated" ? "" : " (" + label + ")"}`);
}

/** Take a unit off its call. The call goes back to the queue if nobody is left on it. */
export function release(state, log, actor, unit, reason, nextStatus = "available") {
  const call = unit.callId ? own(state.calls, unit.callId) : null;
  unit.callId = "";
  setUnitStatus(unit, nextStatus);
  if (!call) return;
  call.units = call.units.filter((c) => c !== unit.callsign);
  call.times[unit.callsign] = { ...call.times[unit.callsign], stooddown: Date.now() };
  if (!call.units.length) call.status = "waiting";
  note(call, "standdown", `${unit.callsign} ${reason}`, actor);
  log(actor, "unit.released", `${unit.callsign} from ${call.id}: ${reason}`);
}

export function closeCall(state, log, actor, call, outcome, deleted = false) {
  for (const callsign of [...call.units]) {
    const unit = own(state.units, callsign);
    if (unit && unit.callId === call.id) {
      unit.callId = "";
      setUnitStatus(unit, "available");
      call.times[callsign] = { ...call.times[callsign], clear: Date.now() };
    }
  }
  call.status = "closed";
  call.outcome = outcome;
  call.closedAt = Date.now();
  call.deleted = deleted;
  note(call, deleted ? "deleted" : "closed", deleted ? "Call deleted" : `Call closed: ${OUTCOMES[outcome]}`, actor);
  log(actor, deleted ? "call.deleted" : "call.closed", `${call.id} ${deleted ? "" : OUTCOMES[outcome]}`.trim());
  delete state.calls[call.id];
  state.closed.unshift(call);
  state.closed.length = Math.min(state.closed.length, 80);
}

/** Crew progress on a job: mobile → at scene → conveying → at hospital → clear. */
export function progress(state, log, actor, unit, status, extra = {}) {
  const call = unit.callId ? own(state.calls, unit.callId) : null;
  if (FREE_STATUSES.includes(status)) {
    if (call) fail(409, `${unit.callsign} is on a call. Clear or stand down first.`);
    if (unit.status !== status) {
      setUnitStatus(unit, status);
      log(actor, "unit.status", `${unit.callsign} ${STATUSES[status]}`);
    }
    return;
  }
  if (!call) fail(409, `${unit.callsign} has no call.`);
  const allowed = { mobile: ["allocated"], atscene: ["allocated", "mobile"], conveying: ["atscene"], atdest: ["conveying"],
    clear: ["allocated", "mobile", "atscene", "conveying", "atdest"] };
  if (!own(allowed, status) || !allowed[status].includes(unit.status)) {
    fail(409, `${unit.callsign} cannot go to that status from ${STATUSES[unit.status].toLowerCase()}.`);
  }
  const times = (call.times[unit.callsign] ||= {});
  if (status === "clear") {
    const outcome = oneOf(extra.outcome || (unit.status === "atdest" ? "conveyed" : "treated"), Object.keys(OUTCOMES), "Outcome");
    times.clear = Date.now();
    note(call, "clear", `${unit.callsign} clear: ${OUTCOMES[outcome]}`, actor);
    unit.callId = "";
    setUnitStatus(unit, "available");
    call.units = call.units.filter((c) => c !== unit.callsign);
    log(actor, "unit.clear", `${unit.callsign} from ${call.id}: ${OUTCOMES[outcome]}`);
    if (!call.units.length) closeCall(state, log, actor, call, outcome);
    return;
  }
  setUnitStatus(unit, status);
  times[status] = Date.now();
  let message = `${unit.callsign} ${STATUSES[status].toLowerCase()}`;
  if (status === "conveying") {
    const destination = text(extra.destination, 80);
    if (destination && !own(state.locations, destination)) fail(400, "Unknown destination.");
    call.destination = destination;
    if (destination) message += ` to ${destination}`;
  }
  note(call, "status", message, actor);
  log(actor, "unit.status", `${message} (${call.id})`);
}

function distance(state, call, unit) {
  const place = call.place ? own(state.locations, call.place) : null;
  if (!place || !Number.isFinite(unit.x)) return null;
  return Math.hypot(place.x - unit.x, place.z - unit.z);
}

/** Auto allocation: the nearest ready unit goes to each waiting call in an automatic category. */
export function autoAllocate(state, log) {
  const { settings } = state;
  if (!settings.autoAllocate) return;
  const waiting = Object.values(state.calls)
    .filter((c) => c.status === "waiting" && !c.held && settings.autoCategories.includes(c.category))
    .sort((a, b) => a.category - b.category || a.created - b.created);
  const autoType = new Set(settings.vehicleTypes.filter((v) => v.auto).map((v) => v.id));
  for (const call of waiting) {
    const fits = (u) => autoType.has(u.type) && (!call.serverId || !u.serverId || u.serverId === call.serverId);
    const rank = (a, b) => {
      const x = distance(state, call, a), y = distance(state, call, b);
      if (x !== null && y !== null) return x - y;
      if (x !== null || y !== null) return x !== null ? -1 : 1;
      return a.since - b.since;
    };
    let pick = Object.values(state.units).filter((u) => !u.callId && READY_STATUSES.includes(u.status) && fits(u)).sort(rank)[0];
    let label = "Auto-allocated";
    if (!pick && settings.divert) {
      pick = Object.values(state.units)
        .filter((u) => u.callId && ["allocated", "mobile"].includes(u.status) && fits(u)
          && (own(state.calls, u.callId)?.category ?? 0) >= Math.max(3, call.category + 1))
        .sort((a, b) => state.calls[b.callId].category - state.calls[a.callId].category || rank(a, b))[0];
      if (pick) {
        release(state, log, SYSTEM, pick, `diverted to ${call.id}`);
        label = "Auto-diverted";
      }
    }
    if (pick) allocate(state, log, SYSTEM, call, pick, label);
  }
}

export function radioEvent(state, entry) {
  state.radio.unshift({ id: randomId(6), t: Date.now(), ...entry });
  state.radio.length = Math.min(state.radio.length, 80);
}

export function messageUnit(state, log, actor, unit, code) {
  unit.messages = [...(unit.messages || []), { id: randomId(6), code, t: Date.now() }].slice(-8);
  radioEvent(state, { from: "control", callsign: unit.callsign, code, by: actor.name });
  log(actor, "radio.message", `Control → ${unit.callsign}: ${code}`);
}

export function crewMessage(state, log, actor, unit, code) {
  oneOf(code, Object.keys(CREW_MESSAGES), "Message");
  radioEvent(state, { from: "crew", callsign: unit.callsign, code, by: actor.name, open: true });
  if (code === "RTS" || code === "PRIORITY") unit.rts = { code, t: Date.now() };
  if (unit.callId && own(state.calls, unit.callId)) note(state.calls[unit.callId], "radio", `${unit.callsign}: ${CREW_MESSAGES[code]}`, actor);
  log(actor, "radio.message", `${unit.callsign} → Control: ${CREW_MESSAGES[code]}`);
}

export function removeUnit(state, log, actor, unit, reason) {
  if (unit.callId) release(state, log, actor, unit, reason);
  delete state.units[unit.callsign];
  log(actor, "unit.bookoff", `${unit.callsign}: ${reason}`);
}

export const hasStaleServer = (state, now = Date.now()) => Object.values(state.servers).some((s) => now - s.lastSeen > STALE_AFTER);

/** A game server that stops talking takes its units with it, and their calls are re-queued. */
export function pruneServers(state, log, now = Date.now()) {
  for (const [id, server] of Object.entries(state.servers)) {
    if (now - server.lastSeen > STALE_AFTER) dropServer(state, log, id, "game server lost");
  }
}

export function dropServer(state, log, id, reason) {
  for (const unit of Object.values(state.units)) {
    if (unit.serverId === id) removeUnit(state, log, SYSTEM, unit, reason);
  }
  for (const call of Object.values(state.calls)) {
    if (call.serverId === id) {
      call.serverId = "";
      note(call, "system", `The game server for this call closed (${reason}).`);
    }
  }
  delete state.servers[id];
}
