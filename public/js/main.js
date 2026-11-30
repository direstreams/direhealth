import { api, app, avatar, can, category, complaintName, dialog, h, icon, locationOf, send, tick, toast, field } from "./core.js";
import { CREW_MESSAGES, RP_TAG } from "../shared/defaults.js";
import { callDialog, messageDialog } from "./forms.js";
import dispatch, { callDetail } from "./dispatch.js";
import calltaking from "./calltaking.js";
import resources from "./resources.js";
import radio from "./radio.js";
import epcr from "./epcr.js";
import pulse from "./pulse.js";
import logs from "./logs.js";
import settingsView from "./settings.js";

const VIEWS = [dispatch, calltaking, resources, radio, epcr, pulse, logs, settingsView];
const root = document.getElementById("app");
const popoutId = /^#call=(DH\d{4}-\d{4,6})$/.exec(location.hash)?.[1] || "";
let config = { trustName: "DireHealth" };
let parts = null;       // header, nav, main of the signed-in app
let mounted = "";
let pollTimer = null;
let lastInput = Date.now();
let seen = null;
let menuOpen = false;
let headerKey = "";
let pressing = false;   // a click is in progress, so do not rebuild under the pointer
let deferred = false;

const store = {
  get(key) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, value); } catch { /* private mode */ } },
};

// ---------------------------------------------------------------- sounds (made in the browser)
let audio = null;
const muted = () => store.get("dh_muted") === "1";
function beep(kind) {
  if (!audio || muted() || !app.state?.settings.sounds) return;
  const tunes = { cat1: [880, 660, 880, 660], job: [660, 880], message: [740], emergency: [1200, 800, 1200, 800, 1200, 800] };
  (tunes[kind] || tunes.message).forEach((freq, i) => {
    const osc = audio.createOscillator(), gain = audio.createGain();
    const at = audio.currentTime + i * 0.19;
    osc.type = "square";
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.06, at);
    gain.gain.exponentialRampToValueAtTime(0.001, at + 0.17);
    osc.connect(gain).connect(audio.destination);
    osc.start(at);
    osc.stop(at + 0.18);
  });
}
for (const type of ["pointerdown", "keydown"]) {
  addEventListener(type, () => {
    lastInput = Date.now();
    if (!audio && window.AudioContext) audio = new AudioContext();
    if (audio?.state === "suspended") audio.resume();
  }, { passive: true });
}

// ---------------------------------------------------------------- alerts for things that just happened
function alerts(state) {
  const calls = state.calls || [], radioLog = state.radio || [];
  const keys = new Set();
  const fresh = (key) => { keys.add(key); return seen && !seen.has(key); };
  const open = (id) => () => { app.selected = id; location.hash = "dispatch"; redraw(true); };
  for (const call of calls) {
    const place = () => h("span", { class: "pinline" }, icon("pin"), locationOf(call));
    const lines = [`CAD #${call.id}`, complaintName(call.complaint), place()];
    if (fresh("call:" + call.id) && can("board")) {
      toast(call.category === 1 ? "red" : "blue", `New C${call.category}`, lines, { onclick: open(call.id) });
      beep(call.category === 1 ? "cat1" : "job");
    }
    for (const entry of call.timeline) {
      if (entry.type !== "dispatched") continue;
      if (fresh(`disp:${call.id}:${entry.t}:${entry.text}`)) {
        const unit = /: ([A-Z0-9-]+)/.exec(entry.text)?.[1] || "";
        if (/^Auto/.test(entry.text) && can("board")) toast("blue", entry.text.split(":")[0], [`${unit} → CAD #${call.id}`, complaintName(call.complaint), place()], { onclick: open(call.id) });
        else if (!can("board")) { toast("blue", "Job allocated", lines); beep("job"); }
      }
    }
  }
  for (const unit of state.units || []) {
    if (unit.emergency && fresh(`sos:${unit.callsign}:${unit.emergency.t}`) && can("radio")) {
      toast("red", `Emergency — ${unit.callsign}`, [`Activated by ${unit.emergency.by}`, unit.nearest || ""], { sticky: true, onclick: () => (location.hash = "radio") });
      beep("emergency");
    }
  }
  for (const event of radioLog) {
    if (event.from === "crew" && ["RTS", "PRIORITY", "BACKUP_AMB", "BACKUP_POLICE", "BACKUP_FIRE"].includes(event.code) && fresh("radio:" + event.id)) {
      toast("amber", event.callsign, CREW_MESSAGES[event.code], { onclick: () => (location.hash = "radio") });
      beep("message");
    }
  }
  seen = keys;
}

// ---------------------------------------------------------------- drawing
function cspDialog() {
  dialog("Clinical Safety Plan level", (close) => [h("p", { class: "hint" }, "Level 1 is normal working. Level 4 is the highest pressure."),
    h("div", { class: "picks" }, [1, 2, 3, 4].map((n) => h("button", { class: "btn " + (n === app.state.settings.csp ? "blue" : "grey"),
      onclick: async () => { if (await send("settings", { csp: n }, "CSP level set")) close(); } }, "CSP " + n)))]);
}

const brand = (page) => h("a", { class: "brand", href: "#dispatch" }, icon("pulse"), h("b", {}, "DireHealth"), h("i", {}, "CADOnline"), page ? h("span", {}, page) : null);
const service = (name) => h("div", { class: "service" }, name, h("em", {}, RP_TAG));

function quickTabs(view) {
  const tab = (name, glyph, active, onclick, count) => h("button", { class: "quick-tab", "aria-current": active ? "page" : false, onclick },
    icon(glyph), name, count ? h("span", { class: "badge" }, count) : null);
  const talk = (app.state.units || []).filter((u) => u.emergency || u.rts).length;
  return h("nav", { class: "quick", "aria-label": "Main actions" },
    view.id !== "dispatch" && can("board") ? tab("Board", "back", false, () => (location.hash = "dispatch")) : null,
    can("take") ? tab("Create", "create", view.id === "take", () => (can("dispatch") ? callDialog() : (location.hash = "take"))) : null,
    can("board") ? tab("Resources", "van", view.id === "units", () => (location.hash = "units")) : null,
    can("radio") ? tab("Relay", "mast", view.id === "radio", () => (location.hash = "radio"), talk) : null);
}

function menu(view) {
  const { me, users } = app.state;
  const pending = users?.filter((u) => u.role === "pending").length || 0;
  const item = (name, onclick, extra, current) => h("button", { role: "menuitem", "aria-current": current ? "page" : false,
    onclick: () => { menuOpen = false; onclick(); redraw(); } }, name, extra);
  return h("div", { class: "menu" },
    h("button", { class: "ghost", "aria-haspopup": "true", "aria-expanded": String(menuOpen), onclick: () => { menuOpen = !menuOpen; redraw(); } },
      "Menu", icon("caret"), pending ? h("span", { class: "badge", title: "Accounts waiting" }, pending) : null),
    menuOpen ? h("div", { class: "drop", role: "menu" },
      h("div", { class: "me" }, avatar(me), h("div", {}, h("b", {}, me.display || me.name), h("small", {}, me.role))),
      available().map((v) => item(v.id === "dispatch" ? "Dispatch board" : v.title, () => (location.hash = v.id),
        v.badge ? h("span", { class: "tag s-mobile" }, v.badge) : v.id === "settings" && pending ? h("span", { class: "badge" }, pending) : null, v === view)),
      h("hr", {}),
      item(muted() ? "Turn sound on" : "Turn sound off", () => store.set("dh_muted", muted() ? "0" : "1")),
      item("Sign out", signOut)) : null);
}

function header(view) {
  const { settings } = app.state;
  return [h("div", { class: "left" }, brand(view.title), service(settings.trustName)),
    quickTabs(view),
    h("div", { class: "right" },
      app.link ? null : h("span", { class: "chip link-down", role: "alert" }, "Connection lost"),
      h("span", { class: "time", id: "clock" }, new Date(Date.now() + app.offset).toLocaleTimeString("en-GB")),
      h(can("settings") ? "button" : "span", { class: `chip csp${settings.csp}`, title: "Clinical Safety Plan level", onclick: can("settings") ? cspDialog : null },
        h("span", { class: "dot" }), "CSP " + settings.csp),
      can("radio") ? h("button", { class: "sms", onclick: () => messageDialog() }, "SMS") : null,
      h("button", { class: "ghost", onclick: () => poll(true) }, "Refresh"),
      menu(view))];
}

const available = () => VIEWS.filter((v) => can(v.perm));

function redraw(force = false) {
  if (!app.state || !parts) return;
  const views = available();
  const wanted = location.hash.slice(1);
  const view = views.find((v) => v.id === wanted) || views[0];
  app.view = view.id;
  const { me, settings, users, units } = app.state;
  // the header is only rebuilt when something in it changes
  const key = JSON.stringify([view.id, menuOpen, app.link, muted(), settings.csp, settings.trustName, me.id, me.role, me.display, me.permissions,
    users?.filter((u) => u.role === "pending").length, (units || []).filter((u) => u.emergency || u.rts).length]);
  if (key !== headerKey) {
    headerKey = key;
    parts.header.replaceChildren(...header(view).filter(Boolean));
  }
  const sos = (units || []).filter((u) => u.emergency);
  parts.bar.replaceChildren(...(sos.length && can("radio") ? [h("div", { class: "emergency-bar", role: "alert" }, "⚠ Emergency activation: " + sos.map((u) => u.callsign).join(", "),
    h("button", { class: "btn grey small", onclick: () => (location.hash = "radio") }, "Open radio desk"))] : []));
  if (view.live) {
    // do not pull a menu away while someone is using it
    const busy = !force && mounted === view.id && parts.main.contains(document.activeElement) && /^(SELECT|INPUT|TEXTAREA)$/.test(document.activeElement.tagName);
    if (!force && pressing) deferred = true;
    else if (!busy) {
      const scroll = scrollY;
      parts.main.replaceChildren(view.render(() => redraw(true)));
      if (mounted === view.id) scrollTo(0, scroll);
    }
  } else if (mounted !== view.id) view.mount(parts.main);
  else view.update?.();
  mounted = view.id;
}

addEventListener("pointerdown", (e) => {
  pressing = true;
  if (menuOpen && !e.target.closest?.(".menu")) { menuOpen = false; setTimeout(redraw); }
});
for (const type of ["pointerup", "pointercancel"]) {
  addEventListener(type, () => setTimeout(() => {
    pressing = false;
    if (deferred) { deferred = false; redraw(); }
  }));
}
addEventListener("keydown", (e) => { if (e.key === "Escape" && menuOpen) { menuOpen = false; redraw(); } });

function shell() {
  parts = { header: h("header", { class: "top" }), bar: h("div", {}), main: h("main", {}) };
  mounted = "";
  headerKey = "";
  menuOpen = false;
  root.replaceChildren(parts.header, parts.bar, parts.main, footer());
}
const footer = () => h("footer", {}, `Unofficial ${RP_TAG}. Not run by or linked to ${app.state?.settings.trustName || config.trustName} or the NHS. Not for real emergencies. Do not enter real personal or medical information. `,
  h("a", { href: "/privacy.html" }, "Privacy and terms"));
const brandBar = () => h("header", { class: "top" }, h("div", { class: "left" }, brand(), service(config.trustName)));

function signInPage() {
  parts = null;
  seen = null;
  app.state = null;
  clearTimeout(pollTimer);
  document.querySelectorAll("dialog").forEach((d) => d.remove());
  const code = h("input", { type: "text", class: "codebox", maxlength: 9, autocomplete: "one-time-code", spellcheck: "false", "aria-label": "Code from the game", placeholder: "XXXX-XXXX" });
  const problem = h("div", {});
  const say = (message) => problem.replaceChildren(h("div", { class: "error", role: "alert" }, message));
  if (location.hash === "#login=failed") say("Roblox sign-in did not finish. Please try again.");
  if (location.hash === "#login=unset") say("Roblox sign-in is not set up on this site yet. Use a game code.");
  const form = h("form", { onsubmit: async (e) => {
    e.preventDefault();
    try {
      await api("auth/code", { code: code.value });
      history.replaceState(null, "", "/");
      poll(true);
    } catch (error) { say(error.message); }
  } }, field("Code from the game", code, "In the game, press MDT, then Website sign-in code."), h("button", { class: "btn blue", type: "submit" }, "Sign in with code"));
  root.replaceChildren(brandBar(), h("main", {}, h("div", { class: "signin" },
    config.configured === false ? h("div", { class: "warning" }, h("h3", {}, "Setup not finished"), "Add OWNER_ROBLOX_IDS and GAME_API_KEY (20+ characters) in Netlify, then redeploy.") : null,
    problem, h("section", { class: "card" }, h("div", { class: "body" }, h("h1", {}, "Sign in"),
      h("p", { class: "inset" }, `This is an unofficial ${RP_TAG} system. It is not ${config.trustName} or the NHS.`),
      h("p", {}, "Use your Roblox account. A manager approves new accounts."),
      config.roblox ? [h("a", { class: "btn", href: "/api/auth/roblox", style: "width:100%" }, "Sign in with Roblox"), h("p", { style: "text-align:center;margin:16px 0" }, "or")] : null,
      form)))), footer());
}

function pendingPage() {
  const { me, settings } = app.state;
  parts = null;
  root.replaceChildren(brandBar(), h("main", {}, h("div", { class: "signin" }, h("section", { class: "card" }, h("div", { class: "body" },
    h("h1", {}, me.role === "blocked" ? "Access removed" : "Waiting for approval"),
    h("p", {}, me.role === "blocked" ? "This account cannot use the system." : `You are signed in as ${me.name}. A manager at ${settings.trustName} needs to give your account a role. This page updates by itself.`),
    h("dl", { class: "summary" }, h("dt", {}, "Roblox user ID"), h("dd", {}, me.id)),
    h("p", {}), h("button", { class: "btn grey", onclick: signOut }, "Sign out"))))), footer());
}

function apply(state, force = false) {
  if (!state) return signInPage();
  app.state = state;
  app.offset = state.now ? state.now - Date.now() : app.offset;
  if (!state.me.permissions.length) return pendingPage();
  alerts(state);
  if (popoutId) {
    document.body.classList.add("popout");
    document.title = popoutId;
    root.replaceChildren(h("main", {}, can("board") ? callDetail(popoutId, { redraw: () => apply(app.state), popout: true }) : "No access."));
    return;
  }
  if (!parts) shell();
  redraw(force);
}
app.onState = apply;
app.onSignedOut = signInPage;

// ---------------------------------------------------------------- staying up to date
async function poll(force = false) {
  clearTimeout(pollTimer);
  try {
    const held = !force && app.state;
    const data = await api("state" + (held ? `?rev=${app.state.rev}&role=${app.state.me.role}` : ""));
    const restored = !app.link;
    app.link = true;
    if (!data.unchanged) apply(data, force);
    else {
      app.offset = data.now - Date.now();
      if (restored) redraw();
    }
  } catch (error) {
    if (error.status === 401) {
      const was = Boolean(app.state);
      signInPage();
      if (was) toast("amber", "Signed out", "Please sign in again.");
      return;
    }
    if (app.link) { app.link = false; redraw(); }
    if (!app.state) root.replaceChildren(brandBar(), h("main", {}, h("div", { class: "signin error" }, error.message, " Retrying…")));
  }
  // slower when nobody is looking: this keeps hosting costs down
  const idle = Date.now() - lastInput > 10 * 60e3;
  const delay = !app.link ? 8000 : document.hidden ? 20000 : idle ? 12000 : app.state && !app.state.me.permissions.length ? 10000 : 4000;
  pollTimer = setTimeout(poll, delay);
}

async function signOut() {
  try { await api("auth/logout", {}); } catch { /* already gone */ }
  history.replaceState(null, "", "/");
  signInPage();
}

addEventListener("hashchange", () => { menuOpen = false; if (!popoutId) redraw(true); });
addEventListener("visibilitychange", () => { if (!document.hidden && app.state) poll(); });
setInterval(() => {
  document.querySelectorAll(".timer[data-since]").forEach(tick);
  const el = document.getElementById("clock");
  if (el) el.textContent = new Date(Date.now() + app.offset).toLocaleTimeString("en-GB");
}, 1000);

try { config = await api("config"); } catch { /* shown by the sign-in page */ }
poll(true);
