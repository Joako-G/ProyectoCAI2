import { useEffect, useRef, useState, type FormEvent } from 'react';
import { DNI_INPUT_MAX_LENGTH, dniChars } from '../../../utils/input-limits';
import { fetchMembers } from '../../members/services/members-api';
import type { Member } from '../../members/types/member';
import { describeReadError } from '../utils/payment-format';
import type { TrialClassPrefill } from '../types/trial-class';
import { MemberPayments } from './MemberPayments';
import { RentalTransfers } from './RentalTransfers';
import { TrialClassesView } from './TrialClassesView';

interface PaymentsViewProps {
  /** Whether the user may register payments (`payments:collect`). */
  canCollect: boolean;
  /** Whether the user may annul payments (`payments:annul`). */
  canAnnul: boolean;
  /** A DNI to search as soon as the screen opens, for example when it is reached from the entrance desk. */
  initialDni?: string;
}

type SearchState =
  | { phase: 'idle' }
  | { phase: 'searching' }
  | { phase: 'error'; message: string }
  | { phase: 'done'; members: Member[] };

/** Container of the payments feature: find a member by DNI, then work on their account. */
export function PaymentsView({ canCollect, canAnnul, initialDni = '' }: PaymentsViewProps) {
  const [dni, setDni] = useState(initialDni);
  const [search, setSearch] = useState<SearchState>({ phase: 'idle' });
  const [chosen, setChosen] = useState<Member>();
  const [tab, setTab] = useState<'members' | 'trial' | 'rentals'>('members');
  // What the charge form opens with; a new object remounts the form, so a second entry point refills it.
  const [prefill, setPrefill] = useState<TrialClassPrefill>();

  // A member may take a trial class in a discipline they are not in, so the name comes from the member (rule 7).
  function openTrial(member?: Member) {
    setPrefill(member ? { dni: member.dni, firstName: member.firstName, lastName: member.lastName } : { dni, firstName: '', lastName: '' });
    setTab('trial');
  }

  async function searchFor(typed: string) {
    const term = typed.trim();
    if (!term) return;
    setChosen(undefined);
    setSearch({ phase: 'searching' });
    try {
      const members = await fetchMembers({ search: term, status: 'all' });
      setSearch({ phase: 'done', members });
      if (members.length === 1) setChosen(members[0]);
    } catch (error) {
      setSearch({ phase: 'error', message: describeReadError(error) });
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void searchFor(dni);
  }

  // The DNI the screen was opened with is searched once, without anyone typing.
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || !initialDni.trim()) return;
    opened.current = true;
    void searchFor(initialDni);
  }, []);

  return (
    <div className="payments-view">
      <div className="report-tabs" role="tablist" aria-label="Secciones de cobros">
        <button type="button" role="tab" id="payments-tab-members" aria-selected={tab === 'members'} aria-controls="payments-panel" className="report-tabs__tab" onClick={() => setTab('members')}>Cobros a socios</button>
        <button type="button" role="tab" id="payments-tab-trial" aria-selected={tab === 'trial'} aria-controls="payments-panel" className="report-tabs__tab" onClick={() => (tab === 'trial' ? undefined : openTrial(chosen))}>Clases de prueba</button>
        <button type="button" role="tab" id="payments-tab-rentals" aria-selected={tab === 'rentals'} aria-controls="payments-panel" className="report-tabs__tab" onClick={() => setTab('rentals')}>Alquileres</button>
      </div>
      <div id="payments-panel" role="tabpanel" aria-labelledby={`payments-tab-${tab}`} className="payments-view">
      {tab === 'rentals' ? <RentalTransfers canCollect={canCollect} /> : tab === 'trial' ? <TrialClassesView key={`${prefill?.dni}|${prefill?.firstName}|${prefill?.lastName}`} canCollect={canCollect} canAnnul={canAnnul} prefill={prefill} /> : (
      <>
      <section className="card payments-section" aria-label="Cobros">
        <form className="members-toolbar__search" role="search" onSubmit={handleSubmit}>
          <label className="members-toolbar__search-field">
            <span className="members-toolbar__search-label table-head">DNI del socio</span>
            <input type="search" inputMode="numeric" autoComplete="off" placeholder="DNI del socio…" maxLength={DNI_INPUT_MAX_LENGTH} value={dni} onChange={(event) => setDni(dniChars(event.target.value))} />
          </label>
          <button type="submit" className="button button--secondary" disabled={dni.trim() === '' || search.phase === 'searching'}>Buscar</button>
        </form>
        {search.phase === 'searching' ? <p className="members-page__notice" role="status">Buscando socio…</p> : null}
        {search.phase === 'error' ? (
          <p className="members-page__notice members-page__notice--error" role="alert">
            <strong>No se pudo buscar el socio.</strong> {search.message}
          </p>
        ) : null}
        {search.phase === 'done' && search.members.length === 0 ? (
          <p className="members-page__notice">No se encontró ningún socio con ese DNI.</p>
        ) : null}
        {search.phase === 'done' && search.members.length === 0 && canCollect ? (
          <div className="member-form__actions">
            <button type="button" className="button button--secondary" onClick={() => openTrial()}>Cobrar clase de prueba a este DNI</button>
          </div>
        ) : null}
        {search.phase === 'done' && search.members.length > 1 ? (
          <ul className="payments-matches" aria-label="Socios encontrados">
            {search.members.map((member) => (
              <li key={member.id}>
                <button type="button" className="button button--secondary" aria-pressed={chosen?.id === member.id} onClick={() => setChosen(member)}>
                  {member.firstName} {member.lastName} · N° {member.memberNumber} · DNI {member.dni}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        {chosen && canCollect ? (
          <div className="member-form__actions">
            <button type="button" className="button button--secondary" onClick={() => openTrial(chosen)}>Cobrar clase de prueba a este socio</button>
          </div>
        ) : null}
      </section>
      {chosen ? <MemberPayments key={chosen.id} member={chosen} canCollect={canCollect} canAnnul={canAnnul} /> : null}
      </>
      )}
      </div>
    </div>
  );
}
