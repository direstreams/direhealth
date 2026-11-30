import { STATUSES } from "../shared/defaults.js";
import { app, avatar, can, dialog, field, h, icon, select, send, statusTag, timer, vehicleName } from "./core.js";
import { messageDialog, statusDialog } from "./forms.js";
import { liveMap } from "./map.js";

function addDialog() {
  const free = app.state.settings.callsigns.filter((c) => !app.state.units.some((u) => u.callsign === c.id));
  dialog("Add a resource", (close) => {
    const pick = select("callsign", free.map((c) => [c.id, `${c.id} — ${vehicleName(c.type)}`]), free[0]?.id);
    return [h("p", { class: "hint" }, "In-game crews book on from their MDT. Add one here for a resource run from the website. An in-game crew using the same callsign takes it over."),
      field("Callsign", pick), h("button", { class: "btn", disabled: !free.length, onclick: async () => { if (await send("units", { callsign: pick.value }, "Resource added")) close(); } }, "Add")];
  });
}
function deskDialog(unit) {
  dialog(`Desk for ${unit.callsign}`, (close) => h("div", { class: "picks" }, [["", "No desk"], ...app.state.settings.desks.map((d) => [d, d])].map(([value, label]) =>
    h("button", { class: "btn grey", onclick: async () => { if (await send(`units/${unit.callsign}/desk`, { desk: value }, "Desk set")) close(); } }, label))));
}

export default {
  id: "units", title: "Resources", icon: "ambulance", perm: "board", live: true,
  render() {
    const units = [...(app.state.units || [])].sort((a, b) => a.callsign.localeCompare(b.callsign));
    const manage = can("units");
    const counts = {};
    for (const u of units) counts[u.status] = (counts[u.status] || 0) + 1;
    return h("div", {},
      h("div", { class: "row", style: "margin-bottom:14px" }, h("h1", { style: "margin:0" }, "Resource management"), h("span", { class: "grow" }),
        Object.entries(counts).map(([s, n]) => statusTag(s, { [s]: `${STATUSES[s]} ${n}` })),
        manage ? h("button", { class: "btn", onclick: addDialog }, icon("plus"), "Add resource") : null),
      h("section", { class: "card" }, units.length ? h("div", { class: "scroll" }, h("table", {},
        h("thead", {}, h("tr", {}, ["Callsign", "Type", "Crew", "Status", "For", "Call", "Nearest", "Desk", ""].map((t) => h("th", {}, t)))),
        h("tbody", {}, units.map((u) => h("tr", {},
          h("td", {}, h("b", {}, u.callsign), h("div", { class: "hint" }, u.source === "game" ? "In game" : "Website")),
          h("td", {}, vehicleName(u.type)),
          h("td", {}, u.crew.length ? u.crew.map((m) => {
            const staff = app.state.staff.find((s) => s.id === m.id);
            return h("div", { class: "row", style: "gap:6px;flex-wrap:nowrap" }, avatar({ name: m.name, picture: staff?.picture }), m.name);
          }) : "—"),
          h("td", {}, statusTag(u.status, STATUSES), u.emergency ? h("div", {}, h("span", { class: "tag s-waiting" }, "Emergency")) : null),
          h("td", {}, timer(u.since)),
          h("td", {}, u.callId ? h("button", { class: "btn grey small", onclick: () => { app.selected = u.callId; location.hash = "dispatch"; } }, u.callId) : "—"),
          h("td", {}, u.nearest || "—"),
          h("td", {}, manage ? h("button", { class: "btn grey small", onclick: () => deskDialog(u) }, u.desk || "Set") : u.desk || "—"),
          h("td", {}, manage ? h("div", { class: "row", style: "gap:6px" },
            h("button", { class: "btn blue small", onclick: () => statusDialog(u.callsign) }, "Status"),
            u.source === "game" && can("radio") ? h("button", { class: "btn grey small", onclick: () => messageDialog(u.callsign) }, "Message") : null,
            u.source === "web" ? h("button", { class: "btn grey small", onclick: () => send(`units/${u.callsign}/remove`, {}, "Booked off") }, "Book off") : null) : null))))))
        : h("p", { class: "empty" }, "No resources are booked on.")),
      h("section", { class: "card" }, h("header", {}, h("h2", {}, "Live map")), liveMap()));
  },
};
