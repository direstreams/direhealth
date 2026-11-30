// One JSON document holds the live state. Writes use the blob's ETag, so two people
// saving at once cannot silently overwrite each other: the loser re-reads and retries.
import { DEFAULT_SETTINGS } from "../../public/shared/defaults.js";
import { HttpError, randomId } from "./util.mjs";

export function emptyState() {
  return {
    rev: 0, day: "", seq: 0, settings: structuredClone(DEFAULT_SETTINGS),
    users: {}, calls: {}, closed: [], units: {}, servers: {}, locations: {}, codes: {},
    radio: [], processed: [], pulse: { posts: [], shifts: [] }, epcr: {},
  };
}

export async function readState(store) {
  const found = await store.getWithMetadata("state", { type: "json" });
  return found ? { state: found.data, etag: found.etag } : { state: emptyState(), etag: null };
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function transact(ctx, change) {
  for (let attempt = 0; attempt < 14; attempt++) {
    const { state, etag } = await readState(ctx.store);
    const logs = [];
    const log = (actor, action, detail = "") =>
      logs.push({ t: Date.now(), by: actor ? { id: actor.id, name: actor.name } : { id: "0", name: "System" }, action, detail });
    const result = await change(state, log);
    state.rev += 1;
    const written = await ctx.store.setJSON("state", state, etag ? { onlyIfMatch: etag } : { onlyIfNew: true });
    if (written.modified) {
      // Each log batch gets its own key, so logging never collides.
      if (logs.length) {
        const day = new Date().toISOString().slice(0, 10);
        await ctx.store.setJSON(`log/${day}/${Date.now()}-${randomId(5)}`, logs);
      }
      return { result, state };
    }
    await pause(15 + Math.random() * 40 * (attempt + 1));
  }
  throw new HttpError(503, "The system is busy. Please try again.");
}

export async function writeLog(ctx, actor, action, detail = "") {
  const day = new Date().toISOString().slice(0, 10);
  await ctx.store.setJSON(`log/${day}/${Date.now()}-${randomId(5)}`,
    [{ t: Date.now(), by: actor ? { id: actor.id, name: actor.name } : { id: "0", name: "System" }, action, detail }]);
}
