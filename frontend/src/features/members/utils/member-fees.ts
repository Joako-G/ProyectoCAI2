import type { Discipline } from '../../disciplines/types/discipline';
import { disciplineNames } from '../../disciplines/utils/discipline-labels';

/** "Vóley", "Básquet y Vóley", "Básquet, Vóley y Taekwondo". */
function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}`;
}

/**
 * The warning shown when an edit adds disciplines to a member who is already registered: each one accrues its
 * activity fee for the current month, whole, and removing it afterwards does not take that fee back (the
 * membership counts a month it was active for at least one day). `null` when the edit adds none.
 *
 * Added disciplines are named in catalog order, so the text reads in the same order as the checkboxes.
 */
export function addedDisciplineFeeNotice(
  initialDisciplineIds: readonly string[],
  disciplineIds: readonly string[],
  disciplines: readonly Discipline[],
): string | null {
  const before = new Set(initialDisciplineIds);
  const added = disciplineIds.filter((id) => !before.has(id));
  if (added.length === 0) return null;

  const order = new Map(disciplines.map((discipline, index) => [discipline.id, index]));
  // An id missing from the catalog keeps the order it was added in, after the known ones.
  const sorted = [...added].sort((a, b) => (order.get(a) ?? Number.MAX_SAFE_INTEGER) - (order.get(b) ?? Number.MAX_SAFE_INTEGER));
  const names = joinNames(disciplineNames(sorted, disciplines));

  return added.length === 1
    ? `Al guardar se genera la cuota de ${names} de este mes, por el mes completo. Si después la quitás, la cuota queda igual.`
    : `Al guardar se generan las cuotas de ${names} de este mes, por el mes completo. Si después las quitás, las cuotas quedan igual.`;
}
