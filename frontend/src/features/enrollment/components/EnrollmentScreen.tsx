import { useRef, useState } from 'react';
import { catalogCategories, type CategoryCatalog } from '../../categories/hooks/useCategoryCatalog';
import { catalogDisciplines, type DisciplineCatalog } from '../../disciplines/hooks/useDisciplineCatalog';
import { MemberForm } from '../../members/components/MemberForm';
import { emptyConsentDraft, localizeConsentError, validateConsentDraft, type ConsentDraft } from '../../members/consent/consent-draft';
import { describeError } from '../../members/hooks/useMemberDetail';
import { registerEnrollment } from '../services/enrollment-api';
import { ApiError, fetchMembers } from '../../members/services/members-api';
import type { Member } from '../../members/types/member';
import { isCategoryErrorField } from '../../members/utils/member-category';
import { emptyMemberForm, validateMemberForm, type FieldErrors, type MemberFormValues } from '../../members/utils/member-validation';
import type { Charge, ChargeConcept, Payment, PaymentMethod } from '../../payments/types/payment';
import { describePaymentError, newRequestId } from '../../payments/utils/payment-format';
import { EnrollmentDone } from './EnrollmentDone';
import { EnrollmentPaymentStep } from './EnrollmentPaymentStep';
import { EnrollmentSteps, type EnrollmentStep } from './EnrollmentSteps';

interface EnrollmentScreenProps {
  today: string;
  /** Discipline catalog shared by the members screens. */
  catalog: DisciplineCatalog;
  /** Category catalog shared by the members screens. */
  categoryCatalog: CategoryCatalog;
  /** Called with the new member once it is saved and its enrollment collected. */
  onSaved: (member: Member) => void;
  onCancel: () => void;
}

type Step = EnrollmentStep;

const STEP_TITLE: Record<Step, string> = {
  data: 'Paso 1 de 3 · Datos',
  disciplines: 'Paso 2 de 3 · Disciplinas',
  payment: 'Paso 3 de 3 · Cobro',
};

const DUPLICATE_DNI = 'Ya existe un socio con ese DNI.';
const CATEGORIES_CHANGED = 'Las categorías cambiaron mientras cargabas el alta. Revisalas y continuá.';

interface DataFailure {
  fieldErrors: FieldErrors;
  message?: string;
}

// The server priced these lines, so the payment names exactly them; surcharge lines are derived, not requested.
function conceptsFrom(charge: Charge): ChargeConcept[] {
  return charge.lines.flatMap((line): ChargeConcept[] => {
    if (line.kind === 'enrollment') return [{ kind: 'enrollment' }];
    if (line.kind === 'socialFee') return [{ kind: 'socialFee', period: line.period }];
    if (line.kind === 'activityFee') return [{ kind: 'activityFee', period: line.period, disciplineId: line.disciplineId ?? '' }];
    if (line.kind === 'classPass') return [{ kind: 'classPass', period: line.period, disciplineId: line.disciplineId ?? '', quantity: line.quantity ?? 0 }];
    return [];
  });
}

/**
 * Container of the member enrollment: data, disciplines and collection in three steps. Everything the
 * secretary entered is kept in one draft, so going back never loses it. Nothing is saved until the last
 * step: the member is created first (its memberships follow from its disciplines) and then collected.
 */
export function EnrollmentScreen({ today, catalog, categoryCatalog, onSaved, onCancel }: EnrollmentScreenProps) {
  const [step, setStep] = useState<Step>('data');
  const [draft, setDraft] = useState<MemberFormValues>(() => emptyMemberForm(today));
  // The consent to the processing of personal data is asked in the data step; a member cannot be registered without it.
  const [consent, setConsent] = useState<ConsentDraft>(() => emptyConsentDraft(today));
  const [dataFailure, setDataFailure] = useState<DataFailure>();
  // Someone changed the categories while this enrollment was being loaded: the step is shown again with the new ones.
  const [categoriesChanged, setCategoriesChanged] = useState(false);
  const [checking, setChecking] = useState(false);
  const [saving, setSaving] = useState(false);
  // Set once the enrollment was collected: the receipt and the welcome are offered before leaving.
  const [done, setDone] = useState<{ member: Member; payment: Payment }>();
  const [paymentError, setPaymentError] = useState<string>();
  // One key for the collection of this enrollment: a retry after a failure can never charge twice.
  const requestId = useRef(newRequestId());

  if (catalog.state.phase !== 'ready') {
    return catalog.state.phase === 'loading' ? (
      <p className="card members-page__notice" role="status">
        Cargando disciplinas…
      </p>
    ) : (
      <div className="card members-page__notice members-page__notice--error" role="alert">
        <p>
          <strong>No se pudieron cargar las disciplinas.</strong> {catalog.state.message}
        </p>
        <div className="member-detail__actions">
          <button type="button" className="button button--secondary" onClick={catalog.retry}>
            Reintentar
          </button>
          <button type="button" className="button button--secondary" onClick={onCancel}>
            Cancelar
          </button>
        </div>
      </div>
    );
  }

  if (categoryCatalog.state.phase !== 'ready') {
    return categoryCatalog.state.phase === 'loading' ? (
      <p className="card members-page__notice" role="status">
        Cargando categorías…
      </p>
    ) : (
      <div className="card members-page__notice members-page__notice--error" role="alert">
        <p>
          <strong>No se pudieron cargar las categorías.</strong> {categoryCatalog.state.message}
        </p>
        <div className="member-detail__actions">
          <button type="button" className="button button--secondary" onClick={categoryCatalog.retry}>
            Reintentar
          </button>
          <button type="button" className="button button--secondary" onClick={onCancel}>
            Volver
          </button>
        </div>
      </div>
    );
  }

  const disciplines = catalogDisciplines(catalog);

  if (done) return <EnrollmentDone member={done.member} payment={done.payment} disciplines={disciplines} onFinish={() => onSaved(done.member)} />;

  // The DNI is checked here, before any money is taken; the server checks it again when the member is created.
  async function continueFromData(values: MemberFormValues) {
    setDraft(values);
    setDataFailure(undefined);
    setChecking(true);
    try {
      const dni = values.dni.replace(/[.\s]/g, '');
      const found = await fetchMembers({ search: dni, status: 'all' });
      if (found.some((member) => member.dni === dni)) {
        setDataFailure({ fieldErrors: { dni: DUPLICATE_DNI } });
        return;
      }
    } catch {
      // Could not check: the creation below reports a duplicate before anything is collected.
    } finally {
      setChecking(false);
    }
    setStep('disciplines');
  }

  async function confirm(method: PaymentMethod, charge: Charge, scholarshipTypeId?: string) {
    // Loaded by the time this runs: the gate below keeps the steps off screen until the categories are in.
    const input = validateMemberForm(draft, today, catalogCategories(categoryCatalog)).input;
    const consentInput = validateConsentDraft(consent, today).input;
    if (!input || !consentInput) {
      setStep('data');
      return;
    }
    setSaving(true);
    setPaymentError(undefined);
    try {
      // One request: the server stores the member and the collection together, and keeps neither when either fails.
      setDone(await registerEnrollment({ ...input, consent: consentInput }, { concepts: conceptsFrom(charge), method, requestId: requestId.current }, scholarshipTypeId));
    } catch (error) {
      setSaving(false);
      // The server marks the step that failed, because a refused charge and a duplicate DNI are both 409 and the
      // screen must not tell them apart by reading the message.
      if (error instanceof ApiError && error.stage === 'collection') {
        setPaymentError(describePaymentError(error));
      } else if (error instanceof ApiError && error.status === 409) {
        setDataFailure({ fieldErrors: { dni: DUPLICATE_DNI }, message: `No se pudo guardar. ${DUPLICATE_DNI}` });
        setStep('data');
      } else if (error instanceof ApiError && error.code === 'validation_error' && Object.keys(error.fieldErrors).some(isCategoryErrorField)) {
        // Loaded again, the disciplines step settles each category anew; the draft is kept.
        setCategoriesChanged(true);
        setStep('disciplines');
        categoryCatalog.retry();
      } else if (error instanceof ApiError && error.code === 'validation_error') {
        setDataFailure({ fieldErrors: localizeConsentError(error.fieldErrors), message: 'Revisá los datos ingresados.' });
        setStep('data');
      } else {
        setPaymentError(describeError(error));
      }
    }
  }

  return (
    <section className="card member-form-card member-form-card--members" aria-label="Alta de socio">
      <h2 className="member-form__title">Alta de socio</h2>
      <EnrollmentSteps current={step} />
      <p className="visually-hidden">{STEP_TITLE[step]}</p>

      {step === 'data' ? (
        <MemberForm
          key="data"
          mode="create"
          initialValues={draft}
          today={today}
          disciplines={disciplines}
          categories={categoryCatalog.state.categories}
          saving={checking}
          fieldErrors={dataFailure?.fieldErrors}
          submitError={dataFailure?.message}
          sections={['data']}
          consent={{ value: consent, onChange: setConsent }}
          submitLabel="Continuar"
          onContinue={continueFromData}
          onSubmit={() => undefined}
          onCancel={onCancel}
        />
      ) : null}

      {step === 'disciplines' ? (
        <MemberForm
          key="disciplines"
          mode="create"
          initialValues={draft}
          today={today}
          disciplines={disciplines}
          categories={categoryCatalog.state.categories}
          saving={false}
          submitError={categoriesChanged ? CATEGORIES_CHANGED : undefined}
          sections={['disciplines']}
          submitLabel="Continuar"
          onContinue={(values) => {
            setDraft(values);
            setCategoriesChanged(false);
            setStep('payment');
          }}
          onBack={(values) => {
            setDraft(values);
            setStep('data');
          }}
          onSubmit={() => undefined}
          onCancel={onCancel}
        />
      ) : null}

      {step === 'payment' ? (
        <EnrollmentPaymentStep
          disciplineIds={draft.disciplineIds}
          disciplines={disciplines}
          memberName={`${draft.firstName.trim()} ${draft.lastName.trim()}`}
          saving={saving}
          error={paymentError}
          onBack={() => setStep('disciplines')}
          onCancel={onCancel}
          onConfirm={confirm}
        />
      ) : null}
    </section>
  );
}
