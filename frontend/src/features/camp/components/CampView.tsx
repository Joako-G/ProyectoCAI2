import { useState } from 'react';
import { EnrollmentsPanel, type EnrollmentsPanelProps } from './EnrollmentsPanel';
import { SeasonPanel } from './SeasonPanel';

const TABS = [
  { id: 'enrollments', label: 'Inscriptos' },
  { id: 'season', label: 'Temporada' },
] as const;

/** Container of the summer camp section: the enrolled children, and the season with its tariffs. */
export function CampView(props: EnrollmentsPanelProps) {
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('enrollments');

  return (
    <div className="pricing-view">
      <div className="member-form__actions" role="tablist" aria-label="Secciones de la colonia">
        {TABS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`camp-tab-${id}`}
            aria-selected={tab === id}
            aria-controls="camp-tabpanel"
            className={`button ${tab === id ? 'button--primary' : 'button--secondary'}`}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      <div id="camp-tabpanel" role="tabpanel" aria-labelledby={`camp-tab-${tab}`} className="pricing-view">
        {tab === 'enrollments' ? <EnrollmentsPanel {...props} /> : <SeasonPanel canManage={props.canManage} />}
      </div>
    </div>
  );
}
