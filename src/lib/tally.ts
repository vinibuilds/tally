/** How many marks a tally of `count` draws: full groups of five (four strokes and a slash) and the strokes left over. */
export function tallyGroups(count: number): { full: number; rest: number } {
  const n = Math.max(0, Math.floor(count));
  return { full: Math.floor(n / 5), rest: n % 5 };
}

/** True when a count rose to a multiple of five, the moment the slash is drawn. */
export function completesFive(before: number, after: number): boolean {
  return after > before && after > 0 && after % 5 === 0;
}

/** Done tasks on a day, counted once per task, from the same completions the grid reads. */
export function doneOn(
  completions: { taskId: string; day: string; undoneAt: number | null }[],
  liveTaskIds: Set<string>,
  day: string,
): number {
  const ids = new Set<string>();
  for (const c of completions)
    if (c.day === day && c.undoneAt === null && liveTaskIds.has(c.taskId)) ids.add(c.taskId);
  return ids.size;
}
