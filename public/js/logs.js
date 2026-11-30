import { api, h, toast } from "./core.js";

function download(name, entries) {
  // a leading quote stops spreadsheet programs treating a cell as a formula
  const cell = (v) => `"${String(v).replace(/^([=+\-@\t\r])/, "'$1").replaceAll('"', '""')}"`;
  const rows = [["time", "user", "userId", "action", "detail"], ...entries.map((e) => [new Date(e.t).toISOString(), e.by.name, e.by.id, e.action, e.detail])];
  const link = h("a", { href: URL.createObjectURL(new Blob([rows.map((r) => r.map(cell).join(",")).join("\r\n")], { type: "text/csv" })), download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export default {
  id: "logs", title: "Logs", icon: "logs", perm: "logs", live: false,
  mount(root) {
    let entries = [];
    const day = h("input", { type: "date", style: "width:auto", "aria-label": "Date (UTC)", value: new Date().toISOString().slice(0, 10) });
    const search = h("input", { type: "search", style: "width:260px", maxlength: 60, placeholder: "Search name, action, CAD no.", "aria-label": "Search" });
    const results = h("section", { class: "card" });
    const load = async () => {
      results.replaceChildren(h("p", { class: "empty" }, "Loading…"));
      try {
        const reply = await api(`logs?day=${encodeURIComponent(day.value)}&q=${encodeURIComponent(search.value)}`);
        entries = reply.entries;
        results.replaceChildren(h("header", {}, h("h3", {}, reply.day), h("span", { class: "count" }, `${entries.length} entries`), reply.more ? h("span", { class: "hint" }, "Newest shown — search to narrow down") : null),
          entries.length ? h("div", { class: "scroll" }, h("table", {}, h("thead", {}, h("tr", {}, ["Time", "User", "Action", "Detail"].map((t) => h("th", {}, t)))),
            h("tbody", {}, entries.map((e) => h("tr", {}, h("td", {}, new Date(e.t).toLocaleTimeString("en-GB")), h("td", {}, e.by.name, h("div", { class: "hint" }, e.by.id === "0" ? "automatic" : e.by.id)),
              h("td", {}, h("span", { class: "tag" }, e.action)), h("td", {}, e.detail))))))
            : h("p", { class: "empty" }, "Nothing logged that day."));
      } catch (error) { results.replaceChildren(h("p", { class: "empty" }, "Logs could not be loaded.")); toast("red", "Logs", error.message); }
    };
    root.replaceChildren(h("h1", {}, "Logging trail"),
      h("form", { class: "row", style: "margin-bottom:14px", onsubmit: (e) => { e.preventDefault(); load(); } }, day, search,
        h("button", { class: "btn blue", type: "submit" }, "Show"), h("button", { class: "btn grey", type: "button", onclick: () => download(`direhealth-log-${day.value}.csv`, entries) }, "Download CSV")),
      results);
    load();
  },
};
