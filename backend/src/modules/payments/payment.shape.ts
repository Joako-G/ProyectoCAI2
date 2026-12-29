import { CHARGE_LINE_KINDS } from './charge.types.js';
import { PERIOD_PATTERN } from './pricing.js';
import { PAYMENT_METHODS, type Payment } from './payment.types.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isWellShapedLine(line: Record<string, unknown>): boolean {
  if (!CHARGE_LINE_KINDS.includes(line.kind as never)) return false;
  if (typeof line.period !== 'string' || !PERIOD_PATTERN.test(line.period)) return false;
  if (!Number.isSafeInteger(line.amount) || (line.amount as number) < 0) return false;
  if (line.kind === 'classPass') {
    if (!Number.isSafeInteger(line.quantity) || (line.quantity as number) < 1) return false;
    if (!Number.isSafeInteger(line.disciplineAmount) || (line.disciplineAmount as number) < 0 || (line.disciplineAmount as number) > (line.amount as number)) return false;
  }
  const needsDiscipline = line.kind === 'activityFee' || line.kind === 'activitySurcharge' || line.kind === 'classPass';
  return !needsDiscipline || (typeof line.disciplineId === 'string' && line.disciplineId !== '');
}

function isWellShaped(value: unknown): value is Payment {
  if (!isRecord(value)) return false;
  const textFields = ['id', 'memberId', 'paymentDate', 'createdBy', 'createdAt'];
  if (!textFields.every((field) => typeof value[field] === 'string')) return false;
  if (!Number.isSafeInteger(value.receiptNumber) || (value.receiptNumber as number) < 1) return false;
  if (!Number.isSafeInteger(value.total)) return false;
  if (!PAYMENT_METHODS.includes(value.method as never)) return false;
  if (!Array.isArray(value.lines) || !value.lines.every((line) => isRecord(line) && isWellShapedLine(line))) return false;
  if (value.requestId !== undefined && typeof value.requestId !== 'string') return false;
  if (value.annulment === undefined) return true;
  const { annulment } = value;
  return (
    isRecord(annulment) &&
    typeof annulment.reason === 'string' &&
    typeof annulment.annulledBy === 'string' &&
    typeof annulment.annulledAt === 'string'
  );
}

/**
 * Checks what was read from a JSON file before anyone uses it (the importer): a parsed-but-wrong shape must never
 * reach the database. `source` names where it came from, for the message.
 */
export function assertPayments(value: unknown, source: string): Payment[] {
  if (!Array.isArray(value) || !value.every(isWellShaped)) {
    throw new Error(`Invalid payments ${source}: it must contain a JSON array of payments`);
  }
  return value;
}
