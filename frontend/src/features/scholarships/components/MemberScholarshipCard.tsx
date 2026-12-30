import { useEffect, useState } from 'react';
import type { Period } from '../../payments/types/payment';
import { annulScholarship, endScholarship, fetchScholarships, grantScholarship } from '../services/scholarships-api';
import type { Scholarship } from '../types/scholarship';
import { coverageLabel, describeScholarshipError, scholarshipState, spanLabel, STATE_LABEL } from '../utils/scholarship-format';
import { AnnulDialog, EndDialog, GrantDialog } from './ScholarshipDialogs';

interface MemberScholarshipCardProps {
  memberId: string;
  memberName: string;
  /** The current month, `YYYY-MM`. */
  period: Period;
  canWrite: boolean;
  /** The scholarships of the member changed, and with them what they owe. */
  onChanged: () => void;
}

type Dialog = { name: 'grant' } | { name: 'end' | 'annul'; scholarship: Scholarship };

/** The "Beca" card of the member record: the scholarship in force and the next ones, with the past ones in one line each. */
export function MemberScholarshipCard({ memberId, memberName, period, canWrite, onChanged }: MemberScholarshipCardProps) {
  const [scholarships, setScholarships] = useState<Scholarship[]>();
  const [loadError, setLoadError] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const [dialog, setDialog] = useState<Dialog>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    const controller = new AbortController();
    fetchScholarships(memberId, controller.signal).then(
      (found) => {
        if (controller.signal.aborted) return;
        setLoadError(undefined);
        setScholarships(found);
      },
      (caught: unknown) => {
        if (!controller.signal.aborted) setLoadError(describeScholarshipError(caught));
      },
    );
    return () => controller.abort();
  }, [memberId, attempt]);

  function open(next?: Dialog) {
    setError(undefined);
    setDialog(next);
  }

  async function run(write: () => Promise<unknown>) {
    setSaving(true);
    setError(undefined);
    try {
      await write();
      setDialog(undefined);
      setAttempt((current) => current + 1);
      onChanged();
    } catch (caught) {
      setError(describeScholarshipError(caught));
    } finally {
      setSaving(false);
    }
  }

  const listed = (scholarships ?? []).map((scholarship) => ({ scholarship, status: scholarshipState(scholarship, period) }));
  const live = listed.filter(({ status }) => status === 'current' || status === 'upcoming');
  const past = listed.filter(({ status }) => status === 'ended' || status === 'annulled');
  // The last month only moves earlier: one that already ends with this month, or with its first, has nothing to end.
  const canEnd = ({ from, through }: Scholarship) => through === null || through > (from > period ? from : period);
  const shared = { memberName, period, saving, error, onCancel: () => open() };

  return (
    <section className="card member-card" aria-label="Beca">
      <h3 className="member-card__title">Beca</h3>
      {loadError ? <p className="member-card__note member-card__note--error">{loadError}</p> : null}
      {!scholarships && !loadError ? <p className="member-card__note" role="status">Cargando beca…</p> : null}
      {scholarships && live.length === 0 ? <p className="member-card__note">No tiene beca.</p> : null}

      {live.map(({ scholarship, status }) => (
        <div key={scholarship.id} className="scholarship-item">
          <p className="member-account__standing">
            <strong>{scholarship.name}</strong>
            <span className={`status-chip status-chip--${status === 'current' ? 'active' : 'inactive'}`}>{STATE_LABEL[status]}</span>
          </p>
          <p className="member-card__note">{spanLabel(scholarship)}</p>
          <p className="member-card__note">Cubre: {coverageLabel(scholarship.coverage)}</p>
          {scholarship.note ? <p className="member-card__note scholarship-item__note">{scholarship.note}</p> : null}
          {canWrite ? (
            <div className="member-detail__actions">
              {canEnd(scholarship) ? <button type="button" className="button button--secondary" onClick={() => open({ name: 'end', scholarship })}>Finalizar</button> : null}
              <button type="button" className="button button--secondary" onClick={() => open({ name: 'annul', scholarship })}>Anular</button>
            </div>
          ) : null}
        </div>
      ))}

      {past.length > 0 ? (
        <ul className="member-payment-lines" aria-label="Becas anteriores">
          {past.map(({ scholarship, status }) => (
            <li key={scholarship.id} className="member-card__note">{scholarship.name}, {spanLabel(scholarship)} ({STATE_LABEL[status].toLowerCase()})</li>
          ))}
        </ul>
      ) : null}

      {canWrite && scholarships ? <button type="button" className="member-card__action" onClick={() => open({ name: 'grant' })}>Otorgar beca</button> : null}

      {dialog?.name === 'grant' ? <GrantDialog {...shared} onConfirm={(input) => run(() => grantScholarship(memberId, input))} /> : null}
      {dialog?.name === 'end' ? <EndDialog {...shared} scholarship={dialog.scholarship} onConfirm={(through) => run(() => endScholarship(dialog.scholarship.id, through))} /> : null}
      {dialog?.name === 'annul' ? <AnnulDialog {...shared} scholarship={dialog.scholarship} onConfirm={() => run(() => annulScholarship(dialog.scholarship.id))} /> : null}
    </section>
  );
}
