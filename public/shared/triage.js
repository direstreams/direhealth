// Category and MDT notes from the call taker's answers. For roleplay only.
import { CORE_QUESTIONS } from "./defaults.js";

export function questionsFor(complaint) {
  if (!complaint) return [...CORE_QUESTIONS];
  const own = (complaint.questions || []).map((item) => ({ ...item, id: complaint.id + "." + item.id }));
  return [...CORE_QUESTIONS, ...own];
}

export function triage(complaint, answers = {}) {
  let category = complaint ? complaint.cat : 3;
  const notes = [];
  for (const question of questionsFor(complaint)) {
    const answer = Object.hasOwn(answers, question.id) ? answers[question.id] : undefined;
    for (const rule of question.rules) {
      if (rule.when.includes(answer)) {
        category = Math.min(category, rule.to);
        if (!notes.includes(rule.note)) notes.push(rule.note);
      }
    }
  }
  return { category, notes };
}

export function advice(category, notes) {
  const lines = [];
  if (notes.includes("NOT_BREATHING") || notes.includes("BREATHING_UNSURE")) {
    lines.push("Ask the caller to check the airway and start CPR if the patient is not breathing normally.",
      "Ask for a defibrillator to be fetched.");
  }
  if (notes.includes("FITTING_NOW")) lines.push("Move objects away. Do not restrain. Nothing in the mouth.");
  if (notes.includes("HEAVY_BLEEDING")) lines.push("Press firmly on the wound with a clean cloth.");
  if (notes.includes("AIRWAY_SWELLING")) lines.push("Use an adrenaline pen now if they carry one.");
  if (category === 1) lines.push("Stay on the line and keep the caller calm.");
  else lines.push("Tell the caller to ring back at once if anything gets worse.");
  return lines;
}
