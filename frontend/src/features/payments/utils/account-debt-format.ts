import type { MemberAccount } from '../types/payment';

/** `YYYY-MM-DD` as dd/mm/aaaa. */
function formatDate(date: string): string {
  const [year, month, day] = date.split('-');
  return `${day}/${month}/${year}`;
}

/**
 * The owed fees as the secretary reads them: the months already due (they count toward the standing) apart from the
 * month about to fall due. Empty when nothing is owed, so callers show it after the standing.
 */
export function describeAccountDebt({ dueMonthCount, upcoming }: Pick<MemberAccount, 'dueMonthCount' | 'upcoming'>): string {
  const parts: string[] = [];
  if (dueMonthCount > 0) parts.push(`${dueMonthCount} ${dueMonthCount === 1 ? 'cuota vencida' : 'cuotas vencidas'}`);
  if (upcoming) parts.push(`1 por vencer (vence el ${formatDate(upcoming.dueDate)})`);
  return parts.join(' · ');
}
