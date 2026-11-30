// Shared helpers: safe DOM building (text is never parsed as HTML), the API, dialogs and toasts.
export const app = { state: null, offset: 0, selected: "", view: "dispatch", link: true, onState: () => {}, onSignedOut: () => {} };

export function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  let value;
  for (const [key, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (key.startsWith("on")) el.addEventListener(key.slice(2), v);
    else if (key === "class") el.className = v;
    else if (key === "value") value = v;
    else if (key === "checked") el.checked = Boolean(v);
    else if (key === "style") el.style.cssText = v;
    else el.setAttribute(key, v === true ? "" : v);
  }
  append(el, children);
  if (value !== undefined) el.value = value;
  return el;
}
export function append(el, children) {
  for (const child of children.flat(5)) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}
/** Replace an element's contents; empty values are skipped. */
export const fill = (el, ...children) => { el.replaceChildren(); return append(el, children); };
export function svg(tag, attrs, ...children) {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, v);
  return append(el, children);
}
const ICONS = {
  pulse: "M2 13h5l2.5-7 4.5 13 3-9 1.5 3H22",
  dispatch: "M4 5h16v11H4z M9 20h6 M12 16v4",
  phone: "M6 3h4l2 5-3 2a12 12 0 0 0 5 5l2-3 5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 4 5a2 2 0 0 1 2-2z",
  ambulance: "M2 16V7h12v9 M14 10h4l4 4v2h-2 M5 17.5a1.8 1.8 0 1 0 3.6 0a1.8 1.8 0 1 0-3.6 0 M15 17.5a1.8 1.8 0 1 0 3.6 0a1.8 1.8 0 1 0-3.6 0 M8 9v5 M5.5 11.5h5",
  radio: "M4 10h16v10H4z M7 10l10-6 M8 15h.1 M13 14h4 M13 17h4",
  record: "M6 3h9l4 4v14H6z M14 3v5h5 M9 12h7 M9 16h7",
  people: "M9 11a3.5 3.5 0 1 0 0-7a3.5 3.5 0 0 0 0 7z M2 20a7 7 0 0 1 14 0 M16 4.5a3.5 3.5 0 0 1 0 6.5 M18 14a6 6 0 0 1 4 6",
  logs: "M4 6h16 M4 12h16 M4 18h10",
  cog: "M12 15a3 3 0 1 0 0-6a3 3 0 0 0 0 6z M12 2v3 M12 19v3 M2 12h3 M19 12h3 M5 5l2 2 M17 17l2 2 M5 19l2-2 M17 7l2-2",
  plus: "M12 5v14 M5 12h14",
  create: "M12 21a9 9 0 1 0 0-18a9 9 0 0 0 0 18z M12 8v8 M8 12h8",
  van: "M2 17V7h11v10 M13 10h5l4 4v3h-2 M9 17h6 M5 18.5a1.7 1.7 0 1 0 3.4 0a1.7 1.7 0 1 0-3.4 0 M15.600 18.5a1.7 1.7 0 1 0 3.4 0a1.7 1.7 0 1 0-3.4 0",
  mast: "M12 11v10 M9 21h6 M12 9.5a1.5 1.5 0 1 0 0-3a1.5 1.5 0 0 0 0 3z M8 12a5 5 0 0 1 0-8 M16 4a5 5 0 0 1 0 8 M5 14.500a9 9 0 0 1 0-13 M19 1.500a9 9 0 0 1 0 13",
  back: "M10 6l-6 6l6 6 M4 12h16",
  allocate: "M9 11a3.5 3.5 0 1 0 0-7a3.5 3.5 0 0 0 0 7z M2 20a7 7 0 0 1 14 0 M19 8v6 M16 11h6",
  edit: "M11 4H4v16h16v-7 M18 2.500l3.500 3.500L12 15.500H8.500V12z",
  note: "M6 3h9l4 4v14H6z M14 3v5h5 M9 13h7 M9 17h5",
  send: "M3 11l18-8l-8 18l-2-8z",
  check: "M12 21a9 9 0 1 0 0-18a9 9 0 0 0 0 18z M8 12l3 3l5-6",
  trash: "M4 7h16 M9 7V4h6v3 M6 7l1 14h10l1-14 M10 11v6 M14 11v6",
  pin: "M12 22s7-6.500 7-12a7 7 0 1 0-14 0c0 5.500 7 12 7 12z M12 12.500a2.500 2.500 0 1 0 0-5a2.500 2.500 0 0 0 0 5z",
  popout: "M14 4h6v6 M20 4l-9 9 M18 14v6H4V6h6",
  caret: "M6 9l6 6l6-6",
};
export const icon = (name) => svg("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": name === "pulse" ? "2.4" : "1.8",
  "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" }, svg("path", { d: ICONS[name] }));

// ---------------------------------------------------------------- lookups
export const can = (p) => Boolean(app.state?.me.permissions.includes(p));
export const settings = () => app.state.settings;
export const complaintName = (id) => settings().complaints.find((c) => c.id === id)?.label || id || "—";
export const riskName = (id) => settings().risks.find((r) => r.id === id)?.label || id;
export const vehicleName = (id) => settings().vehicleTypes.find((v) => v.id === id)?.label || id;
export const category = (id) => settings().categories[id - 1] || settings().categories[3];
export const findCall = (id) => app.state.calls?.find((c) => c.id === id) || app.state.closed?.find((c) => c.id === id);
export const findUnit = (cs) => app.state.units?.find((u) => u.callsign === cs);
export const locationOf = (call) => [call.place, call.address].filter(Boolean).join(" — ") || "Unknown";
export const hospitals = () => (app.state.locations || []).filter((l) => l.hospital);

// ---------------------------------------------------------------- time
export const now = () => Date.now() + app.offset;
export const clock = (t, seconds = true) => (t ? new Date(t).toLocaleTimeString("en-GB", seconds ? {} : { hour: "2-digit", minute: "2-digit" }) : "—");
export const dateTime = (t) => (t ? new Date(t).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "—");
export function duration(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(s / 60);
  if (m >= 60) return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
  return `${String(m).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}
/** A clock that counts up; turns red after "target" minutes. */
export const timer = (since, target) => {
  const el = h("span", { class: "timer", "data-since": since, "data-target": target || "" });
  tick(el);
  return el;
};
export function tick(el) {
  const ms = now() - Number(el.dataset.since);
  el.textContent = duration(ms);
  if (el.dataset.target) el.classList.toggle("over", ms > Number(el.dataset.target) * 60000);
}

// ---------------------------------------------------------------- badges
export const catBadge = (id) => h("span", { class: "cat", style: "background:" + category(id).colour }, category(id).name);
export const statusTag = (status, labels) => h("span", { class: "tag s-" + status }, labels?.[status] || status);
export function avatar(person) {
  return h("span", { class: "avatar" }, person.picture ? h("img", { src: person.picture, alt: "" }) : (person.name || "?").slice(0, 1).toUpperCase());
}

// ---------------------------------------------------------------- API
export async function api(path, body) {
  const options = body === undefined ? {} : {
    method: "POST", headers: { "content-type": "application/json", "x-dh-request": "1" }, body: JSON.stringify(body),
  };
  const res = await fetch("/api/" + path, { credentials: "same-origin", cache: "no-store", ...options });
  const data = await res.json().catch(() => ({ error: `The server replied ${res.status}.` }));
  if (!res.ok) {
    const error = new Error(data.error || "Request failed.");
    error.status = res.status;
    throw error;
  }
  return data;
}
/** Send a change; shows the error if it is refused. Returns the reply or null. */
export async function send(path, body = {}, done) {
  try {
    const reply = await api(path, body);
    if (reply.state) app.onState(reply.state);
    if (done) toast("green", done);
    return reply;
  } catch (error) {
    if (error.status === 401) app.onSignedOut();
    toast("red", "Not saved", error.message);
    return null;
  }
}

// ---------------------------------------------------------------- toasts and dialogs
export function toast(kind, title, lines = [], { sticky = false, onclick } = {}) {
  const host = document.getElementById("toasts");
  const el = h("div", { class: "toast " + kind }, h("b", {}, title), [lines].flat().map((l) => h("small", {}, l)),
    h("button", { "aria-label": "Dismiss", onclick: (e) => { e.stopPropagation(); el.remove(); } }, "×"));
  el.addEventListener("click", () => { el.remove(); onclick?.(); });
  host.append(el);
  while (host.children.length > 5) host.firstChild.remove();
  if (!sticky) setTimeout(() => el.remove(), kind === "green" ? 3500 : 9000);
  return el;
}
export function dialog(title, ...content) {
  const el = h("dialog", { "aria-label": title });
  const close = () => { el.close(); el.remove(); };
  el.append(h("header", {}, h("h2", {}, title), h("button", { class: "x", "aria-label": "Close", onclick: close }, "×")),
    h("div", { class: "body" }, content.flatMap((c) => (typeof c === "function" ? c(close) : c))));
  el.addEventListener("cancel", () => el.remove());
  document.body.append(el);
  el.showModal();
  return close;
}
export const field = (label, control, hint) => h("label", { class: "field" }, h("span", {}, label), hint && h("small", { class: "hint" }, hint), control);
export const select = (name, options, value, attrs = {}) =>
  h("select", { name, ...attrs, value }, options.map(([v, label]) => h("option", { value: v }, label)));
export const formValues = (form) => Object.fromEntries(new FormData(form).entries());
