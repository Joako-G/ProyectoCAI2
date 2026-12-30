import { useState } from 'react';
import { FaceEnrollment } from '../../faces/components/FaceEnrollment';
import { DisciplineCatalogNotice } from '../../disciplines/components/DisciplineCatalogNotice';
import { catalogDisciplines, type DisciplineCatalog } from '../../disciplines/hooks/useDisciplineCatalog';
import { MemberScholarshipCard } from '../../scholarships/components/MemberScholarshipCard';
import { describeConsentError } from '../consent/consent-draft';
import { describeError, useMemberDetail } from '../hooks/useMemberDetail';
import { ApiError, deactivateMember, reactivateMember, recordConsent } from '../services/members-api';
import type { ConsentInput, Member } from '../types/member';
import { ConsentDialog } from './ConsentDialog';
import { MemberAccountCard } from './MemberAccountCard';
import { DeactivationDebtNote } from './DeactivationDebtNote';
import { MemberDeactivationHistory } from './MemberDeactivationHistory';
import { MemberDetail } from './MemberDetail';
import { DeactivateDialog, ReactivateDialog } from './MemberDialogs';
import { MemberPaymentHistory } from './MemberPaymentHistory';
import { MemberTrialClasses } from './MemberTrialClasses';

interface MemberDetailScreenProps {
  id: string;
  today: string;
  /** Discipline catalog used to name the member's disciplines; a failure is reported with a retry. */
  catalog: DisciplineCatalog;
  /** Whether to offer edit, deactivate and reactivate. */
  canWrite: boolean;
  /** Whether to show the face recognition block (the `faces:manage` capability). */
  canManageFaces?: boolean;
  /** Whether to show the account and scholarship cards (the `payments:read` capability). */
  canReadPayments?: boolean;
  onBack: () => void;
  onEdit: (id: string) => void;
}

type Dialog = 'deactivate' | 'reactivate' | 'consent' | null;

/** Container: loads the member and runs the deactivate / reactivate actions. */
export function MemberDetailScreen({ id, today, catalog, canWrite, canManageFaces = false, canReadPayments = false, onBack, onEdit }: MemberDetailScreenProps) {
  const { state, retry, replace } = useMemberDetail(id);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState<string>();
  // A scholarship changes what the member owes: a new key reads the account again.
  const [accountVersion, setAccountVersion] = useState(0);
  /** Message of an action that failed because the member changed or vanished; survives the refresh. */
  const [staleNotice, setStaleNotice] = useState<string>();

  function closeDialog() {
    setDialog(null);
    setActionError(undefined);
  }

  async function run(action: () => Promise<Member>) {
    setSaving(true);
    setActionError(undefined);
    setStaleNotice(undefined);
    try {
      replace(await action());
      setDialog(null);
    } catch (error) {
      if (error instanceof ApiError && (error.status === 409 || error.status === 404)) {
        // The member changed or was removed elsewhere: drop the dialog and reload the real state.
        setStaleNotice(error.message);
        setDialog(null);
        retry();
      } else {
        setActionError(describeError(error));
      }
    } finally {
      setSaving(false);
    }
  }

  // A second consent is refused by the server (409): the record is reloaded and the secretary is told in Spanish.
  async function saveConsent(memberId: string, input: ConsentInput) {
    setSaving(true);
    setActionError(undefined);
    setStaleNotice(undefined);
    try {
      replace(await recordConsent(memberId, input));
      setDialog(null);
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        setStaleNotice(describeConsentError(error.message));
        setDialog(null);
        retry();
      } else if (error instanceof ApiError && error.fieldErrors.consent) {
        setActionError(describeConsentError(error.fieldErrors.consent));
      } else {
        setActionError(describeError(error));
      }
    } finally {
      setSaving(false);
    }
  }

  if (state.phase === 'loading') {
    return (
      <div className="member-record">
        <p className="card members-page__notice" role="status">
          Cargando socio…
        </p>
      </div>
    );
  }

  if (state.phase === 'error') {
    return (
      <div className="member-record">
        <div className="card members-page__notice members-page__notice--error" role="alert">
          <p>
            <strong>No se pudo cargar el socio.</strong> {state.message}
          </p>
          <div className="member-detail__actions">
            <button
              type="button"
              className="button button--secondary"
              onClick={() => {
                setStaleNotice(undefined);
                retry();
              }}
            >
              Reintentar
            </button>
            <button type="button" className="button button--secondary" onClick={onBack}>
              Volver al listado
            </button>
          </div>
        </div>
      </div>
    );
  }

  const { member } = state;
  const memberName = `${member.firstName} ${member.lastName}`;

  // An inactive member has no face (deleted on deactivation, cannot be enrolled) and no running account to show.
  const showFaces = canManageFaces && member.status === 'active';
  const showAccount = canReadPayments && member.status === 'active';

  return (
    <div className="member-record">
      {staleNotice ? (
        <p className="form-alert" role="alert">
          {staleNotice}
        </p>
      ) : null}
      <DisciplineCatalogNotice catalog={catalog} />
      <div className={`member-record__grid${showFaces || showAccount ? '' : ' member-record__grid--single'}`}>
        <MemberDetail
          member={member}
          today={today}
          disciplines={catalogDisciplines(catalog)}
          onBack={onBack}
          canWrite={canWrite}
          onEdit={() => onEdit(member.id)}
          onDeactivate={() => setDialog('deactivate')}
          onReactivate={() => setDialog('reactivate')}
          onRecordConsent={() => setDialog('consent')}
        />
        {showFaces || showAccount ? (
          <div className="member-record__side">
            {showAccount ? <MemberAccountCard key={accountVersion} memberId={member.id} dni={member.dni} /> : null}
            {showAccount ? (
              <MemberScholarshipCard memberId={member.id} memberName={memberName} period={today.slice(0, 7)} canWrite={canWrite} onChanged={() => setAccountVersion((current) => current + 1)} />
            ) : null}
            {showFaces ? <FaceEnrollment memberId={member.id} /> : null}
          </div>
        ) : null}
      </div>
      {canReadPayments ? <MemberPaymentHistory memberId={member.id} disciplines={catalogDisciplines(catalog)} /> : null}
      {/* Deactivating and reactivating change it, so each status reads it again. */}
      {canReadPayments ? <MemberDeactivationHistory key={member.status} memberId={member.id} /> : null}
      {canReadPayments ? <MemberTrialClasses dni={member.dni} /> : null}
      {dialog === 'deactivate' ? (
        <DeactivateDialog
          memberName={memberName}
          saving={saving}
          error={actionError}
          onCancel={closeDialog}
          debt={canReadPayments ? <DeactivationDebtNote memberId={member.id} /> : undefined}
          onConfirm={(reason) => run(() => deactivateMember(member.id, reason))}
        />
      ) : null}
      {dialog === 'consent' ? (
        <ConsentDialog
          memberName={memberName}
          today={today}
          saving={saving}
          error={actionError}
          onCancel={closeDialog}
          onConfirm={(input) => saveConsent(member.id, input)}
        />
      ) : null}
      {dialog === 'reactivate' ? (
        <ReactivateDialog
          memberName={memberName}
          saving={saving}
          error={actionError}
          onCancel={closeDialog}
          onConfirm={(mistake) => run(() => reactivateMember(member.id, mistake))}
        />
      ) : null}
    </div>
  );
}
