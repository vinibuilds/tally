import type { Ranked } from "./rank";
import type { Strings } from "./strings";

/** The one-line reason a task sits where it does; `reasonLine` adds the effort and is what both callers use. */
export function reasonText({ reason: r }: Ranked, t: Strings): string {
  switch (r.kind) {
    case "fixedTime":
      return t.today.reason.fixedTime(r.time, r.inMinutes);
    case "dontMissTwice":
      return t.today.reason.dontMissTwice(r.streak);
    case "deadlineToday":
      return t.today.reason.deadlineToday;
    case "scheduledToday":
      return t.today.reason.scheduledToday;
    case "value":
      return t.today.reason.value(r.weight, r.minutes);
  }
}

/**
 * The whole line under "Do this first": why it is first, then its effort. The Today screen and the
 * MCP server's tools both call this, so Claude is told exactly what the person reads.
 */
export function reasonLine(r: Ranked, t: Strings): string {
  return `${reasonText(r, t)} · ${t.today.minutes(r.task.minutes)}`;
}
