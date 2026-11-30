// Relay: the voice itself happens in Roblox. This page runs the radio desk around it.
import { CONTROL_MESSAGES, CREW_MESSAGES, STATUSES } from "../shared/defaults.js";
import { app, clock, h, send, statusTag, duration } from "./core.js";
import { messageDialog } from "./forms.js";

const EVENT_TEXT = { ...CONTROL_MESSAGES, ...CREW_MESSAGES, EMERGENCY: "EMERGENCY BUTTON ACTIVATED", EMERGENCY_CANCEL: "Emergency cancelled by crew" };

export default {
  id: "radio", title: "Relay radio", icon: "radio", perm: "radio", live: true,
  render() {
    const units = app.state.units || [];
    const inGame = units.filter((u) => u.source === "game");
    const waiting = inGame.filter((u) => u.emergency || u.rts)
      .sort((a, b) => (b.emergency ? 2 : b.rts.code === "PRIORITY" ? 1 : 0) - (a.emergency ? 2 : a.rts.code === "PRIORITY" ? 1 : 0));
    const channelName = (id) => app.state.settings.radioChannels.find((c) => c.id === id)?.name || id;
    return h("div", {},
      h("div", { class: "row", style: "margin-bottom:12px" }, h("h1", { style: "margin:0" }, "Relay — radio desk"), h("span", { class: "grow" }),
        h("button", { class: "btn blue", onclick: () => messageDialog() }, "Message all units")),
      h("div", { class: "inset" }, "Voice is carried inside Roblox. To talk, join the game with this account, open the radio and choose a channel — you appear as Control."),
      waiting.length ? h("section", { class: "card" }, h("header", {}, h("h2", {}, "Waiting for Control"), h("span", { class: "count" }, waiting.length)),
        h("div", { class: "scroll" }, h("table", {}, h("tbody", {}, waiting.map((u) => h("tr", {},
          h("td", {}, h("b", {}, u.callsign)),
          h("td", {}, u.emergency ? h("span", { class: "cat", style: "background:var(--red)" }, "Emergency") : h("span", { class: "risk" }, CREW_MESSAGES[u.rts.code])),
          h("td", {}, clock((u.emergency || u.rts).t)),
          h("td", {}, u.nearest || "—"),
          h("td", {}, h("div", { class: "row" },
            h("button", { class: "btn small", onclick: () => send(`units/${u.callsign}/acknowledge`, {}, "Acknowledged") }, u.emergency ? "Resolve emergency" : "Acknowledge"),
            h("button", { class: "btn grey small", onclick: () => messageDialog(u.callsign) }, "Reply"))))))))) : null,
      h("div", { class: "channels" }, app.state.settings.radioChannels.map((channel) => {
        const on = inGame.filter((u) => u.channel === channel.id);
        return h("section", { class: "card" }, h("header", {}, h("h3", {}, channel.name), h("span", { class: "count" }, on.length)),
          h("div", { class: "body" }, on.length ? on.map((u) => h("div", { class: "chanunit" }, h("b", {}, u.callsign), statusTag(u.status, STATUSES),
            h("button", { class: "btn grey small", onclick: () => messageDialog(u.callsign) }, "Call"))) : h("span", { class: "hint" }, "Nobody on this channel.")));
      })),
      h("section", { class: "card" }, h("header", {}, h("h2", {}, "Radio log")),
        app.state.radio.length ? h("div", { class: "scroll" }, h("table", {}, h("thead", {}, h("tr", {}, ["Time", "From", "To", "Message", "Operator"].map((t) => h("th", {}, t)))),
          h("tbody", {}, app.state.radio.map((e) => h("tr", {}, h("td", {}, clock(e.t)),
            h("td", {}, e.from === "control" ? "Control" : e.callsign),
            h("td", {}, e.from === "control" ? e.callsign : e.from === "voice" ? channelName(e.channel) : "Control"),
            h("td", {}, e.from === "voice" ? `Voice transmission (${duration(e.seconds * 1000)})` : EVENT_TEXT[e.code] || e.code),
            h("td", {}, e.by)))))) : h("p", { class: "empty" }, "No radio traffic yet.")));
  },
};
