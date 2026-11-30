// Dialogs for calls and resources.
import { CONTROL_MESSAGES, CONTROL_NOTES, NOTE_CODES, OUTCOMES, STATUSES, FREE_STATUSES } from "../shared/defaults.js";
import { app, can, complaintName, dialog, duration, field, findCall, formValues, h, hospitals, send, select, settings, statusTag, vehicleName, now } from "./core.js";

const complaintOptions = (blank) => [...(blank ? [["", blank]] : []),
  ...[...settings().complaints].sort((a, b) => a.label.localeCompare(b.label)).map((c) => [c.id, c.label])];
export const placeOptions = () => [["", "Not on the map (type an address)"],
  ...(app.state.locations || []).map((l) => [l.name, l.name]).sort((a, b) => a[0].localeCompare(b[0]))];

export function callDialog(call) {
  const editing = Boolean(call);
  const c = call || { complaint: "", secondary: "", risk: "none", desk: settings().desks[0], place: "", address: "", patient: "", callback: "", details: "", category: "" };
  dialog(editing ? `Edit call ${c.id}` : "Create call", (close) => {
    const cats = settings().categories.map((k) => [String(k.id), `${k.name} — ${k.label}`]);
    const catSelect = select("category", editing ? cats : [["", "Set from complaint"], ...cats], String(c.category || ""));
    const form = h("form", {},
      h("div", { class: "grid2" },
        field("Complaint", select("complaint", complaintOptions("Choose…"), c.complaint, { required: true })),
        field("Category", catSelect)),
      h("div", { class: "grid2" },
        field("Map location", select("place", placeOptions(), c.place), "Shown on the crew's MDT"),
        field("Address / extra directions", h("input", { type: "text", name: "address", maxlength: 140, value: c.address }), "Website only")),
      h("div", { class: "grid2" },
        field("Patient", h("input", { type: "text", name: "patient", maxlength: 80, value: c.patient })),
        field("Caller / callback", h("input", { type: "text", name: "callback", maxlength: 60, value: c.callback }))),
      h("div", { class: "grid3" },
        field("Secondary complaint", select("secondary", complaintOptions("None"), c.secondary)),
        field("Risk marker", select("risk", settings().risks.map((r) => [r.id, r.label]), c.risk)),
        field("Desk", select("desk", settings().desks.map((d) => [d, d]), c.desk))),
      field("Details", h("textarea", { name: "details", maxlength: 600, value: c.details }), "Website only. To update the MDT use “MDT Update”."),
      h("div", { class: "row" }, h("button", { class: "btn", type: "submit" }, editing ? "Save changes" : "Create call"),
        h("button", { class: "btn grey", type: "button", onclick: close }, "Cancel")));
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const values = formValues(form);
      if (!values.place && !values.address.trim()) return form.querySelector("[name=address]").focus();
      const button = form.querySelector("[type=submit]");
      button.disabled = true;
      const reply = await send(editing ? `calls/${c.id}/update` : "calls", values, editing ? "Call updated" : "Call created");
      button.disabled = false;
      if (reply) {
        if (reply.callId) app.selected = reply.callId;
        close();
        app.onState(app.state, true);
      }
    });
    return form;
  });
}

const distanceTo = (call, unit) => {
  const p = (app.state.locations || []).find((l) => l.name === call.place);
  return p && Number.isFinite(unit.x) ? Math.round(Math.hypot(p.x - unit.x, p.z - unit.z)) : null;
};

export function allocateDialog(id) {
  const call = findCall(id);
  const free = (app.state.units || []).filter((u) => !u.callId)
    .map((u) => ({ ...u, distance: distanceTo(call, u) }))
    .sort((a, b) => (a.distance ?? 1e12) - (b.distance ?? 1e12));
  dialog(`Allocate to ${id}`, (close) => (free.length ? h("div", { class: "scroll" }, h("table", {},
    h("thead", {}, h("tr", {}, ["Callsign", "Type", "Status", "Time", "Distance", ""].map((t) => h("th", {}, t)))),
    h("tbody", {}, free.map((u) => {
      const elsewhere = call.serverId && u.serverId && u.serverId !== call.serverId;
      return h("tr", {},
        h("td", {}, h("b", {}, u.callsign), h("div", { class: "hint" }, u.crew.map((m) => m.name).join(", "))),
        h("td", {}, vehicleName(u.type)), h("td", {}, statusTag(u.status, STATUSES)), h("td", {}, duration(now() - u.since)),
        h("td", {}, u.distance === null ? "—" : `${u.distance} studs`),
        h("td", {}, h("button", { class: "btn small", disabled: elsewhere || u.status === "unavailable",
          onclick: async () => { if (await send(`calls/${id}/allocate`, { callsign: u.callsign }, `${u.callsign} allocated`)) close(); } },
        elsewhere ? "Other server" : "Allocate")));
    })))) : h("p", { class: "empty" }, "No free resources. Add one on the Resources page or wait for a crew to clear.")));
}

export function noteDialog(id) {
  dialog(`Add note to ${id}`, (close) => {
    const box = h("textarea", { maxlength: 500, required: true, "aria-label": "Note" });
    return [h("p", { class: "hint" }, "Notes stay on the website and in the log. Crews do not see typed text."), box,
      h("div", { class: "row" }, h("button", { class: "btn", onclick: async () => {
        if (box.value.trim() && await send(`calls/${id}/note`, { text: box.value }, "Note added")) close();
      } }, "Add note"))];
  });
}

export function mdtDialog(id) {
  dialog(`MDT update — ${id}`, (close) => [h("p", { class: "hint" }, "These appear in the crew's MDT notes."),
    h("div", { class: "picks" }, CONTROL_NOTES.map((code) => h("button", { class: "btn grey",
      onclick: async () => { if (await send(`calls/${id}/mdt`, { code }, "Sent to MDT")) close(); } }, NOTE_CODES[code])))]);
}

export function closeDialog(id) {
  dialog(`Close call ${id}`, (close) => {
    const outcome = select("outcome", Object.entries(OUTCOMES), "treated");
    return [field("Outcome", outcome), h("p", { class: "hint" }, "Any resources still on the call are cleared."),
      h("button", { class: "btn", onclick: async () => { if (await send(`calls/${id}/close`, { outcome: outcome.value }, "Call closed")) close(); } }, "Close call")];
  });
}

export function deleteDialog(id) {
  dialog(`Delete call ${id}`, (close) => {
    const reason = h("input", { type: "text", maxlength: 200 });
    return [h("div", { class: "warning" }, h("h3", {}, "This is recorded"), "The call leaves the board. It stays in the logs with your name and reason."),
      field("Reason", reason), h("button", { class: "btn red", onclick: async () => {
        if (!reason.value.trim()) return reason.focus();
        if (await send(`calls/${id}/delete`, { reason: reason.value }, "Call deleted")) close();
      } }, "Delete call")];
  });
}

export function clearDialog(callsign) {
  dialog(`Clear ${callsign}`, (close) => {
    const outcome = select("outcome", Object.entries(OUTCOMES), "treated");
    return [field("Outcome", outcome), h("button", { class: "btn", onclick: async () => {
      if (await send(`units/${callsign}/status`, { status: "clear", outcome: outcome.value }, `${callsign} clear`)) close();
    } }, "Clear resource")];
  });
}

export function statusDialog(callsign) {
  const unit = app.state.units.find((u) => u.callsign === callsign);
  if (!unit) return;
  const next = { allocated: ["mobile", "atscene"], mobile: ["atscene"], atscene: ["conveying"], conveying: ["atdest"], atdest: [] };
  const choices = unit.callId ? next[unit.status] || [] : FREE_STATUSES.filter((s) => s !== unit.status);
  dialog(`Status for ${callsign}`, (close) => {
    const destination = select("destination", [["", "No destination"], ...hospitals().map((l) => [l.name, l.name])], hospitals()[0]?.name || "");
    return [h("p", {}, "Now: ", statusTag(unit.status, STATUSES)),
      choices.includes("conveying") ? field("Destination", destination) : null,
      h("div", { class: "picks" }, choices.map((status) => h("button", { class: "btn blue", onclick: async () => {
        if (await send(`units/${callsign}/status`, { status, destination: status === "conveying" ? destination.value : undefined }, "Status updated")) close();
      } }, STATUSES[status])),
      unit.callId ? h("button", { class: "btn", onclick: () => { close(); clearDialog(callsign); } }, "Clear…") : null)];
  });
}

/** "SMS" to crews: ready-made messages that appear on the in-game MDT. */
export function messageDialog(callsign = "") {
  if (!can("radio")) return;
  const inGame = (app.state.units || []).filter((u) => u.source === "game").map((u) => u.callsign).sort();
  dialog("SMS to crews", (close) => {
    const to = select("to", [["", "All in-game units"], ...inGame.map((c) => [c, c])], callsign);
    return [field("Send to", to),
      h("p", { class: "hint" }, inGame.length ? "Choose a ready-made message. It appears on the crew's MDT." : "No in-game crews are booked on."),
      h("div", { class: "picks" }, Object.entries(CONTROL_MESSAGES).map(([code, label]) => h("button", { class: "btn grey", disabled: !inGame.length, onclick: async () => {
        if (await send(to.value ? `units/${to.value}/message` : "broadcast", { code }, "Message sent")) close();
      } }, label.replace("Control: ", ""))))];
  });
}

export const callTitle = (id) => { const c = findCall(id); return c ? `${id} · ${complaintName(c.complaint)}` : id; };
