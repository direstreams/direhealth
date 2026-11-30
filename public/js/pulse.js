// ePulse: the staff hub.
import { app, avatar, can, category, dateTime, dialog, duration, field, h, send } from "./core.js";

let tab = "notices";
const ROLE_NAMES = { owner: "Owner", manager: "Manager", dispatcher: "Dispatcher", calltaker: "Call taker", crew: "Crew" };

function postDialog() {
  dialog("New notice", (close) => {
    const title = h("input", { type: "text", maxlength: 100 }), body = h("textarea", { maxlength: 1500 });
    return [field("Title", title), field("Message", body), h("button", { class: "btn", onclick: async () => { if (await send("pulse/post", { title: title.value, body: body.value }, "Posted")) close(); } }, "Post notice")];
  });
}
function shiftDialog() {
  dialog("New shift", (close) => {
    const title = h("input", { type: "text", maxlength: 80, value: "Evening cover" });
    const start = h("input", { type: "datetime-local" });
    const hours = h("input", { type: "number", min: 1, max: 24, value: 2 }), slots = h("input", { type: "number", min: 1, max: 40, value: 6 });
    return [field("Shift name", title), field("Starts (your local time)", start), h("div", { class: "grid2" }, field("Length in hours", hours), field("Places", slots)),
      h("button", { class: "btn", onclick: async () => {
        if (!start.value) return start.focus();
        if (await send("pulse/shift", { title: title.value, start: new Date(start.value).toISOString(), hours: hours.value, slots: slots.value }, "Shift added")) close();
      } }, "Add shift")];
  });
}

function performance() {
  const calls = [...(app.state.calls || []), ...(app.state.closed || [])].filter((c) => !c.deleted);
  const rows = app.state.settings.categories.map((cat) => {
    const mine = calls.filter((c) => c.category === cat.id);
    const times = mine.map((c) => Math.min(...Object.values(c.times).map((t) => t.atscene || Infinity)) - c.created).filter(Number.isFinite);
    const average = times.length ? times.reduce((a, b) => a + b, 0) / times.length : null;
    const within = times.length ? Math.round((100 * times.filter((t) => t <= cat.target * 60000).length) / times.length) : null;
    return h("tr", {}, h("td", {}, h("span", { class: "cat", style: "background:" + category(cat.id).colour }, cat.name)), h("td", {}, mine.length), h("td", {}, times.length),
      h("td", {}, average === null ? "—" : duration(average)), h("td", {}, cat.target + " min"), h("td", {}, within === null ? "—" : within + "%"));
  });
  return h("section", { class: "card" }, h("header", {}, h("h2", {}, "Response performance"), h("span", { class: "hint" }, "Open and recently closed calls")),
    h("div", { class: "scroll" }, h("table", {}, h("thead", {}, h("tr", {}, ["Category", "Calls", "Reached", "Average response", "Target", "Within target"].map((t) => h("th", {}, t)))), h("tbody", {}, rows))));
}

export default {
  id: "pulse", title: "ePulse", icon: "people", perm: "pulse", live: true,
  render(redraw) {
    const { pulse, staff, me } = app.state;
    const manage = can("pulse.manage");
    const upcoming = pulse.shifts.filter((s) => s.start + s.hours * 3600e3 > Date.now());
    const mine = upcoming.filter((s) => s.booked.some((b) => b.id === me.id));
    const views = {
      notices: () => h("div", {}, manage ? h("p", {}, h("button", { class: "btn", onclick: postDialog }, "New notice")) : null,
        pulse.posts.length ? pulse.posts.map((p) => h("article", { class: "card" }, h("header", {}, h("h2", {}, p.title), h("span", { class: "grow" }),
          h("span", { class: "hint" }, `${p.by} · ${dateTime(p.t)}`), manage ? h("button", { class: "btn grey small", onclick: () => send("pulse/unpost", { id: p.id }, "Removed") }, "Remove") : null),
          h("div", { class: "body", style: "white-space:pre-wrap" }, p.body))) : h("section", { class: "card" }, h("p", { class: "empty" }, "No notices."))),
      rota: () => h("div", {}, manage ? h("p", {}, h("button", { class: "btn", onclick: shiftDialog }, "New shift")) : null,
        h("section", { class: "card" }, upcoming.length ? h("div", { class: "scroll" }, h("table", {}, h("thead", {}, h("tr", {}, ["Shift", "Starts", "Length", "Places", "Booked", ""].map((t) => h("th", {}, t)))),
          h("tbody", {}, upcoming.map((s) => {
            const booked = s.booked.some((b) => b.id === me.id), full = s.booked.length >= s.slots;
            return h("tr", {}, h("td", {}, h("b", {}, s.title)), h("td", {}, dateTime(s.start)), h("td", {}, s.hours + " h"), h("td", {}, `${s.booked.length} / ${s.slots}`),
              h("td", {}, s.booked.map((b) => b.name).join(", ") || "—"),
              h("td", {}, h("div", { class: "row" }, booked ? h("button", { class: "btn amber small", onclick: () => send("pulse/unbook", { id: s.id }, "Cancelled") }, "Cancel")
                : h("button", { class: "btn small", disabled: full, onclick: () => send("pulse/book", { id: s.id }, "Booked") }, full ? "Full" : "Book"),
              manage ? h("button", { class: "btn grey small", onclick: () => send("pulse/unshift", { id: s.id }, "Shift removed") }, "Delete") : null)));
          })))) : h("p", { class: "empty" }, "No upcoming shifts."))),
      staff: () => h("section", { class: "card" }, h("div", { class: "scroll" }, h("table", {}, h("thead", {}, h("tr", {}, ["Name", "Role", "Desk", "On duty"].map((t) => h("th", {}, t)))),
        h("tbody", {}, [...staff].sort((a, b) => a.name.localeCompare(b.name)).map((s) => {
          const unit = (app.state.units || []).find((u) => u.crew.some((c) => c.id === s.id));
          return h("tr", {}, h("td", {}, h("div", { class: "row", style: "flex-wrap:nowrap" }, avatar(s), h("div", {}, h("b", {}, s.display || s.name), h("div", { class: "hint" }, "@" + s.name)))),
            h("td", {}, ROLE_NAMES[s.role]), h("td", {}, s.desk || "—"), h("td", {}, unit ? h("span", { class: "tag s-available" }, unit.callsign) : "—"));
        }))))),
      performance,
    };
    return h("div", {}, h("div", { class: "row", style: "margin-bottom:12px" }, h("h1", { style: "margin:0" }, "ePulse"), h("span", { class: "hint" }, "Staff hub")),
      h("div", { class: "stats" }, [[staff.length, "Staff accounts"], [mine.length, "Your booked shifts"], [mine.length ? dateTime(mine[0].start) : "—", "Your next shift"], [(app.state.epcr || []).filter((r) => r.author === me.name).length, "Your patient records"]]
        .map(([v, l]) => h("div", { class: "stat" }, h("b", { style: typeof v === "string" ? "font-size:19px;line-height:1.6" : "" }, v), h("span", {}, l)))),
      h("div", { class: "tabs" }, [["notices", "Noticeboard"], ["rota", "Shifts"], ["staff", "Staff directory"], ["performance", "Performance"]].map(([id, label]) =>
        h("button", { "aria-pressed": String(tab === id), onclick: () => { tab = id; redraw(); } }, label))),
      views[tab]());
  },
};
