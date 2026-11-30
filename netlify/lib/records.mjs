// Patient records (ePCR, beta), the ePulse staff hub and the log viewer.
import { OUTCOMES } from "../../public/shared/defaults.js";
import { newsScore } from "../../public/shared/news.js";
import { can, need } from "./auth.mjs";
import { fail, matching, own, PATTERNS, randomId, text } from "./util.mjs";

const mayRead = (user, record) => can(user, "epcr.all") || record.authorId === user.id || record.crew.includes(user.id);

export const epcrList = (state, user) =>
  Object.values(state.epcr).filter((r) => mayRead(user, r)).sort((a, b) => b.updated - a.updated)
    .map(({ id, callId, callsign, author, updated, signed, patient, news }) => ({ id, callId, callsign, author, updated, signed, patient, news }));

export async function epcrGet(ctx, state, user, id) {
  need(user, "epcr");
  const summary = own(state.epcr, matching(id, PATTERNS.shortId, "Record"));
  if (!summary || !mayRead(user, summary)) fail(404, "Record not found.");
  const { dataKey, ...open } = summary;
  const found = await ctx.store.getWithMetadata(dataKey, { type: "json" });
  return { ...open, data: found?.data || {} };
}

function cleanRecord(input) {
  const field = (name, max) => text(input[name], max, { name });
  const vital = (value) => {
    if (value === "" || value === undefined || value === null) return "";
    const n = Number(value);
    return Number.isFinite(n) && n >= 0 && n <= 400 ? n : fail(400, "An observation is out of range.");
  };
  if (input.obs !== undefined && (!Array.isArray(input.obs) || input.obs.length > 30)) fail(400, "Too many observation sets.");
  const obs = (input.obs || []).map((o) => {
    const set = { t: Number(o.t) > 0 ? Number(o.t) : Date.now(), hr: vital(o.hr), rr: vital(o.rr), spo2: vital(o.spo2),
      sbp: vital(o.sbp), dbp: vital(o.dbp), temp: vital(o.temp), gcs: vital(o.gcs), glucose: vital(o.glucose),
      pain: vital(o.pain), oxygen: o.oxygen === true };
    set.news = newsScore(set);
    return set;
  });
  const outcome = input.outcome ? (own(OUTCOMES, input.outcome) ? input.outcome : fail(400, "Outcome is not valid.")) : "";
  return {
    patient: field("patient", 80), age: field("age", 10), sex: field("sex", 20), complaint: field("complaint", 200),
    history: field("history", 2000), allergies: field("allergies", 300), medications: field("medications", 300),
    examination: field("examination", 2000), treatment: field("treatment", 2000), handover: field("handover", 1000),
    destination: field("destination", 80), outcome, obs,
  };
}

/** Returns { summary, data }; the caller stores them. */
export function epcrPrepare(state, log, user, input) {
  need(user, "epcr");
  let summary;
  if (input.id) {
    summary = own(state.epcr, matching(input.id, PATTERNS.shortId, "Record"));
    if (!summary || !mayRead(user, summary)) fail(404, "Record not found.");
    if (summary.signed) fail(409, "This record is signed and locked.");
  } else {
    if (Object.keys(state.epcr).length >= 400) fail(409, "Record limit reached.");
    const callId = input.callId ? matching(input.callId, PATTERNS.callId, "Call number") : "";
    const call = callId ? own(state.calls, callId) || state.closed.find((c) => c.id === callId) : null;
    if (callId && !call) fail(404, "That call was not found.");
    const mine = call ? Object.keys(call.times).find((c) => state.units[c]?.crew.some((m) => m.id === user.id)) : "";
    if (call && !can(user, "epcr.all") && !mine) fail(403, "You can only write records for calls your unit attended.");
    const id = randomId(9);
    summary = state.epcr[id] = { id, callId, callsign: mine || (call && Object.keys(call.times)[0]) || "", authorId: user.id, author: user.name,
      crew: mine ? state.units[mine].crew.map((m) => m.id) : [user.id], signed: null };
  }
  const data = cleanRecord(input);
  // A new key per save: a save that loses a race can never overwrite the saved record.
  summary.dataKey = `epcr/${summary.id}/${randomId(6)}`;
  summary.updated = Date.now();
  summary.patient = data.patient;
  summary.news = data.obs.length ? data.obs[data.obs.length - 1].news : null;
  if (input.sign === true) {
    if (!data.patient || !data.outcome) fail(400, "Add a patient name and an outcome before signing.");
    summary.signed = { by: user.name, t: Date.now() };
  }
  log(user, input.sign === true ? "epcr.signed" : "epcr.saved", `record ${summary.id} ${summary.callId}`.trim());
  return { summary, data };
}

export function pulse(state, log, user, action, input) {
  need(user, "pulse");
  const board = state.pulse;
  if (action === "post") {
    need(user, "pulse.manage");
    const post = { id: randomId(6), t: Date.now(), by: user.name, title: text(input.title, 100, { required: true, name: "Title" }),
      body: text(input.body, 1500, { required: true, name: "Message" }) };
    board.posts.unshift(post);
    board.posts.length = Math.min(board.posts.length, 40);
    log(user, "pulse.post", post.title);
  } else if (action === "unpost") {
    need(user, "pulse.manage");
    board.posts = board.posts.filter((p) => p.id !== input.id);
    log(user, "pulse.unpost", String(input.id).slice(0, 20));
  } else if (action === "shift") {
    need(user, "pulse.manage");
    const start = Date.parse(text(input.start, 40, { required: true, name: "Start" }));
    if (!Number.isFinite(start)) fail(400, "Start time is not valid.");
    const hours = Math.round(Number(input.hours));
    if (!(hours >= 1 && hours <= 24)) fail(400, "Length must be 1 to 24 hours.");
    const slots = Math.round(Number(input.slots));
    if (!(slots >= 1 && slots <= 40)) fail(400, "Places must be 1 to 40.");
    board.shifts = board.shifts.filter((s) => s.start + s.hours * 3600e3 > Date.now() - 14 * 864e5);
    if (board.shifts.length >= 100) fail(409, "Too many shifts. Delete some first.");
    board.shifts.push({ id: randomId(6), title: text(input.title, 80, { required: true, name: "Title" }), start, hours, slots, booked: [] });
    board.shifts.sort((a, b) => a.start - b.start);
    log(user, "pulse.shift", input.title);
  } else {
    const shift = board.shifts.find((s) => s.id === input.id);
    if (!shift) fail(404, "Shift not found.");
    if (action === "book") {
      if (shift.booked.some((b) => b.id === user.id)) return;
      if (shift.booked.length >= shift.slots) fail(409, "That shift is full.");
      shift.booked.push({ id: user.id, name: user.name });
    } else if (action === "unbook") {
      shift.booked = shift.booked.filter((b) => b.id !== user.id);
    } else if (action === "unshift") {
      need(user, "pulse.manage");
      board.shifts = board.shifts.filter((s) => s !== shift);
    } else fail(404, "Unknown action.");
    log(user, "pulse." + action, shift.title);
  }
}

export async function readLogs(ctx, query) {
  const day = query.get("day") || new Date().toISOString().slice(0, 10);
  matching(day, /^\d{4}-\d{2}-\d{2}$/, "Date");
  const search = (query.get("q") || "").toLowerCase().slice(0, 60);
  const { blobs } = await ctx.store.list({ prefix: `log/${day}/` });
  const keys = blobs.map((b) => b.key).sort().reverse();
  const entries = [];
  const LIMIT = 300;
  let read = 0;
  for (let i = 0; i < keys.length && entries.length < LIMIT && read < 600; i += 25) {
    const batch = await Promise.all(keys.slice(i, i + 25).map((key) => ctx.store.getWithMetadata(key, { type: "json" })));
    read += batch.length;
    for (const found of batch) {
      for (const entry of (found?.data || []).slice().reverse()) {
        if (!search || `${entry.by.name} ${entry.action} ${entry.detail}`.toLowerCase().includes(search)) entries.push(entry);
      }
    }
  }
  return { day, entries: entries.slice(0, LIMIT), more: read < keys.length || entries.length > LIMIT };
}
