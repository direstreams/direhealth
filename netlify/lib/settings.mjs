// "CAD customisation": checking what a manager saves, and exporting the matching game Config.
import { NOTE_CODES, OUTCOMES, CONTROL_MESSAGES, CREW_MESSAGES, CORE_QUESTIONS } from "../../public/shared/defaults.js";
import { fail, matching, oneOf, PATTERNS, text } from "./util.mjs";

const list = (value, min, max, name) =>
  Array.isArray(value) && value.length >= min && value.length <= max ? value : fail(400, `${name}: add ${min} to ${max} entries.`);
const unique = (items, name) => {
  if (new Set(items.map((i) => (typeof i === "string" ? i : i.id))).size !== items.length) fail(400, `${name} has a duplicate.`);
  return items;
};
const whole = (value, min, max, name) => {
  const n = Number(value);
  return Number.isInteger(n) && n >= min && n <= max ? n : fail(400, `${name} must be ${min} to ${max}.`);
};
const label = (value, name, max = 60) => text(value, max, { required: true, name });
const slug = (value, name) => matching(value, PATTERNS.slug, name + " ID (lowercase letters, numbers, _)");

export function applySettings(state, input) {
  const next = structuredClone(state.settings);
  const has = (key) => input[key] !== undefined;
  if (has("trustName")) next.trustName = label(input.trustName, "Trust name");
  if (has("csp")) next.csp = whole(input.csp, 1, 4, "CSP level");
  if (has("autoAllocate")) next.autoAllocate = input.autoAllocate === true;
  if (has("divert")) next.divert = input.divert === true;
  if (has("sounds")) next.sounds = input.sounds === true;
  if (has("autoCategories")) next.autoCategories = [...new Set(list(input.autoCategories, 0, 4, "Automatic categories").map((c) => whole(c, 1, 4, "Category")))];
  if (has("dispatcherSeats")) next.dispatcherSeats = whole(input.dispatcherSeats, 0, 500, "Dispatcher accounts");
  if (has("categories")) {
    next.categories = list(input.categories, 4, 4, "Categories").map((c, i) => ({
      id: i + 1, name: label(c.name, "Category name", 16), label: label(c.label, "Category description", 40),
      colour: matching(c.colour, /^#[0-9a-fA-F]{6}$/, "Colour"), target: whole(c.target, 1, 1440, "Target minutes"),
    }));
  }
  if (has("complaints")) {
    next.complaints = unique(list(input.complaints, 1, 60, "Complaints").map((c) => ({
      id: slug(c.id, "Complaint"), label: label(c.label, "Complaint name"), cat: whole(c.cat, 1, 4, "Complaint category"),
      questions: unique(list(c.questions || [], 0, 6, "Questions").map((q) => ({
        id: slug(q.id, "Question"), text: label(q.text, "Question", 120), short: label(q.text, "Question", 120),
        rules: list(q.rules, 1, 3, "Rules").map((r) => ({
          when: list(r.when, 1, 3, "Answers").map((a) => oneOf(a, ["yes", "no", "unsure"], "Answer")),
          to: whole(r.to, 1, 4, "Category"), note: oneOf(r.note, Object.keys(NOTE_CODES), "Note code"),
        })),
      })), "Questions"),
    })), "Complaints");
    if (!next.complaints.some((c) => c.id === "other")) fail(400, 'Keep a complaint with the ID "other" (in-game 999 calls fall back to it).');
  }
  if (has("risks")) {
    next.risks = unique(list(input.risks, 1, 20, "Risk markers").map((r) => ({ id: slug(r.id, "Risk"), label: label(r.label, "Risk marker", 40) })), "Risk markers");
    if (!next.risks.some((r) => r.id === "none")) fail(400, 'Keep a risk marker with the ID "none".');
  }
  if (has("desks")) next.desks = unique(list(input.desks, 1, 12, "Desks").map((d) => matching(String(d).toUpperCase(), /^[A-Z0-9 -]{1,12}$/, "Desk")), "Desks");
  if (has("vehicleTypes")) {
    next.vehicleTypes = unique(list(input.vehicleTypes, 1, 16, "Vehicle types").map((v) => ({
      id: slug(v.id, "Vehicle"), label: label(v.label, "Vehicle type", 40), auto: v.auto === true,
    })), "Vehicle types");
  }
  if (has("callsigns")) {
    next.callsigns = unique(list(input.callsigns, 1, 80, "Callsigns").map((c) => ({
      id: matching(String(c.id).toUpperCase(), PATTERNS.callsign, "Callsign"), type: slug(c.type, "Vehicle"),
    })), "Callsigns");
  }
  if (next.callsigns.some((c) => !next.vehicleTypes.some((v) => v.id === c.type))) fail(400, "A callsign uses a vehicle type that does not exist.");
  if (has("radioChannels")) {
    next.radioChannels = unique(list(input.radioChannels, 1, 8, "Radio channels").map((c) => ({ id: slug(c.id, "Channel"), name: label(c.name, "Channel name", 24) })), "Radio channels");
  }
  const changed = Object.keys(next).filter((key) => JSON.stringify(next[key]) !== JSON.stringify(state.settings[key]));
  state.settings = next;
  return changed;
}

// ---------------------------------------------------------------- Roblox Config export
const lua = (value, depth = 0) => {
  const pad = "\t".repeat(depth + 1), end = "\t".repeat(depth);
  if (typeof value === "string") {
    return '"' + value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\r?\n/g, "\\n").replace(/[\u0000-\u001f]/g, "") + '"';
  }
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) {
    if (!value.length) return "{}";
    if (value.every((v) => typeof v !== "object")) return "{ " + value.map((v) => lua(v)).join(", ") + " }";
    return "{\n" + value.map((v) => pad + lua(v, depth + 1) + ",\n").join("") + end + "}";
  }
  const entries = Object.entries(value);
  if (!entries.length) return "{}";
  return "{\n" + entries.map(([k, v]) => `${pad}${/^[A-Za-z_]\w*$/.test(k) && !["then", "end", "local", "function", "repeat", "until", "while", "for", "if", "else", "not", "and", "or", "nil", "true", "false", "in", "do", "return", "break"].includes(k) ? k : "[" + lua(k) + "]"} = ${lua(v, depth + 1)},\n`).join("") + end + "}";
};

export function gameConfig(settings, siteUrl) {
  const complaints = settings.complaints.map((c) => ({
    id: c.id, label: c.label, questions: c.questions.map((q) => ({ id: c.id + "." + q.id, text: q.short || q.text })),
  }));
  const data = {
    TrustName: settings.trustName,
    Categories: settings.categories.map((c) => ({ name: c.name, label: c.label, colour: c.colour })),
    Complaints: complaints,
    CoreQuestions: CORE_QUESTIONS.map((q) => ({ id: q.id, text: q.short })),
    Risks: Object.fromEntries(settings.risks.map((r) => [r.id, r.label])),
    VehicleTypes: Object.fromEntries(settings.vehicleTypes.map((v) => [v.id, v.label])),
    Callsigns: settings.callsigns,
    Channels: settings.radioChannels,
    Notes: NOTE_CODES,
    Outcomes: ["conveyed", "treated", "refused", "notfound", "referred"].map((id) => ({ id, label: OUTCOMES[id] })),
    ControlMessages: CONTROL_MESSAGES,
    CrewMessages: Object.entries(CREW_MESSAGES).map(([id, text_]) => ({ id, label: text_ })),
  };
  const body = Object.entries(data).map(([k, v]) => `Config.${k} = ${lua(v)}`).join("\n\n");
  return `-- DireHealth game settings. The words shown in game come from this file.
-- After changing things on the website, use Settings > Export game config and paste it here.
local Config = {}

---------------------------------------------------------------- 1. connect to your website
Config.SiteUrl = ${lua(siteUrl)}
-- Preferred: add a secret called DireHealthKey on the Creator Dashboard.
-- Otherwise paste the same value as GAME_API_KEY on Netlify here.
Config.ApiKey = "PASTE-YOUR-GAME-API-KEY"

---------------------------------------------------------------- 2. who may crew an ambulance
-- A player may book on if they are on one of these teams. Use {} to allow any team.
Config.CrewTeams = { "Ambulance Service" }
-- Optional group lock as well: set GroupId to 0 to switch it off.
Config.GroupId = 0
Config.MinimumRank = 1

---------------------------------------------------------------- 3. optional sounds (your own audio IDs, 0 = silent)
Config.Sounds = { NewJob = 0, Message = 0, Emergency = 0, RadioBeep = 0 }

---------------------------------------------------------------- 4. words used in game
${body}

return Config
`;
}
