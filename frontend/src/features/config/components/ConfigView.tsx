import { useState } from 'react';
import { CategoriesView } from '../../categories/components/CategoriesView';
import { todayInClub } from '../../members/utils/member-format';
import { PricingView } from '../../pricing/components/PricingView';
import { ScholarshipsConfig } from '../../scholarships/components/ScholarshipsConfig';

type Tab = 'pricing' | 'categories' | 'scholarships';

const TABS: ReadonlyArray<{ id: Tab; label: string }> = [
  { id: 'pricing', label: 'Precios' },
  { id: 'categories', label: 'Categorías' },
  { id: 'scholarships', label: 'Becas' },
];

/**
 * Container of the configuration section: what the secretaries parametrise without a developer (RNF-13).
 * Precios is the pricing feature as it was; Categorías is the member categories the federation sends; Becas is the
 * kinds of scholarship.
 */
export function ConfigView({ canWrite }: { canWrite: boolean }) {
  const [tab, setTab] = useState<Tab>('pricing');
  return (
    <section className="card members-page config-page" aria-label="Configuración">
      <div className="report-tabs" role="tablist" aria-label="Secciones de configuración">
        {TABS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`config-tab-${id}`}
            aria-selected={tab === id}
            aria-controls="config-panel"
            className="report-tabs__tab"
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      <div id="config-panel" role="tabpanel" aria-labelledby={`config-tab-${tab}`}>
        {tab === 'pricing' ? <PricingView canWrite={canWrite} /> : null}
        {tab === 'categories' ? <CategoriesView canWrite={canWrite} /> : null}
        {tab === 'scholarships' ? <ScholarshipsConfig canWrite={canWrite} period={todayInClub().slice(0, 7)} /> : null}
      </div>
    </section>
  );
}
