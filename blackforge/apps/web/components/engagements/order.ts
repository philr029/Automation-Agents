/** Where a task lands when it moves, and which rows have to be written so the order survives a reload. */
export interface Placed { id: string; status: string; position: number }
export const COLUMNS = ["todo", "doing", "review", "done"] as const;
const GAP = 1024;

/** `after` and `before` are the visible neighbours. Tasks hidden by a filter keep their place relative to them. */
export function place<T extends Placed>(tasks: T[], id: string, status: string, after?: string, before?: string): Placed[] {
  const column = tasks.filter((t) => t.status === status && t.id !== id).sort((a, b) => a.position - b.position);
  const at = after ? column.findIndex((t) => t.id === after) + 1 : before ? Math.max(0, column.findIndex((t) => t.id === before)) : column.length;
  const low = column[at - 1]?.position, high = column[at]?.position;
  const position = low === undefined ? (high === undefined ? GAP : high - GAP) : high === undefined ? low + GAP : (low + high) / 2;
  if ((low === undefined || position > low) && (high === undefined || position < high)) return [{ id, status, position }];
  // Neighbours share a position, so there is no room between them. Space the whole column out once.
  const next = [...column.slice(0, at), { id, status, position: NaN }, ...column.slice(at)];
  return next.map((t, i) => ({ id: t.id, status, position: (i + 1) * GAP })).filter((p, i) => next[i].position !== p.position);
}
