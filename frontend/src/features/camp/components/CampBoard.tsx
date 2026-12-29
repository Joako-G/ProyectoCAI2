import type { CampListCounts, CampListFilters } from '../utils/camp-list';

interface CampBoardProps {
  /** Absent while the list loads. */
  counts?: CampListCounts;
  filters: CampListFilters;
  onFilter: (filters: CampListFilters) => void;
}

/** The four figures of the camp. Each one is also a filter of the list below: pressing it again clears it. */
export function CampBoard({ counts, filters, onFilter }: CampBoardProps) {
  const turno = (value: 'morning' | 'afternoon') => ({ turno: filters.turno === value ? '' : value }) as const;
  const figures = [
    { key: 'today', label: 'En colonia hoy', pressed: filters.todayOnly, change: { todayOnly: !filters.todayOnly } },
    { key: 'morning', label: 'Turno mañana', pressed: filters.turno === 'morning', change: turno('morning') },
    { key: 'afternoon', label: 'Turno tarde', pressed: filters.turno === 'afternoon', change: turno('afternoon') },
    { key: 'unpaid', label: 'Sin cobrar', pressed: filters.unpaidOnly, change: { unpaidOnly: !filters.unpaidOnly } },
  ] as const;

  return (
    <div className="card camp-board" role="group" aria-label="Resumen de la colonia" aria-busy={counts === undefined}>
      {figures.map(({ key, label, pressed, change }) => (
        <button
          key={key}
          type="button"
          className={`camp-board__figure camp-board__figure--${key}`}
          aria-pressed={pressed}
          disabled={counts === undefined}
          onClick={() => onFilter({ ...filters, ...change })}
        >
          <span className="camp-board__value">{counts ? counts[key] : '–'}</span>{' '}
          <span className="camp-board__label">{label}</span>
        </button>
      ))}
    </div>
  );
}
