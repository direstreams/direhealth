// Live map built from the positions the game server reports.
import { app, category, h, svg } from "./core.js";

const COLOURS = { station: "#768692", available: "#007f3b", allocated: "#005eb8", mobile: "#b8860b", atscene: "#e8710a",
  conveying: "#6b2fb3", atdest: "#00857d", break: "#ae2573", unavailable: "#4c6272" };

export function liveMap(highlight) {
  const places = app.state.locations || [];
  if (!places.length) {
    return h("p", { class: "empty" }, "The map appears once a game server connects. It uses the parts in your DireHealthLocations folder.");
  }
  const units = (app.state.units || []).filter((u) => Number.isFinite(u.x));
  const points = [...places, ...units];
  const minX = Math.min(...points.map((p) => p.x)), maxX = Math.max(...points.map((p) => p.x));
  const minZ = Math.min(...points.map((p) => p.z)), maxZ = Math.max(...points.map((p) => p.z));
  const W = 800, H = 500, pad = 50;
  const scale = Math.min((W - pad * 2) / Math.max(maxX - minX, 1), (H - pad * 2) / Math.max(maxZ - minZ, 1));
  const sx = (x) => W / 2 + (x - (minX + maxX) / 2) * scale;
  const sy = (z) => H / 2 + (z - (minZ + maxZ) / 2) * scale;
  const root = svg("svg", { class: "map", viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "Live resource map" });
  for (let x = 0; x <= W; x += 50) root.append(svg("line", { x1: x, y1: 0, x2: x, y2: H, stroke: "#d3dde1" }));
  for (let y = 0; y <= H; y += 50) root.append(svg("line", { x1: 0, y1: y, x2: W, y2: y, stroke: "#d3dde1" }));
  for (const p of places) {
    const x = sx(p.x), y = sy(p.z);
    if (p.hospital) {
      root.append(svg("rect", { x: x - 9, y: y - 9, width: 18, height: 18, rx: 3, fill: "#005eb8" }),
        svg("text", { x, y: y + 4, "text-anchor": "middle", style: "fill:#fff;stroke:none" }, "H"));
    } else root.append(svg("circle", { cx: x, cy: y, r: 3, class: "place" }));
    root.append(svg("text", { x, y: y + 22, "text-anchor": "middle", class: "place" }, p.name));
  }
  for (const call of app.state.calls || []) {
    const p = places.find((l) => l.name === call.place);
    if (!p) continue;
    const x = sx(p.x), y = sy(p.z), colour = category(call.category).colour;
    if (call.status === "waiting" || call.id === highlight) root.append(svg("circle", { cx: x, cy: y, r: 14, fill: colour, class: "pulse" }));
    root.append(svg("path", { d: `M${x} ${y}l-9-17a10 10 0 1 1 18 0z`, fill: colour, stroke: "#fff", "stroke-width": 2 }),
      svg("text", { x, y: y - 31, "text-anchor": "middle" }, `${category(call.category).name} · ${call.id.slice(-4)}`));
  }
  // units sharing a spot are fanned out so their labels stay readable
  const used = new Map();
  for (const u of units) {
    const key = Math.round(sx(u.x) / 30) + ":" + Math.round(sy(u.z) / 30);
    const n = used.get(key) || 0;
    used.set(key, n + 1);
    const x = sx(u.x) + 12, y = sy(u.z) - 4 + n * 17;
    root.append(svg("rect", { x: x - 2, y: y - 8, width: 11, height: 11, rx: 2, fill: u.emergency ? "#d5281b" : COLOURS[u.status] || "#333", stroke: "#fff" }),
      svg("text", { x: x + 13, y: y + 2 }, u.callsign));
  }
  return root;
}
