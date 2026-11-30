import { useState } from 'react';
import { AgreementsPanel } from './AgreementsPanel';
import { RentalChargePanel } from './RentalChargePanel';
import { RentalHistory } from './RentalHistory';
import { SpacesPanel } from './SpacesPanel';
import { TenantsPanel } from './TenantsPanel';

interface RentalsViewProps {
  /** Whether the user may charge rentals (`payments:collect`). */
  canCollect: boolean;
  /** Whether the user may annul them (`payments:annul`). */
  canAnnul: boolean;
  /** Whether the user may change tenants, spaces and agreements (`rentals:manage`). */
  canManage: boolean;
}

type Tab = 'charge' | 'history' | 'tenants' | 'spaces' | 'agreements';

const TABS: ReadonlyArray<{ id: Tab; label: string }> = [
  { id: 'charge', label: 'Cobrar' },
  { id: 'history', label: 'Historial' },
  { id: 'tenants', label: 'Inquilinos' },
  { id: 'spaces', label: 'Espacios' },
  { id: 'agreements', label: 'Convenios' },
];

/** Container of the rentals section: charge, history and the catalogs, one tab at a time. */
export function RentalsView({ canCollect, canAnnul, canManage }: RentalsViewProps) {
  // Without `payments:collect` there is nothing to charge with: the tab is not offered.
  const tabs = TABS.filter(({ id }) => id !== 'charge' || canCollect);
  const [tab, setTab] = useState<Tab>(tabs[0]!.id);

  return (
    <div className="payments-view">
      <div className="report-tabs" role="tablist" aria-label="Secciones de alquileres">
        {tabs.map(({ id, label }) => (
          <button key={id} type="button" role="tab" id={`rentals-tab-${id}`} aria-selected={tab === id} aria-controls="rentals-panel" className="report-tabs__tab" onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>
      <div id="rentals-panel" role="tabpanel" aria-labelledby={`rentals-tab-${tab}`} className="payments-view">
        {tab === 'charge' ? <RentalChargePanel /> : null}
        {tab === 'history' ? <RentalHistory canAnnul={canAnnul} /> : null}
        {tab === 'tenants' ? <TenantsPanel canManage={canManage} /> : null}
        {tab === 'spaces' ? <SpacesPanel canManage={canManage} /> : null}
        {tab === 'agreements' ? <AgreementsPanel canManage={canManage} /> : null}
      </div>
    </div>
  );
}
