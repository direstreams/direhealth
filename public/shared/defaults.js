// Default setup. Used by the website, the server and the Roblox Config export.

// Always shown beside the service name, on the website and in game.
export const RP_TAG = "Roblox roleplay";

export const STATUSES = {
  station: "On station",
  available: "Available",
  allocated: "Allocated",
  mobile: "Mobile",
  atscene: "At scene",
  conveying: "Conveying",
  atdest: "At hospital",
  break: "Meal break",
  unavailable: "Out of service",
};
export const FREE_STATUSES = ["station", "available", "break", "unavailable"];
export const READY_STATUSES = ["station", "available"];

export const OUTCOMES = {
  conveyed: "Conveyed to hospital",
  treated: "Treated and discharged",
  refused: "Care declined",
  notfound: "No patient found",
  referred: "Referred to other care",
  standdown: "Stood down",
  duplicate: "Duplicate call",
};

// Questions asked on every call, then the ones for the chosen complaint.
// rules: if the answer is in "when", raise the call to category "to" and add the note.
export const CORE_QUESTIONS = [
  { id: "breathing", text: "Is the patient breathing normally?", short: "Breathing normally?",
    rules: [{ when: ["no"], to: 1, note: "NOT_BREATHING" }, { when: ["unsure"], to: 1, note: "BREATHING_UNSURE" }] },
  { id: "awake", text: "Is the patient awake and responding?", short: "Awake and responding?",
    rules: [{ when: ["no"], to: 1, note: "UNRESPONSIVE" }] },
];

const q = (id, text, when, to, note) => ({ id, text, short: text, rules: [{ when: [when], to, note }] });

export const DEFAULT_COMPLAINTS = [
  { id: "arrest", label: "Cardiac or respiratory arrest", cat: 1, questions: [
    q("cpr", "Has anyone started CPR?", "yes", 1, "CPR_STARTED"),
    q("defib", "Is a defibrillator there?", "yes", 1, "DEFIB_PRESENT")] },
  { id: "breathing", label: "Breathing difficulty", cat: 2, questions: [
    q("speak", "Can they speak in full sentences?", "no", 1, "CANT_SPEAK"),
    q("colour", "Are their lips blue or grey?", "yes", 1, "BLUE_LIPS")] },
  { id: "chest", label: "Chest pain", cat: 2, questions: [
    q("clammy", "Are they pale, cold or sweaty?", "yes", 2, "CLAMMY"),
    q("heart", "Any history of heart problems?", "yes", 2, "HEART_HISTORY")] },
  { id: "convulsion", label: "Convulsion / fitting", cat: 2, questions: [
    q("now", "Are they fitting right now?", "yes", 1, "FITTING_NOW"),
    q("long", "Has it lasted more than 5 minutes?", "yes", 1, "FIT_OVER_5"),
    q("epileptic", "Are they known to have epilepsy?", "yes", 2, "EPILEPTIC")] },
  { id: "stroke", label: "Stroke symptoms", cat: 2, questions: [
    q("face", "Is their face drooping or speech slurred?", "yes", 2, "FACE_SPEECH"),
    q("recent", "Did it start in the last 4 hours?", "yes", 2, "ONSET_RECENT")] },
  { id: "bleeding", label: "Severe bleeding", cat: 2, questions: [
    q("spurting", "Is blood spurting or pouring out?", "yes", 1, "HEAVY_BLEEDING"),
    q("thinners", "Do they take blood thinners?", "yes", 2, "BLOOD_THINNERS")] },
  { id: "collapse", label: "Collapse / fainting", cat: 2, questions: [
    q("again", "Have they passed out more than once?", "yes", 2, "REPEATED_COLLAPSE")] },
  { id: "allergy", label: "Allergic reaction", cat: 2, questions: [
    q("swelling", "Is the tongue or throat swelling?", "yes", 1, "AIRWAY_SWELLING"),
    q("pen", "Have they used an adrenaline pen?", "yes", 1, "PEN_USED")] },
  { id: "rtc", label: "Road traffic collision", cat: 2, questions: [
    q("trapped", "Is anyone trapped?", "yes", 1, "PERSON_TRAPPED"),
    q("many", "Is more than one person hurt?", "yes", 2, "MULTIPLE_PATIENTS")] },
  { id: "trauma", label: "Traumatic injury", cat: 3, questions: [
    q("major", "Is it a major injury or a fall from height?", "yes", 2, "MAJOR_INJURY"),
    q("head", "Is there a head injury?", "yes", 2, "HEAD_INJURY")] },
  { id: "fall", label: "Fall", cat: 3, questions: [
    q("head", "Did they hit their head?", "yes", 2, "HEAD_INJURY"),
    q("floor", "Are they still on the floor?", "yes", 3, "STILL_ON_FLOOR")] },
  { id: "overdose", label: "Overdose / poisoning", cat: 2, questions: [
    q("drowsy", "Are they very drowsy?", "yes", 1, "VERY_DROWSY"),
    q("violent", "Are they aggressive?", "yes", 2, "AGGRESSIVE")] },
  { id: "maternity", label: "Pregnancy / childbirth", cat: 2, questions: [
    q("birth", "Is the baby coming now?", "yes", 1, "BIRTH_IMMINENT")] },
  { id: "burns", label: "Burns or scalds", cat: 3, questions: [
    q("large", "Is the burn bigger than their hand?", "yes", 2, "LARGE_BURN"),
    q("airway", "Is the face or airway burnt?", "yes", 1, "AIRWAY_BURN")] },
  { id: "diabetic", label: "Diabetic problem", cat: 3, questions: [
    q("confused", "Are they confused or acting strangely?", "yes", 2, "CONFUSED")] },
  { id: "mental", label: "Mental health crisis", cat: 3, questions: [
    q("harm", "Is anyone in immediate danger?", "yes", 2, "IMMEDIATE_DANGER")] },
  { id: "abdominal", label: "Abdominal pain", cat: 3, questions: [
    q("faint", "Do they feel faint?", "yes", 2, "FEELS_FAINT")] },
  { id: "sick", label: "Unwell person", cat: 4, questions: [
    q("worse", "Are they getting quickly worse?", "yes", 3, "GETTING_WORSE")] },
  { id: "welfare", label: "Concern for welfare", cat: 4, questions: [] },
  { id: "other", label: "Other medical", cat: 3, questions: [] },
];

export const NOTE_CODES = {
  NOT_BREATHING: "Not breathing normally", BREATHING_UNSURE: "Caller unsure about breathing",
  UNRESPONSIVE: "Not awake or responding", CPR_STARTED: "CPR in progress", DEFIB_PRESENT: "Defibrillator on scene",
  CANT_SPEAK: "Cannot speak in full sentences", BLUE_LIPS: "Lips blue or grey", CLAMMY: "Pale, cold or sweaty",
  HEART_HISTORY: "Cardiac history", FITTING_NOW: "Fitting now", FIT_OVER_5: "Fitting for over 5 minutes",
  EPILEPTIC: "Known epilepsy", FACE_SPEECH: "Face droop or slurred speech", ONSET_RECENT: "Started within 4 hours",
  HEAVY_BLEEDING: "Heavy bleeding", BLOOD_THINNERS: "Takes blood thinners", REPEATED_COLLAPSE: "Repeated collapse",
  AIRWAY_SWELLING: "Throat or tongue swelling", PEN_USED: "Adrenaline pen used", PERSON_TRAPPED: "Person trapped",
  MULTIPLE_PATIENTS: "More than one patient", MAJOR_INJURY: "Major injury", HEAD_INJURY: "Head injury",
  STILL_ON_FLOOR: "Still on the floor", VERY_DROWSY: "Very drowsy", AGGRESSIVE: "Patient aggressive",
  BIRTH_IMMINENT: "Birth imminent", LARGE_BURN: "Large burn", AIRWAY_BURN: "Face or airway burnt",
  CONFUSED: "Confused", IMMEDIATE_DANGER: "Immediate danger", FEELS_FAINT: "Feels faint",
  GETTING_WORSE: "Getting worse quickly",
  // sent by Control
  POLICE_ATTENDING: "Police attending", POLICE_REQUIRED: "Police requested", FIRE_ATTENDING: "Fire service attending",
  CAUTION: "Approach with caution", WAIT_POLICE: "Wait for police before entering",
  BACKUP_COMING: "Second resource on the way", WAITING_OUTSIDE: "Caller waiting outside",
  WORSENING: "Update: patient getting worse", IMPROVING: "Update: patient improving",
};
export const CONTROL_NOTES = ["POLICE_ATTENDING", "POLICE_REQUIRED", "FIRE_ATTENDING", "CAUTION", "WAIT_POLICE",
  "BACKUP_COMING", "WAITING_OUTSIDE", "WORSENING", "IMPROVING"];

export const CONTROL_MESSAGES = {
  PASS: "Control: pass your message", STANDBY: "Control: stand by", REPORT: "Control: report your status",
  RTB: "Control: return to station", VOICE: "Control: call me on voice", CAUTION: "Control: proceed with caution",
  BREAK_OK: "Control: meal break approved", ALL_RECEIVED: "Control: received",
};
export const CREW_MESSAGES = {
  RTS: "Request to speak", PRIORITY: "Priority request to speak", BACKUP_AMB: "Request ambulance backup",
  BACKUP_POLICE: "Request police", BACKUP_FIRE: "Request fire service", DELAYED: "Delayed",
  RESTOCK: "Need to restock", BREAK: "Requesting meal break", RECEIVED: "Received",
};

export const DEFAULT_SETTINGS = {
  trustName: "East Midlands Ambulance Service",
  csp: 1,
  autoAllocate: true,
  autoCategories: [1],
  divert: false,
  dispatcherSeats: 0,
  sounds: true,
  categories: [
    { id: 1, name: "Cat 1", label: "Life-threatening", colour: "#7c1ec4", target: 7 },
    { id: 2, name: "Cat 2", label: "Emergency", colour: "#d5281b", target: 18 },
    { id: 3, name: "Cat 3", label: "Urgent", colour: "#c45f00", target: 120 },
    { id: 4, name: "Cat 4", label: "Less urgent", colour: "#007f3b", target: 180 },
  ],
  complaints: DEFAULT_COMPLAINTS,
  risks: [
    { id: "none", label: "No risk marker" }, { id: "violence", label: "Violence risk" },
    { id: "weapons", label: "Weapons mentioned" }, { id: "police", label: "Await police" },
    { id: "hazard", label: "Hazard on scene" }, { id: "infection", label: "Infection risk" },
  ],
  desks: ["ALPHA", "BRAVO", "CHARLIE"],
  vehicleTypes: [
    { id: "dca", label: "Ambulance", auto: true }, { id: "rrv", label: "Rapid response car", auto: true },
    { id: "cfr", label: "First responder", auto: true }, { id: "hems", label: "Air ambulance", auto: false },
    { id: "officer", label: "Officer", auto: false },
  ],
  callsigns: [
    ...["101", "102", "103", "104", "105", "106"].map((n) => ({ id: "DH" + n, type: "dca" })),
    ...["201", "202", "203"].map((n) => ({ id: "RR" + n, type: "rrv" })),
    { id: "FR301", type: "cfr" }, { id: "FR302", type: "cfr" },
    { id: "HEMS1", type: "hems" }, { id: "DO01", type: "officer" },
  ],
  radioChannels: [
    { id: "ops1", name: "Ops 1" }, { id: "ops2", name: "Ops 2" }, { id: "major", name: "Major Incident" },
  ],
};
