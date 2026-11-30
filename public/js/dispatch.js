// The dispatch board: two call lists on the left, the selected call on the right.
import { NOTE_CODES, OUTCOMES, STATUSES } from "../shared/defaults.js";
import { app, can, catBadge, category, clock, complaintName, findCall, findUnit, h, icon, locationOf, riskName, send, statusTag, timer } from "./core.js";
import { allocateDialog, callDialog, clearDialog, closeDialog, deleteDialog, mdtDialog, noteDialog, statusDialog } from "./forms.js";

let desk = "";
let showClosed = false;

const COLUMNS = ["Category", "Complaint", "Callsign", "Risk", "Desk", "Location", "CAD #", "Status"];
const EVENT_NAMES = { created: "Call created", dispatched: "Dispatched", note: "Note", edited: "Edited", status: "Status", mdt: "Sent to MDT",
  standdown: "Stood down", clear: "Clear", closed: "Closed", deleted: "Deleted", radio: "Radio", system: "System" };

const firstOnScene = (call) => Math.min(...Object.values(call.times).map((t) => t.atscene || Infinity));
const statusDot = (status, label) => h("span", { class: "state s-" + status, title: label }, h("i", { "aria-hidden": "true" }), label);

function callRow(call, redraw) {
  const cat = category(call.category);
  const open = call.status !== "closed";
  const waitingForScene = open && !Number.isFinite(firstOnScene(call));
  const late = waitingForScene && Date.now() + app.offset - call.created > cat.target * 60000;
  const crews = call.units.map((u) => findUnit(u)).filter(Boolean);
  const pick = () => { app.selected = call.id; redraw(); };
  return h("tr", { class: `click${app.selected === call.id ? " selected" : ""}${late ? " late" : ""}`, tabindex: 0,
    onclick: pick, onkeydown: (e) => { if (e.key === "Enter") pick(); } },
    h("td", {}, catBadge(call.category)),
    h("td", {}, h("b", {}, complaintName(call.complaint)), call.source === "999" ? h("small", {}, "999 · in game") : null),
    h("td", {}, call.units.length ? call.units.map((u) => h("div", {}, u)) : "—"),
    h("td", {}, call.risk === "none" ? h("span", { class: "norisk" }, "NO RISK") : h("span", { class: "risk" }, riskName(call.risk))),
    h("td", {}, call.desk),
    h("td", { class: "where" }, locationOf(call)),
    h("td", { class: "cad" }, call.id, waitingForScene ? h("small", {}, timer(call.created, cat.target)) : null),
    h("td", {}, !open ? statusDot("closed", call.deleted ? "Deleted" : "Closed")
      : crews.length ? crews.map((u) => h("div", {}, statusDot(u.status, STATUSES[u.status])))
        : statusDot("waiting", call.held ? "Held" : "Waiting")));
}

function table(title, calls, empty, redraw, extra) {
  return h("section", { class: "card board" },
    h("header", {}, h("h2", {}, title), h("span", { class: "count" }, `${calls.length} ${calls.length === 1 ? "call" : "calls"}`), h("span", { class: "grow" }), extra),
    h("div", { class: "scroll" }, h("table", {},
      h("thead", {}, h("tr", {}, COLUMNS.map((t) => h("th", {}, t)))),
      h("tbody", {}, calls.length ? calls.map((c) => callRow(c, redraw)) : h("tr", {}, h("td", { class: "empty", colspan: COLUMNS.length }, empty))))));
}

export function callDetail(id, { redraw, popout = false } = {}) {
  const call = findCall(id);
  if (!call) return h("section", { class: "card" }, h("p", { class: "empty" }, "That call is no longer available."));
  const open = call.status !== "closed";
  const dispatching = can("dispatch") && open;
  const cat = category(call.category);
  const plain = (name, ...value) => h("div", { class: "plain" }, h("span", {}, name), h("div", {}, value));
  const boxed = (name, value, wide) => h("div", { class: "boxed" + (wide ? " wide" : "") }, h("span", {}, name), h("div", {}, value));
  const tile = (name, glyph, onclick, danger) => h("button", { class: "tile" + (danger ? " danger" : ""), onclick }, icon(glyph), name);
  const resources = Object.entries(call.times);
  return h("section", { class: "card detail", "aria-label": "Call details" },
    h("header", {}, h("h2", {}, `Call Details — ${call.id}`), h("span", { class: "grow" }),
      popout ? null : h("button", { class: "link", onclick: () => window.open(`/#call=${call.id}`, "dh_" + call.id, "popup,width=720,height=900") }, "Pop Out", icon("popout")),
      popout ? null : h("button", { class: "x", "aria-label": "Close details", onclick: () => { app.selected = ""; redraw(); } }, "×")),
    h("div", { class: "body" },
      h("div", { class: "pair" },
        plain("Patient", call.patient || "—"), plain("Received", clock(call.created), open ? [" · ", timer(call.created, cat.target)] : null),
        plain("Details", call.details || "—"), plain("Last update", clock(call.updated))),
      h("div", { class: "pair boxes" },
        boxed("Category", [cat.name.toUpperCase(), h("small", {}, `${cat.label} · ${cat.target} min`)]),
        boxed("Status", open ? (call.status === "waiting" ? (call.held ? "Awaiting dispatch (auto held)" : "Awaiting dispatch") : "Assigned")
          : call.deleted ? "Deleted" : `Closed — ${OUTCOMES[call.outcome] || ""}`),
        boxed("Risk marker", call.risk === "none" ? "No risk marker" : h("span", { class: "risk" }, riskName(call.risk))),
        boxed("Desk", call.desk),
        boxed("Presenting complaint", complaintName(call.complaint), true),
        call.secondary ? boxed("Secondary complaint", complaintName(call.secondary), true) : null,
        boxed("Location", [locationOf(call), call.callback ? h("small", {}, "Caller: " + call.callback) : null, call.destination ? h("small", {}, "To: " + call.destination) : null], true),
        call.notes.length ? boxed("MDT notes", h("div", { class: "flags" }, call.notes.map((n) => h("span", { class: "flag" }, NOTE_CODES[n] || n))), true) : null),
      h("h3", { class: "label" }, "Assigned resources"),
      resources.length ? resources.map(([callsign, t]) => {
        const unit = findUnit(callsign);
        const on = open && call.units.includes(callsign);
        return h("div", { class: "res" },
          h("div", { class: "who-unit" },
            on && unit && can("units") ? h("button", { class: "link unit", title: "Change status", onclick: () => statusDialog(callsign) }, callsign, icon("caret")) : h("b", {}, callsign),
            on && unit ? statusDot(unit.status, STATUSES[unit.status]) : h("small", {}, t.stooddown ? "Stood down" : "Off call")),
          h("div", { class: "times" }, [["Mobile", t.mobile], ["At scn", t.atscene], ["Lft scn", t.conveying], ["Arr dest", t.atdest], ["Clear", t.clear]]
            .map(([label, value]) => h("div", {}, h("span", {}, label), value ? clock(value) : "—"))),
          on && can("units") ? h("div", { class: "row" },
            h("button", { class: "btn small", onclick: () => clearDialog(callsign) }, "Clear"),
            h("button", { class: "btn amber small", onclick: () => send(`calls/${call.id}/standdown`, { callsign }, `${callsign} stood down`) }, "Stand Down")) : null);
      }) : h("p", { class: "hint" }, "No resource allocated yet."),
      open ? h("div", { class: "tiles" },
        dispatching ? [tile("Allocate", "allocate", () => allocateDialog(call.id)), tile("Edit Call", "edit", () => callDialog(call))] : null,
        can("take") ? tile("Add Note", "note", () => noteDialog(call.id)) : null,
        dispatching ? [tile("MDT Update", "send", () => mdtDialog(call.id)), tile("Close Call", "check", () => closeDialog(call.id))] : null,
        can("delete") ? tile("Delete", "trash", () => deleteDialog(call.id), true) : null) : null,
      h("h3", { class: "label" }, "Incident timeline"),
      h("ol", { class: "timeline" }, [...call.timeline].reverse().map((e) => h("li", { class: "k-" + e.type },
        h("time", {}, clock(e.t)),
        h("span", {}, h("b", { class: "kind" }, `[${EVENT_NAMES[e.type] || e.type}]`), " ", e.text, " ", h("small", {}, "— " + e.by)))))));
}

export default {
  id: "dispatch", title: "Dispatch", perm: "board", live: true,
  render(redraw) {
    const all = (app.state.calls || []).filter((c) => !desk || c.desk === desk);
    const order = (a, b) => a.category - b.category || a.created - b.created;
    const closed = app.state.closed || [];
    if (app.selected && !findCall(app.selected)) app.selected = "";
    const filter = h("select", { class: "mini", "aria-label": "Desk filter", value: desk, onchange: (e) => { desk = e.target.value; e.target.blur(); redraw(); } },
      h("option", { value: "" }, "All desks"), app.state.settings.desks.map((d) => h("option", { value: d }, d)));
    return h("div", { class: app.selected ? "split" : "" },
      h("div", {},
        table("Awaiting Dispatch", all.filter((c) => c.status === "waiting").sort(order), "No pending incidents", redraw, filter),
        table("Dispatched", all.filter((c) => c.status === "dispatched").sort(order), "No dispatched incidents", redraw),
        closed.length ? (showClosed ? table("Closed", closed.slice(0, 20), "", redraw,
          h("button", { class: "link", onclick: () => { showClosed = false; redraw(); } }, "Hide"))
          : h("p", {}, h("button", { class: "link", onclick: () => { showClosed = true; redraw(); } }, `Show closed calls (${closed.length})`))) : null),
      app.selected ? h("div", {}, callDetail(app.selected, { redraw })) : null);
  },
};
