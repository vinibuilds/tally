import type { Ranked } from "./rank";
import type { Strings } from "./strings";

/** The one-line reason a task sits where it does, shared by the Today card and the MCP server. */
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
