// The only Netlify Function: everything under /api/ comes through here.
import { getStore } from "@netlify/blobs";
import { handle } from "../lib/app.mjs";

export default async (request, context) =>
  handle(request, {
    store: getStore({ name: "direhealth", consistency: "strong" }),
    env: process.env,
    ip: context?.ip || "unknown",
  });

export const config = { path: "/api/*" };
