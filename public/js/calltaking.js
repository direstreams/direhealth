// EMA call taking: a scripted set of questions that sets the category. Roleplay only.
import { advice, questionsFor, triage } from "../shared/triage.js";
import { app, can, category, field, fill, formValues, h, send, select, settings, timer, now } from "./core.js";
import { placeOptions } from "./forms.js";

export default {
  id: "take", title: "Call taking", icon: "phone", perm: "take", live: false,
  mount(root) {
    const started = now();
    const answers = {};
    let complaintId = "";
    const outcome = h("div", {});
    const questions = h("div", {});
    const complaint = () => settings().complaints.find((c) => c.id === complaintId);

    const ask = (q) => h("fieldset", {}, h("legend", { style: "font-weight:700;margin-bottom:6px" }, q.text),
      h("div", { class: "choices" }, [["yes", "Yes"], ["no", "No"], ["unsure", "Not sure"]].map(([value, label]) =>
        h("label", {}, h("input", { type: "radio", name: "q." + q.id, value, checked: answers[q.id] === value,
          onchange: () => { answers[q.id] = value; score(); } }), label))));
    const core = h("div", {}, questionsFor(null).map(ask));

    function drawQuestions() {
      const own = questionsFor(complaint()).slice(2);
      questions.replaceChildren(...(complaint() ? (own.length ? own.map(ask) : [h("p", { class: "hint" }, "No extra questions for this complaint.")])
        : [h("p", { class: "hint" }, "Choose the complaint first.")]));
    }
    function score() {
      const current = complaint();
      const result = triage(current, answers);
      const urgent = result.category === 1;
      if (!current && !urgent) {
        outcome.replaceChildren(h("p", { class: "empty" }, "The category appears as you answer."));
        return;
      }
      const cat = category(result.category);
      fill(outcome,
        h("div", { class: "bigcat", style: "background:" + cat.colour }, h("b", {}, cat.name), cat.label, h("div", {}, `Target ${cat.target} minutes`)),
        urgent ? h("div", { class: "warning" }, h("h3", {}, "Immediately life-threatening"), "Send to dispatch now. You can keep the caller on the line.") : null,
        h("h3", {}, "Advice to the caller"), h("ul", {}, advice(result.category, result.notes).map((a) => h("li", {}, a))));
    }

    const where = h("section", { class: "card step" }, h("header", {}, h("h2", {}, "Where is the emergency?")), h("div", { class: "body" },
      h("div", { class: "grid2" },
        field("Map location", select("place", placeOptions(), ""), "Shown on the crew's MDT"),
        field("Address / directions", h("input", { type: "text", name: "address", maxlength: 140 }))),
      h("div", { class: "grid2" },
        field("Caller name / callback", h("input", { type: "text", name: "callback", maxlength: 60 })),
        field("Patient name and age", h("input", { type: "text", name: "patient", maxlength: 80 })))));
    const safety = h("section", { class: "card step" }, h("header", {}, h("h2", {}, "Life-threat check")), h("div", { class: "body" }, core));
    const problem = h("section", { class: "card step" }, h("header", {}, h("h2", {}, "What has happened?")), h("div", { class: "body" },
      field("Main complaint", select("complaint", [["", "Choose…"], ...settings().complaints.map((c) => [c.id, c.label]).sort((a, b) => a[1].localeCompare(b[1]))], "",
        { onchange: (e) => { complaintId = e.target.value; drawQuestions(); score(); } })),
      questions));
    const extra = h("section", { class: "card step" }, h("header", {}, h("h2", {}, "Safety and notes")), h("div", { class: "body" },
      h("div", { class: "grid2" },
        field("Risk marker", select("risk", settings().risks.map((r) => [r.id, r.label]), "none")),
        field("Desk", select("desk", settings().desks.map((d) => [d, d]), settings().desks[0]))),
      field("Notes", h("textarea", { name: "details", maxlength: 600 }), "Website only")));
    const problemText = h("div", {});
    const submit = h("button", { class: "btn", type: "submit" }, "Send to dispatch");
    const form = h("form", { class: "steps" }, where, safety, problem, extra, problemText, submit);
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const values = formValues(form);
      const missing = !values.place && !values.address.trim() ? "Add the location (step 1)."
        : !values.complaint && triage(null, answers).category !== 1 ? "Choose the complaint (step 3)." : "";
      problemText.replaceChildren(missing ? h("div", { class: "error", role: "alert" }, missing) : "");
      if (missing) return;
      const body = Object.fromEntries(Object.entries(values).filter(([k]) => !k.startsWith("q.")));
      body.complaint = body.complaint || "other";
      submit.disabled = true;
      const reply = await send("calls", { ...body, answers, source: "calltaker" });
      submit.disabled = false;
      if (!reply) return;
      const made = app.state.calls.find((c) => c.id === reply.callId) || app.state.closed.find((c) => c.id === reply.callId);
      root.replaceChildren(h("div", { class: "signin" }, h("section", { class: "card" },
        h("div", { class: "bigcat", style: "background:var(--green);margin:0" }, h("b", {}, reply.callId), "Sent to dispatch"),
        h("div", { class: "body" }, made ? h("p", {}, `${category(made.category).name} · ${made.units.length ? "Resource allocated: " + made.units.join(", ") : "Waiting for a resource"}`) : null,
          h("div", { class: "row" }, h("button", { class: "btn", onclick: () => this.mount(root) }, "Take next call"),
            can("board") ? h("button", { class: "btn grey", onclick: () => { app.selected = reply.callId; window.location.hash = "dispatch"; } }, "Open on the board") : null)))));
    });
    drawQuestions();
    score();
    root.replaceChildren(h("div", { class: "row", style: "margin-bottom:12px" }, h("h1", { style: "margin:0" }, "Emergency call taking"), h("span", { class: "grow" }),
      h("span", {}, "Call time "), h("b", {}, timer(started, 2))),
      h("div", { class: "inset" }, "Roleplay script only. It is not a real triage system and must not be used for real emergencies."),
      h("div", { class: "split" }, form, h("section", { class: "card result" }, h("header", {}, h("h2", {}, "Triage outcome")), h("div", { class: "body" }, outcome))));
  },
};
