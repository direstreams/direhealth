// CAD customisation and accounts.
import { NOTE_CODES } from "../shared/defaults.js";
import { app, avatar, can, dialog, field, h, select, send, dateTime } from "./core.js";

const ROLES = [["pending", "Waiting for approval"], ["crew", "Crew"], ["calltaker", "Call taker"], ["dispatcher", "Dispatcher"], ["manager", "Manager"], ["blocked", "Blocked"]];
let tab = "accounts";

const slugify = (label, taken) => {
  const base = label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^[^a-z]+|_+$/g, "").slice(0, 20) || "item";
  let out = base, n = 2;
  while (taken.includes(out)) out = base + "_" + n++;
  return out;
};

/** A small editable table. Rows are edited in place; "save" receives the new list. */
function listEditor(title, columns, rows, save, { fixed = false, blank, hint } = {}) {
  const data = structuredClone(rows);
  const body = h("tbody", {});
  const draw = () => body.replaceChildren(...data.map((row, i) => h("tr", { class: "editrow" }, columns.map((col) => {
    let control;
    if (col.type === "check") control = h("input", { type: "checkbox", "aria-label": col.label, checked: row[col.key], onchange: (e) => (row[col.key] = e.target.checked) });
    else if (col.type === "select") control = select(col.key, col.options(), row[col.key], { "aria-label": col.label, onchange: (e) => (row[col.key] = col.number ? Number(e.target.value) : e.target.value) });
    else if (col.type === "fixed") control = h("b", {}, row[col.key]);
    else if (col.type === "button") control = h("button", { class: "btn grey small", type: "button", onclick: () => col.run(row, draw) }, col.text(row));
    else control = h("input", { type: col.type || "text", "aria-label": col.label, value: row[col.key] ?? "", maxlength: col.max, oninput: (e) => (row[col.key] = e.target.value) });
    return h("td", {}, control);
  }), fixed ? null : h("td", {}, h("button", { class: "x", type: "button", "aria-label": "Remove row", onclick: () => { data.splice(i, 1); draw(); } }, "×")))));
  draw();
  return h("section", { class: "card" }, h("header", {}, h("h2", {}, title)), h("div", { class: "body" }, hint ? h("p", { class: "hint" }, hint) : null,
    h("div", { class: "scroll" }, h("table", {}, h("thead", {}, h("tr", {}, columns.map((c) => h("th", {}, c.label)), fixed ? null : h("th", {}))), body)),
    h("div", { class: "row", style: "margin-top:12px" }, h("button", { class: "btn", onclick: () => save(data) }, "Save"),
      fixed ? null : h("button", { class: "btn grey", onclick: () => { data.push(blank(data)); draw(); } }, "Add row"))));
}

function questionsDialog(complaint, done) {
  const rows = structuredClone(complaint.questions || []);
  dialog(`Questions — ${complaint.label || "new complaint"}`, (close) => {
    const list = h("div", {});
    const draw = () => list.replaceChildren(...rows.map((q, i) => {
      const rule = q.rules[0];
      return h("div", { class: "res" }, field("Question", h("input", { type: "text", maxlength: 120, value: q.text, oninput: (e) => (q.text = q.short = e.target.value) })),
        h("div", { class: "grid3" },
          field("If the answer is", select("when", [["yes", "Yes"], ["no", "No"], ["unsure", "Not sure"]], rule.when[0], { onchange: (e) => (rule.when = [e.target.value]) })),
          field("Raise to", select("to", app.state.settings.categories.map((c) => [String(c.id), c.name]), String(rule.to), { onchange: (e) => (rule.to = Number(e.target.value)) })),
          field("MDT note", select("note", Object.entries(NOTE_CODES), rule.note, { onchange: (e) => (rule.note = e.target.value) }))),
        h("button", { class: "btn grey small", onclick: () => { rows.splice(i, 1); draw(); } }, "Remove question"));
    }));
    draw();
    return [list, h("div", { class: "row" }, h("button", { class: "btn grey", onclick: () => {
      if (rows.length >= 6) return;
      rows.push({ id: slugify("q", rows.map((r) => r.id)), text: "", short: "", rules: [{ when: ["yes"], to: 2, note: "WORSENING" }] });
      draw();
    } }, "Add question"), h("button", { class: "btn", onclick: () => { done(rows); close(); } }, "Done"))];
  });
}

export default {
  id: "settings", title: "Settings", icon: "cog", perm: "settings", live: false,
  mount(root) { this.root = root; this.draw(); },
  update() {
    // accounts is the only page that follows live changes
    if (tab === "accounts" && this.root && !this.root.contains(document.activeElement?.closest?.("select"))) this.draw();
  },
  draw() {
    const s = app.state.settings;
    const save = async (body) => { if (await send("settings", body, "Settings saved")) this.draw(); };
    const catOptions = () => s.categories.map((c) => [c.id, c.name]);
    const pages = {
      accounts: () => {
        const users = [...(app.state.users || [])].sort((a, b) => Number(b.role === "pending") - Number(a.role === "pending") || a.name.localeCompare(b.name));
        const used = users.filter((u) => u.role === "dispatcher").length;
        return h("section", { class: "card" }, h("header", {}, h("h2", {}, "Accounts"), h("span", { class: "count" }, users.length), h("span", { class: "grow" }),
          h("span", {}, `Dispatcher accounts: ${used} of ${s.dispatcherSeats || "unlimited"}`)),
          h("div", { class: "scroll" }, h("table", {}, h("thead", {}, h("tr", {}, ["Roblox account", "Role", "Desk", "Last sign-in"].map((t) => h("th", {}, t)))),
            h("tbody", {}, users.map((u) => {
              const fixed = u.role === "owner" || u.id === app.state.me.id || (u.role === "manager" && app.state.me.role !== "owner");
              const roles = ROLES.filter(([r]) => r !== "manager" || app.state.me.role === "owner" || u.role === "manager");
              const change = async (body) => { await send(`users/${u.id}`, body, "Account updated"); document.activeElement?.blur(); this.draw(); };
              return h("tr", {}, h("td", {}, h("div", { class: "row", style: "flex-wrap:nowrap" }, avatar(u), h("div", {}, h("b", {}, u.name), h("div", { class: "hint" }, "User ID " + u.id)))),
                h("td", {}, fixed ? (u.role === "owner" ? "Owner (set in Netlify)" : ROLES.find(([r]) => r === u.role)?.[1]) : select("role", roles, u.role, { "aria-label": "Role for " + u.name, onchange: (e) => change({ role: e.target.value }) })),
                h("td", {}, fixed ? u.desk || "—" : select("desk", [["", "—"], ...s.desks.map((d) => [d, d])], u.desk, { "aria-label": "Desk for " + u.name, onchange: (e) => change({ desk: e.target.value }) })),
                h("td", {}, dateTime(u.lastLogin)));
            })))));
      },
      service: () => {
        const name = h("input", { type: "text", maxlength: 60, value: s.trustName });
        const seats = h("input", { type: "number", min: 0, max: 500, value: s.dispatcherSeats });
        const auto = h("input", { type: "checkbox", checked: s.autoAllocate }), divert = h("input", { type: "checkbox", checked: s.divert }), sounds = h("input", { type: "checkbox", checked: s.sounds });
        const cats = s.categories.map((c) => ({ id: c.id, box: h("input", { type: "checkbox", checked: s.autoCategories.includes(c.id) }), name: c.name }));
        const check = (box, label) => h("label", { class: "check" }, box, label);
        return h("section", { class: "card" }, h("header", {}, h("h2", {}, "Your service")), h("div", { class: "body" },
          h("div", { class: "grid2" }, field("Trust / service name", name), field("Dispatcher account limit", seats, "0 means unlimited")),
          h("h3", {}, "Auto allocation"), check(auto, "Automatically send the nearest free resource"),
          h("div", { class: "row" }, cats.map((c) => check(c.box, c.name))),
          check(divert, "If nothing is free, divert a resource that is still travelling to a Cat 3 or 4 call"),
          h("p", { class: "hint" }, "Vehicle types that can be auto allocated are ticked on the Lists tab."), check(sounds, "Alert sounds on the website"),
          h("button", { class: "btn", onclick: () => save({ trustName: name.value, dispatcherSeats: Number(seats.value), autoAllocate: auto.checked, divert: divert.checked, sounds: sounds.checked,
            autoCategories: cats.filter((c) => c.box.checked).map((c) => c.id) }) }, "Save")));
      },
      categories: () => listEditor("Categories and response targets", [
        { key: "id", label: "Level", type: "fixed" }, { key: "name", label: "Short name", max: 16 }, { key: "label", label: "Description", max: 40 },
        { key: "colour", label: "Colour", type: "color" }, { key: "target", label: "Target (minutes)", type: "number" }], s.categories, (categories) => save({ categories }), { fixed: true }),
      complaints: () => listEditor("Complaints and triage questions", [
        { key: "label", label: "Complaint", max: 60 }, { key: "cat", label: "Starting category", type: "select", number: true, options: catOptions },
        { key: "questions", label: "Questions", type: "button", text: (r) => `Edit (${(r.questions || []).length})`, run: (r, redrawRows) => questionsDialog(r, (q) => { r.questions = q; redrawRows(); }) }],
      s.complaints, (list) => { const taken = list.map((c) => c.id).filter(Boolean); save({ complaints: list.map((c) => { if (!c.id) { c.id = slugify(c.label, taken); taken.push(c.id); } return c; }) }); },
      { blank: () => ({ id: "", label: "", cat: 3, questions: [] }), hint: "Press Save after editing questions." }),
      lists: () => {
        const withId = (list) => { const taken = list.map((x) => x.id).filter(Boolean); return list.map((x) => { if (!x.id) { x.id = slugify(x.label || x.name, taken); taken.push(x.id); } return x; }); };
        return h("div", {},
          listEditor("Desks", [{ key: "name", label: "Desk name", max: 12 }], s.desks.map((name) => ({ name })), (l) => save({ desks: l.map((d) => d.name.toUpperCase()) }), { blank: () => ({ name: "" }) }),
          listEditor("Risk markers", [{ key: "label", label: "Marker", max: 40 }], s.risks, (l) => save({ risks: withId(l) }), { blank: () => ({ id: "", label: "" }), hint: "Keep “No risk marker”." }),
          listEditor("Vehicle types", [{ key: "label", label: "Type", max: 40 }, { key: "auto", label: "Auto allocate", type: "check" }], s.vehicleTypes, (l) => save({ vehicleTypes: withId(l) }), { blank: () => ({ id: "", label: "", auto: false }) }),
          listEditor("Callsigns", [{ key: "id", label: "Callsign", max: 8 }, { key: "type", label: "Vehicle type", type: "select", options: () => s.vehicleTypes.map((v) => [v.id, v.label]) }], s.callsigns, (l) => save({ callsigns: l }), { blank: () => ({ id: "", type: s.vehicleTypes[0].id }) }),
          listEditor("Radio channels", [{ key: "name", label: "Channel", max: 24 }], s.radioChannels, (l) => save({ radioChannels: withId(l) }), { blank: () => ({ id: "", name: "" }) }));
      },
      game: () => h("section", { class: "card" }, h("header", {}, h("h2", {}, "Connect your Roblox game")), h("div", { class: "body" },
        h("ol", {}, h("li", {}, "Download the game config below."), h("li", {}, "In Roblox Studio open ServerScriptService › DireHealthServer › Config and replace everything with the downloaded text."),
          h("li", {}, "Add your game key (the same value as GAME_API_KEY in Netlify)."), h("li", {}, "Publish the game.")),
        h("p", {}, "Do this again whenever you change categories, complaints, callsigns or channels, so the game uses the same words."),
        h("a", { class: "btn", href: "/api/export", download: "Config.lua" }, "Export game config"),
        h("p", { class: "hint" }, `Game servers connected right now: ${app.state.servers || 0}. Map locations received: ${(app.state.locations || []).length}.`))),
    };
    this.root.replaceChildren(h("h1", {}, "Settings"), h("div", { class: "tabs" }, [["accounts", "Accounts"], ["service", "Service"], ["categories", "Categories"], ["complaints", "Complaints"], ["lists", "Lists"], ["game", "Roblox game"]]
      .map(([id, label]) => h("button", { "aria-pressed": String(tab === id), onclick: () => { tab = id; this.draw(); } }, label))), pages[tab]());
  },
};
