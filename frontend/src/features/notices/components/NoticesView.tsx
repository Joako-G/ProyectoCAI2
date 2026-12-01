import { useState } from 'react';
import { DebtNoticesPanel } from './DebtNoticesPanel';
import { DueSoonPanel } from './DueSoonPanel';

type Tab = 'debt' | 'dueSoon';

const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'debt', label: 'Con deuda' },
  { id: 'dueSoon', label: 'Próximos a vencer' },
];

/** Container of the notices section: debt notices and due-soon notices, one tab at a time. */
export function NoticesView() {
  const [tab, setTab] = useState<Tab>('debt');

  return (
    <div className="payments-view">
      <div className="report-tabs" role="tablist" aria-label="Secciones de avisos">
        {TABS.map(({ id, label }) => (
          <button key={id} type="button" role="tab" id={`notices-tab-${id}`} aria-selected={tab === id} aria-controls="notices-panel" className="report-tabs__tab" onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>
      <div id="notices-panel" role="tabpanel" aria-labelledby={`notices-tab-${tab}`} className="payments-view">
        {tab === 'debt' ? <DebtNoticesPanel /> : <DueSoonPanel />}
      </div>
    </div>
  );
}
