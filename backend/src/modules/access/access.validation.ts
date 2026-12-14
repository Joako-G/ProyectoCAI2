import { ValidationError } from '../../shared/errors.js';
import { normalizeDni } from '../members/member.validation.js';

/** Where a DNI check comes from: the staff's own screen (the default) or the public entrance screen, which is rate limited. */
export type CheckSource = 'staff' | 'public-screen';

// The message is fixed on purpose: the typed DNI is never echoed back. `source` is optional; any value other than
// the one known marker is refused, so a typo can never silently skip (or invent) the public screen's limits.
export function parseCheckBody(raw: unknown): { dni: string; source: CheckSource } {
  const body = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const dni = typeof body.dni === 'string' ? normalizeDni(body.dni.trim()) : undefined;
  if (!dni) throw new ValidationError({ dni: 'DNI must have 7 or 8 digits' });
  if (body.source !== undefined && body.source !== 'public-screen') throw new ValidationError({ source: "Source must be 'public-screen' when present" });
  return { dni, source: body.source === 'public-screen' ? 'public-screen' : 'staff' };
}

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The day to list, as YYYY-MM-DD; undefined when the query has none, so the service uses today. */
export function parseEntriesQuery(raw: unknown): { date?: string } {
  const query = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  if (!('date' in query)) return {};
  const date = query.date;
  const match = typeof date === 'string' ? ISO_DAY.exec(date) : null;
  const real = match && new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  // Round-tripping through a real date rejects 2026-02-30 and 2026-13-40.
  if (!real || real.toISOString().slice(0, 10) !== date) throw new ValidationError({ date: 'Date must be YYYY-MM-DD' });
  return { date: date as string };
}
