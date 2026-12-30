import { useEffect, useId, useState, type FormEvent } from 'react';
import { ModalDialog } from '../../members/components/ModalDialog';
import type { Period } from '../../payments/types/payment';
import { formatPeriod } from '../../pricing/utils/pricing-format';
import { fetchScholarshipTypes } from '../services/scholarships-api';
import type { Scholarship, ScholarshipGrantInput, ScholarshipType } from '../types/scholarship';
import { coverageLabel, describeScholarshipError, lastMonth } from '../utils/scholarship-format';
import { MAX_NOTE_LENGTH } from '../utils/scholarship-validation';

interface DialogProps {
  memberName: string;
  /** The current month. */
  period: Period;
  saving: boolean;
  error?: string;
  onCancel: () => void;
}

const isPeriod = (value: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(value);

/** Grants a kind of scholarship from a month on. The last month follows from the kind until the secretary changes it. */
export function GrantDialog({ memberName, period, saving, error, onConfirm, onCancel }: DialogProps & { onConfirm: (input: ScholarshipGrantInput) => void }) {
  const [types, setTypes] = useState<ScholarshipType[]>();
  const [loadError, setLoadError] = useState<string>();
  const [typeId, setTypeId] = useState('');
  const [from, setFrom] = useState(period);
  // Undefined until the secretary touches it; null is "no expiry".
  const [chosen, setChosen] = useState<Period | null>();
  const [note, setNote] = useState('');
  const [invalid, setInvalid] = useState<string>();
  const id = useId();

  useEffect(() => {
    const controller = new AbortController();
    fetchScholarshipTypes('active', controller.signal).then(
      (found) => {
        if (controller.signal.aborted) return;
        setTypes(found);
        setTypeId(found[0]?.id ?? '');
      },
      (caught: unknown) => {
        if (!controller.signal.aborted) setLoadError(describeScholarshipError(caught));
      },
    );
    return () => controller.abort();
  }, []);

  const type = types?.find((candidate) => candidate.id === typeId);
  // An unfinished first month leaves the last one empty instead of marking the scholarship as never expiring.
  const derive = (months: number | null) => (months === null ? null : isPeriod(from) ? lastMonth(from, months) : '');
  const through = chosen === undefined && type ? derive(type.durationMonths) : (chosen ?? null);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!type) return;
    const problem = !isPeriod(from)
      ? 'Elegí el primer mes de la beca.'
      : through !== null && !isPeriod(through)
        ? 'Elegí el último mes, o marcá que no vence.'
        : through !== null && through < from
          ? 'El último mes no puede ser anterior al primero.'
          : undefined;
    setInvalid(problem);
    if (!problem) onConfirm({ typeId, from, through, ...(note.trim() ? { note: note.trim() } : {}) });
  }

  const problem = invalid ?? error ?? loadError;
  return (
    <ModalDialog title="Otorgar beca" description={`La beca aprobada para ${memberName}.`} busy={saving} onClose={onCancel}>
      <form className="form scholarship-form" noValidate onSubmit={submit}>
        {problem ? <p className="form-alert" role="alert">{problem}</p> : null}
        {!types && !loadError ? <p className="members-page__notice" role="status">Cargando becas…</p> : null}
        {types?.length === 0 ? <p className="members-page__notice">No hay becas activas. Se cargan en Configuración, pestaña Becas.</p> : null}
        {types && type ? (
          <>
            <div className="form-field">
              <label htmlFor={`${id}-type`} className="form-field__label">Beca</label>
              <select
                id={`${id}-type`}
                value={typeId}
                onChange={(event) => {
                  setTypeId(event.target.value);
                  setChosen(undefined);
                }}
              >
                {types.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
              </select>
              <p className="form-field__hint">Cubre: {coverageLabel(type.coverage)}</p>
            </div>
            <div className="scholarship-form__months">
              <div className="form-field">
                <label htmlFor={`${id}-from`} className="form-field__label">Primer mes</label>
                <input id={`${id}-from`} type="month" value={from} onChange={(event) => setFrom(event.target.value)} />
              </div>
              <div className="form-field">
                <label htmlFor={`${id}-through`} className="form-field__label">Último mes</label>
                <input id={`${id}-through`} type="month" value={through ?? ''} disabled={through === null} onChange={(event) => setChosen(event.target.value)} />
              </div>
            </div>
            <label className="payments-check scholarship-form__check">
              <input type="checkbox" checked={through === null} onChange={(event) => setChosen(event.target.checked ? null : derive(type.durationMonths ?? 12))} />
              Sin vencimiento
            </label>
            {isPeriod(from) && from < period ? (
              <p className="member-form__hint member-form__hint--fee">
                Empieza en un mes pasado: lo que cubra y esté sin pagar desde {formatPeriod(from)} deja de deberse. Lo que ya se pagó no se devuelve.
              </p>
            ) : null}
            <div className="form-field">
              <label htmlFor={`${id}-note`} className="form-field__label">Nota (opcional)</label>
              <textarea id={`${id}-note`} rows={2} maxLength={MAX_NOTE_LENGTH} placeholder="Por ejemplo: aprobada en la reunión del 5/3" value={note} onChange={(event) => setNote(event.target.value)} />
            </div>
          </>
        ) : null}
        <div className="modal__actions">
          <button type="submit" className="button button--primary" disabled={!type || saving}>{saving ? 'Guardando…' : 'Otorgar beca'}</button>
          <button type="button" className="button button--secondary" disabled={saving} onClick={onCancel}>Cancelar</button>
        </div>
      </form>
    </ModalDialog>
  );
}

/** Ends a scholarship before its last month: the chosen month is the last one covered. */
export function EndDialog({ scholarship, memberName, period, saving, error, onConfirm, onCancel }: DialogProps & { scholarship: Scholarship; onConfirm: (through: Period) => void }) {
  const [through, setThrough] = useState(scholarship.from > period ? scholarship.from : period);
  const id = useId();

  function submit(event: FormEvent) {
    event.preventDefault();
    if (isPeriod(through)) onConfirm(through);
  }

  return (
    <ModalDialog title={`Finalizar ${scholarship.name}`} description={`Elegí el último mes que cubre a ${memberName}. Desde el siguiente vuelve a pagar completo.`} busy={saving} onClose={onCancel}>
      <form className="form scholarship-form" noValidate onSubmit={submit}>
        {error ? <p className="form-alert" role="alert">{error}</p> : null}
        <div className="form-field">
          <label htmlFor={`${id}-end`} className="form-field__label">Último mes</label>
          <input id={`${id}-end`} type="month" min={scholarship.from} value={through} onChange={(event) => setThrough(event.target.value)} />
        </div>
        {isPeriod(through) && through < period ? (
          <p className="member-form__hint member-form__hint--fee">Los meses posteriores a {formatPeriod(through)} que no se hayan pagado pasan a deberse.</p>
        ) : null}
        <div className="modal__actions">
          <button type="submit" className="button button--primary" disabled={saving || !isPeriod(through)}>{saving ? 'Guardando…' : 'Finalizar beca'}</button>
          <button type="button" className="button button--secondary" disabled={saving} onClick={onCancel}>Cancelar</button>
        </div>
      </form>
    </ModalDialog>
  );
}

/** Annuls a scholarship loaded by mistake: it is as if it had never been given. */
export function AnnulDialog({ scholarship, memberName, saving, error, onConfirm, onCancel }: DialogProps & { scholarship: Scholarship; onConfirm: () => void }) {
  return (
    <ModalDialog
      role="alertdialog"
      title={`Anular ${scholarship.name}`}
      description={`Es para una beca cargada por error: ${memberName} pasa a deber lo que la beca cubría y no pagó. Si la beca terminó, usá Finalizar.`}
      busy={saving}
      onClose={onCancel}
    >
      {error ? <p className="form-alert" role="alert">{error}</p> : null}
      <div className="modal__actions">
        <button type="button" className="button button--danger" disabled={saving} onClick={onConfirm}>{saving ? 'Anulando…' : 'Anular beca'}</button>
        <button type="button" className="button button--secondary" disabled={saving} onClick={onCancel}>Cancelar</button>
      </div>
    </ModalDialog>
  );
}
