// NEWS2-style early warning score for the patient record (roleplay).
export function newsScore(o) {
  const has = (v) => v !== "" && v !== null && v !== undefined && Number.isFinite(Number(v));
  let score = 0, counted = 0;
  const add = (v, fn) => { if (has(v)) { score += fn(Number(v)); counted++; } };
  add(o.rr, (v) => (v <= 8 ? 3 : v <= 11 ? 1 : v <= 20 ? 0 : v <= 24 ? 2 : 3));
  add(o.spo2, (v) => (v <= 91 ? 3 : v <= 93 ? 2 : v <= 95 ? 1 : 0));
  add(o.sbp, (v) => (v <= 90 ? 3 : v <= 100 ? 2 : v <= 110 ? 1 : v <= 219 ? 0 : 3));
  add(o.hr, (v) => (v <= 40 ? 3 : v <= 50 ? 1 : v <= 90 ? 0 : v <= 110 ? 1 : v <= 130 ? 2 : 3));
  add(o.temp, (v) => (v <= 35 ? 3 : v <= 36 ? 1 : v <= 38 ? 0 : v <= 39 ? 1 : 2));
  add(o.gcs, (v) => (v < 15 ? 3 : 0));
  if (o.oxygen) score += 2;
  return counted ? score : null;
}
