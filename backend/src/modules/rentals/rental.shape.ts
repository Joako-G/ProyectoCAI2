import { isRealDate } from '../expenses/expense.validation.js';
import { PAYMENT_METHODS } from '../payments/payment.types.js';
import type { RentalData } from './rental.types.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const isText = (value: unknown): value is string => typeof value === 'string';
const isOptionalText = (value: unknown) => value === undefined || typeof value === 'string';
const isWholeAtLeastOne = (value: unknown) => Number.isSafeInteger(value) && (value as number) >= 1;
const isPeriod = (value: unknown) => typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);

function isSpace(value: unknown): boolean {
  return isRecord(value) && ['id', 'name', 'createdAt'].every((field) => isText(value[field])) && typeof value.active === 'boolean';
}

function isTenant(value: unknown): boolean {
  if (!isRecord(value) || !['id', 'name', 'createdAt'].every((field) => isText(value[field])) || typeof value.active !== 'boolean') return false;
  return isOptionalText(value.contact) && (value.taxId === undefined || (typeof value.taxId === 'string' && /^\d{7,11}$/.test(value.taxId)));
}

function isAgreement(value: unknown): boolean {
  return (
    isRecord(value) &&
    ['id', 'tenantId', 'spaceId', 'createdAt'].every((field) => isText(value[field])) &&
    typeof value.active === 'boolean' &&
    isWholeAtLeastOne(value.monthlyAmount)
  );
}

function isCharge(value: unknown): boolean {
  if (!isRecord(value)) return false;
  const textFields = ['id', 'requestId', 'tenantId', 'tenantName', 'spaceId', 'spaceName', 'createdBy', 'createdAt'];
  if (!textFields.every((field) => isText(value[field]))) return false;
  if (value.agreementId !== null && typeof value.agreementId !== 'string') return false;
  if (!isWholeAtLeastOne(value.receiptNumber) || !isWholeAtLeastOne(value.amount)) return false;
  if (!PAYMENT_METHODS.includes(value.method as never)) return false;
  // A malformed period or date would silently misplace a row in the list and the reports.
  if (!isPeriod(value.period) || typeof value.date !== 'string' || !isRealDate(value.date)) return false;
  if (!isOptionalText(value.transferReference)) return false;
  if (value.transferDate !== undefined && (typeof value.transferDate !== 'string' || !isRealDate(value.transferDate))) return false;
  if (value.annulment === undefined) return true;
  const { annulment } = value;
  return isRecord(annulment) && isText(annulment.reason) && isText(annulment.by) && isText(annulment.at);
}

/**
 * Checks what was read from a JSON file before anyone uses it (the importer): a parsed-but-wrong shape, or a row that
 * refers to a space, tenant or agreement the file does not hold, must never reach the database. `source` names where
 * it came from, for the message.
 */
export function assertRentalData(value: unknown, source: string): RentalData {
  const wellShaped =
    isRecord(value) &&
    Array.isArray(value.spaces) && value.spaces.every(isSpace) &&
    Array.isArray(value.tenants) && value.tenants.every(isTenant) &&
    Array.isArray(value.agreements) && value.agreements.every(isAgreement) &&
    Array.isArray(value.charges) && value.charges.every(isCharge);
  if (!wellShaped) {
    throw new Error(`Invalid rentals ${source}: it must contain a JSON object with the spaces, tenants, agreements and charges`);
  }
  const data = value as unknown as RentalData;
  const ids = (rows: ReadonlyArray<{ id: string }>) => new Set(rows.map((row) => row.id));
  const spaces = ids(data.spaces);
  const tenants = ids(data.tenants);
  const agreements = ids(data.agreements);
  const dangling = [
    ...data.agreements.flatMap((row) => [
      ...(tenants.has(row.tenantId) ? [] : [`agreement ${row.id} has an unknown tenant`]),
      ...(spaces.has(row.spaceId) ? [] : [`agreement ${row.id} has an unknown space`]),
    ]),
    ...data.charges.flatMap((row) => [
      ...(tenants.has(row.tenantId) ? [] : [`charge ${row.id} has an unknown tenant`]),
      ...(spaces.has(row.spaceId) ? [] : [`charge ${row.id} has an unknown space`]),
      ...(row.agreementId === null || agreements.has(row.agreementId) ? [] : [`charge ${row.id} has an unknown agreement`]),
    ]),
  ];
  if (dangling.length > 0) throw new Error(`Invalid rentals ${source}: ${dangling.join('; ')}`);
  return data;
}
