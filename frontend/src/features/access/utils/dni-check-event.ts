/** Mirrors `DniCheckEvent` in backend/src/modules/access/greeting.bus.ts: it says a check started or ended, nothing else. */
export type DniCheckState = 'start' | 'end';

/** Reads one `dni-check` stream message; anything that is not exactly the contract is ignored (undefined). */
export function parseDniCheckEvent(data: string): DniCheckState | undefined {
  let raw: unknown;
  try {
    raw = JSON.parse(data);
  } catch {
    return undefined;
  }
  if (typeof raw !== 'object' || raw === null) return undefined;
  const { type } = raw as Record<string, unknown>;
  return type === 'start' || type === 'end' ? type : undefined;
}
