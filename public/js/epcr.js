// Electronic patient care records (beta).
import { OUTCOMES } from "../shared/defaults.js";
import { newsScore } from "../shared/news.js";
import { api, app, complaintName, dateTime, fill, h, field, hospitals, now, select, send, toast, locationOf } from "./core.js";

const VITALS = [["rr", "Resp rate"], ["spo2", "SpO₂ %"], ["sbp", "Sys BP"], ["dbp", "Dia BP"], ["hr", "Pulse"], ["temp", "Temp °C"], ["gcs", "GCS"], ["glucose", "Glucose"], ["pain", "Pain /10"]];

export default {
  id: "epcr", title: "ePCR", icon: "record", perm: "epcr", live: false, badge: "Beta",
  current: "",
  mount(root) {
    this.list = h("section", { class: "card noprint" });
    this.editor = h("div", {});
    root.replaceChildren(h("div", { class: "row", style: "margin-bottom:12px" }, h("h1", { style: "margin:0" }, "Patient care records"),
      h("span", { class: "tag s-mobile" }, "Beta — in development"), h("span", { class: "grow" }),
      h("button", { class: "btn", onclick: () => this.edit(null) }, "New record")),
      h("div", { class: "records" }, this.list, this.editor));
    this.current = "";
    this.update();
    this.editor.replaceChildren(h("section", { class: "card" }, h("p", { class: "empty" }, "Choose a record, or start a new one. Use made-up details only.")));
  },
  update() {
    if (!this.list) return;
    const records = app.state.epcr || [];
    this.list.replaceChildren(h("header", {}, h("h3", {}, "Records"), h("span", { class: "count" }, records.length)),
      ...(records.length ? records.map((r) => h("button", { class: "record-item", "aria-current": String(r.id === this.current), onclick: () => this.open(r.id) },
        h("b", {}, r.patient || "Unnamed patient"), h("br"),
        h("span", { class: "hint" }, [r.callId, r.callsign, dateTime(r.updated), r.signed ? "Signed" : "Draft"].filter(Boolean).join(" · "))))
        : [h("p", { class: "empty" }, "No records yet.")]));
  },
  async open(id) {
    try {
      const record = await api("epcr/" + id);
      this.edit(record);
    } catch (error) { toast("red", "Could not open", error.message); }
  },
  edit(record) {
    this.current = record?.id || "";
    this.update();
    const d = record?.data || {};
    const locked = Boolean(record?.signed);
    const obs = (d.obs || []).map((o) => ({ ...o }));
    const inputs = {};
    const text = (name, max, value) => (inputs[name] = h("input", { type: "text", maxlength: max, value: value ?? d[name] ?? "", disabled: locked }));
    const area = (name, max) => (inputs[name] = h("textarea", { maxlength: max, value: d[name] || "", disabled: locked }));
    const calls = [...(app.state.calls || []), ...(app.state.closed || [])].filter((c) => !c.deleted);
    const callPick = select("callId", [["", "Not linked to a call"], ...calls.map((c) => [c.id, `${c.id} · ${complaintName(c.complaint)} · ${locationOf(c)}`])], "", {
      onchange: (e) => {
        const c = calls.find((x) => x.id === e.target.value);
        if (!c) return;
        if (!inputs.complaint.value) inputs.complaint.value = complaintName(c.complaint);
        if (!inputs.patient.value) inputs.patient.value = c.patient;
      } });
    const obsBody = h("tbody", {});
    const drawObs = () => obsBody.replaceChildren(...obs.map((o, index) => {
      const badge = h("span", { class: "news" });
      const rate = () => {
        const n = newsScore(o);
        badge.textContent = n ?? "—";
        badge.className = "news" + (n === null ? "" : n >= 7 ? " high" : n >= 5 ? " mid" : " low");
      };
      rate();
      return h("tr", {}, h("td", {}, new Date(o.t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })),
        VITALS.map(([key, label]) => h("td", {}, h("input", { type: "number", step: "any", min: 0, max: 400, "aria-label": label, value: o[key] ?? "", disabled: locked,
          oninput: (e) => { o[key] = e.target.value === "" ? "" : Number(e.target.value); rate(); } }))),
        h("td", {}, h("input", { type: "checkbox", "aria-label": "On oxygen", checked: o.oxygen, disabled: locked, onchange: (e) => { o.oxygen = e.target.checked; rate(); } })),
        h("td", {}, badge),
        h("td", {}, locked ? null : h("button", { class: "x", "aria-label": "Remove observations", onclick: () => { obs.splice(index, 1); drawObs(); } }, "×")));
    }));
    drawObs();
    inputs.destination = select("destination", [["", "—"], ...[...new Set([...hospitals().map((l) => l.name), d.destination].filter(Boolean))].map((n) => [n, n])], d.destination || "", { disabled: locked });
    inputs.outcome = select("outcome", [["", "—"], ...Object.entries(OUTCOMES)], d.outcome || "", { disabled: locked });
    inputs.sex = select("sex", [["", "—"], ["Female", "Female"], ["Male", "Male"], ["Other", "Other / not stated"]], d.sex || "", { disabled: locked });
    const card = (title, ...body) => h("section", { class: "card" }, h("header", {}, h("h3", {}, title)), h("div", { class: "body" }, body));
    const save = async (sign) => {
      const values = Object.fromEntries(Object.entries(inputs).map(([k, el]) => [k, el.value]));
      const reply = await send("epcr", { id: record?.id, callId: record ? undefined : callPick.value, ...values, obs, sign }, sign ? "Record signed" : "Record saved");
      if (reply) { this.update(); this.open(reply.id); }
    };
    fill(this.editor,
      locked ? h("div", { class: "inset" }, `Signed and locked by ${record.signed.by}, ${dateTime(record.signed.t)}.`) : null,
      card("Patient",
        record ? h("p", {}, h("b", {}, "Call: "), record.callId || "Not linked", "   ", h("b", {}, "Resource: "), record.callsign || "—", "   ", h("b", {}, "Author: "), record.author)
          : field("Incident", callPick),
        h("div", { class: "grid3" }, field("Name", text("patient", 80)), field("Age", text("age", 10)), field("Sex", inputs.sex)),
        field("Presenting complaint", text("complaint", 200))),
      card("History", field("History of presenting complaint and past history", area("history", 2000)),
        h("div", { class: "grid2" }, field("Allergies", text("allergies", 300)), field("Medication", text("medications", 300)))),
      card("Observations", h("div", { class: "scroll obs" }, h("table", {}, h("thead", {}, h("tr", {}, ["Time", ...VITALS.map((v) => v[1]), "O₂", "NEWS2", ""].map((t) => h("th", {}, t)))), obsBody)),
        locked ? null : h("button", { class: "btn grey small", style: "margin-top:10px", onclick: () => { obs.push({ t: now(), oxygen: false }); drawObs(); } }, "Add observation set"),
        h("p", { class: "hint" }, "Early warning score for roleplay. GCS below 15 counts as altered consciousness.")),
      card("Assessment and treatment", field("Examination", area("examination", 2000)), field("Treatment given", area("treatment", 2000))),
      card("Outcome", h("div", { class: "grid2" }, field("Outcome", inputs.outcome), field("Destination", inputs.destination)), field("Handover notes", area("handover", 1000)),
        h("div", { class: "row" }, locked ? null : [h("button", { class: "btn", onclick: () => save(false) }, "Save draft"),
          h("button", { class: "btn blue", onclick: () => { if (confirm("Sign this record? It cannot be changed afterwards.")) save(true); } }, "Sign and lock")],
        record ? h("button", { class: "btn grey", onclick: () => window.print() }, "Print") : null)));
  },
};
