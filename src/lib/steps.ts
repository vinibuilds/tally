/** A step is a Markdown task-list line: "- [ ] call", "* [x] call", "1. [ ] call", also inside a quote. */
const STEP = /^((?:\s*>)*\s*(?:[-*+]|\d+[.)])\s+)\[( |x|X)\]/;
const FENCE = /^\s*(```|~~~)/;

/** Lines that are steps, with their 1-based line number; lines inside a code fence are text. */
function stepLines(notes: string): { line: number; done: boolean }[] {
  const out: { line: number; done: boolean }[] = [];
  let fenced = false;
  notes.split("\n").forEach((text, i) => {
    if (FENCE.test(text)) fenced = !fenced;
    else if (!fenced) {
      const m = STEP.exec(text);
      if (m) out.push({ line: i + 1, done: m[2] !== " " });
    }
  });
  return out;
}

export function stepCount(notes: string): { done: number; total: number } {
  const steps = stepLines(notes);
  return { done: steps.filter((s) => s.done).length, total: steps.length };
}

/** Flips the step on one line ([ ] to [x] and back) and leaves every other character as it was. */
export function toggleStep(notes: string, line: number): string {
  if (!stepLines(notes).some((s) => s.line === line)) return notes;
  return notes
    .split("\n")
    .map((text, i) =>
      i + 1 === line
        ? text.replace(
            STEP,
            (_all, lead: string, mark: string) => `${lead}[${mark === " " ? "x" : " "}]`,
          )
        : text,
    )
    .join("\n");
}
