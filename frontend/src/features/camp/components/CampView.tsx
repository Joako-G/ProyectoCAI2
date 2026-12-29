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
  // Pressing the tab that is already open starts it over (back to the list from a form or a detail).
  const [restart, setRestart] = useState(0);

  function open(id: (typeof TABS)[number]['id']) {
    if (id === tab) setRestart((count) => count + 1);
    setTab(id);
  }

  return (
    <div className="camp-view">
      <div className="report-tabs" role="tablist" aria-label="Secciones de la colonia">
        {TABS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`camp-tab-${id}`}
            aria-selected={tab === id}
            aria-controls="camp-tabpanel"
            className="report-tabs__tab"
            onClick={() => open(id)}
          >
            {label}
          </button>
        ))}
      </div>
      <div id="camp-tabpanel" role="tabpanel" aria-labelledby={`camp-tab-${tab}`} className="camp-view">
        {tab === 'enrollments' ? <EnrollmentsPanel key={restart} {...props} /> : <SeasonPanel key={restart} canManage={props.canManage} canReadMedical={props.canReadMedical} />}
      </div>
    </div>
  );
}
