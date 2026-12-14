import { MAX_DNI_DIGITS } from '../../../utils/input-limits';
import { KIOSK_TEXT } from '../utils/kiosk-texts';

/** What the masked entry needs: how many digits were typed, never which ones. */
export interface KioskDniEntryView {
  count: number;
  canSubmit: boolean;
  locked: boolean;
  /** A line that says why the last try failed; it never contains the typed number. */
  error?: string;
  onDigit: (digit: string) => void;
  onBackspace: () => void;
  onClear: () => void;
  onSubmit: () => void;
  onCancel: () => void;
}

const DIGITS_1_TO_9 = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

/**
 * The on-screen numeric keypad of the masked DNI entry. The value is drawn only as dots: it is not in the text, the
 * labels or any live region, and this view is rendered outside the panel's `status` region.
 */
export function DniKeypad({ count, canSubmit, locked, error, resting, onDigit, onBackspace, onClear, onSubmit, onCancel }: KioskDniEntryView & { resting?: boolean }) {
  const text = KIOSK_TEXT.dniEntry;
  const key = (digit: string) => (
    // The key does not keep focus: otherwise a physical Enter right after a touch would press the same number again.
    <button key={digit} type="button" className="kiosk-key" disabled={locked} onMouseDown={(event) => event.preventDefault()} onClick={() => onDigit(digit)}>
      {digit}
    </button>
  );

  return (
    <div className="kiosk-view kiosk-view--dni" key="dni-entry" data-testid="kiosk-dni-entry">
      <div className="kiosk-mono kiosk-eyebrow">{text.label}</div>
      <h1 className="kiosk-title kiosk-title--result">{resting ? KIOSK_TEXT.idle.title : text.title}</h1>
      <div className="kiosk-dni__dots" role="img" aria-label={text.digits(count)} data-count={count}>
        {Array.from({ length: MAX_DNI_DIGITS }, (_, index) => (
          <span key={index} className={index < count ? 'kiosk-dni__dot kiosk-dni__dot--filled' : 'kiosk-dni__dot'} />
        ))}
      </div>
      <div className="kiosk-dni__message">
        {locked ? (
          <p className="kiosk-dni__error" role="alert">
            {text.locked}
          </p>
        ) : error ? (
          <p className="kiosk-dni__error" role="alert">
            {error}
          </p>
        ) : (
          <p className="kiosk-body">{resting ? text.restingBody : text.body}</p>
        )}
      </div>
      <div className="kiosk-keypad" role="group" aria-label={text.keypad}>
        {DIGITS_1_TO_9.map((digit) => key(digit))}
        <button type="button" className="kiosk-key kiosk-key--action" disabled={locked || count === 0} onClick={onClear}>
          {text.clear}
        </button>
        {key('0')}
        <button type="button" className="kiosk-key kiosk-key--action" disabled={locked || count === 0} onClick={onBackspace}>
          {text.backspace}
        </button>
      </div>
      <div className="kiosk-dni__actions">
        {resting && count === 0 ? null : (
          <button type="button" className="kiosk-button kiosk-button--ghost" onClick={onCancel}>
            {text.cancel}
          </button>
        )}
        <button type="button" className="kiosk-button kiosk-button--primary" disabled={!canSubmit} onClick={onSubmit}>
          {text.submit}
        </button>
      </div>
    </div>
  );
}
