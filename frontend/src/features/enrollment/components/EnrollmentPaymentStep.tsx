import { useEffect, useMemo, useState } from 'react';
import type { Discipline } from '../../disciplines/types/discipline';
import { formatPesos } from '../../pricing/utils/pricing-format';
import { previewEnrollment } from '../../payments/services/payments-api';
import type { Charge, ClassSelection, EnrollmentPreview, PaymentMethod } from '../../payments/types/payment';
import { ClassPassOption } from './ClassPassOption';
import { describePaymentError, lineLabel, PAYMENT_METHODS } from '../../payments/utils/payment-format';

interface EnrollmentPaymentStepProps {
  disciplineIds: string[];
  disciplines: Discipline[];
  memberName: string;
  saving: boolean;
  error?: string;
  onBack: () => void;
  onCancel: () => void;
  onConfirm: (method: PaymentMethod, charge: Charge) => void;
}

/** What is being priced: the month of the chosen disciplines, or `classes` of each instead. */
interface Selection {
  disciplineIds: string[];
  classes?: ClassSelection[];
}

/** Last step: what the secretary must collect, the payment method and the button that creates the member. */
export function EnrollmentPaymentStep({
  disciplineIds,
  disciplines,
  memberName,
  saving,
  error,
  onBack,
  onCancel,
  onConfirm,
}: EnrollmentPaymentStepProps) {
  // Undefined while the month is charged. By class, every chosen discipline starts at one class and never goes below.
  const [quantities, setQuantities] = useState<Record<string, number>>();
  const selection = useMemo<Selection>(
    () => ({
      disciplineIds,
      ...(quantities ? { classes: disciplineIds.map((disciplineId) => ({ disciplineId, quantity: quantities[disciplineId] ?? 1 })) } : {}),
    }),
    [disciplineIds, quantities],
  );
  const [preview, setPreview] = useState<EnrollmentPreview>();
  // The answer names the selection it belongs to: until the current one is priced nothing can be collected, so the
  // secretary never confirms a total that is not the one on screen.
  const [answered, setAnswered] = useState<{ selection: Selection; error?: string }>();
  const [method, setMethod] = useState<PaymentMethod | ''>('');

  useEffect(() => {
    const controller = new AbortController();
    previewEnrollment(selection.disciplineIds, controller.signal, selection.classes).then(
      (result) => {
        if (controller.signal.aborted) return;
        setPreview(result);
        setAnswered({ selection });
      },
      (caught: unknown) => {
        if (!controller.signal.aborted) setAnswered({ selection, error: describePaymentError(caught) });
      },
    );
    return () => controller.abort();
  }, [selection]);

  const current = answered?.selection === selection ? answered : undefined;
  const previewError = current?.error;
  // The last total stays on screen while a new one is computed, marked as busy, so the page does not jump.
  const charge = previewError ? undefined : preview;
  const ready = current !== undefined && !previewError;

  return (
    <div className="member-form member-form--desk">
      <p className="member-form__hint">
        Cobrá {memberName} lo que se detalla y recién después presioná Crear socio.
      </p>

      {/* A failure stores nothing, member included, so there is never a half-saved alta to pick up: pressing again
          starts clean. The idempotency key of the collection is what keeps a retry from charging twice. */}
      {error ? <p className="form-alert" role="alert">{error}</p> : null}
      {previewError ? <p className="form-alert" role="alert">{previewError}</p> : null}
      {!charge && !previewError ? <p className="members-page__notice" role="status">Calculando el total…</p> : null}

      {/* Also kept while it is chosen: if the offer ended meanwhile, unticking it is the way back to the month. */}
      {preview?.classPrice !== undefined || quantities ? (
        <ClassPassOption
          disciplineIds={disciplineIds}
          disciplines={disciplines}
          price={preview?.classPrice}
          quantities={quantities}
          disabled={saving}
          onChange={setQuantities}
        />
      ) : null}

      {charge ? (
        <>
          <table className="members-table payments-preview" aria-busy={!ready}>
            <caption className="visually-hidden">Detalle del cobro</caption>
            <thead>
              <tr className="table-head">
                <th scope="col">Concepto</th>
                <th scope="col">Importe</th>
              </tr>
            </thead>
            <tbody>
              {charge.lines.map((line, index) => (
                // A line has no identity besides its position in the server's answer.
                <tr key={index}>
                  <td>{lineLabel(line, disciplines)}</td>
                  <td>{formatPesos(line.amount)}</td>
                </tr>
              ))}
              <tr className="receipt__total">
                <th scope="row">Total</th>
                <td>{formatPesos(charge.total)}</td>
              </tr>
            </tbody>
          </table>
          <div className="segmented" role="radiogroup" aria-label="Medio de pago">
            {PAYMENT_METHODS.map((option) => (
              <label key={option.value} className="segmented__option">
                <input type="radio" name="enrollment-payment-method" value={option.value} checked={method === option.value} disabled={saving} onChange={() => setMethod(option.value)} />
                <span>{option.label}</span>
              </label>
            ))}
          </div>
        </>
      ) : null}

      <div className="member-form__actions">
        <button type="button" className="button button--secondary member-form__cancel" disabled={saving} onClick={onCancel}>
          Cancelar
        </button>
        <button type="button" className="button button--secondary" disabled={saving} onClick={onBack}>
          Volver
        </button>
        <button type="button" className="button button--primary" disabled={!ready || !method || saving} onClick={() => ready && charge && method && onConfirm(method, charge)}>
          {saving ? 'Guardando…' : 'Crear socio'}
        </button>
      </div>
    </div>
  );
}
