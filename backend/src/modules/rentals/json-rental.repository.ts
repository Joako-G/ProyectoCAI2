import { createJsonStore } from '../../database/json-store.js';
import { isRealDate } from '../expenses/expense.validation.js';
import { PAYMENT_METHODS } from '../payments/payment.types.js';
import type { RentalRepository } from './rental.repository.js';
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
  // The list sorts and filters by comparing these as text, so a malformed one would silently misplace a row.
  if (!isPeriod(value.period) || typeof value.date !== 'string' || !isRealDate(value.date)) return false;
  if (!isOptionalText(value.transferReference)) return false;
  if (value.transferDate !== undefined && (typeof value.transferDate !== 'string' || !isRealDate(value.transferDate))) return false;
  if (value.annulment === undefined) return true;
  const { annulment } = value;
  return isRecord(annulment) && isText(annulment.reason) && isText(annulment.by) && isText(annulment.at);
}

const EMPTY: RentalData = { spaces: [], tenants: [], agreements: [], charges: [] };

export function createJsonRentalRepository(filePath: string): RentalRepository {
  const store = createJsonStore<RentalData>(filePath, EMPTY);

  // A parsed-but-wrong shape must never reach a mutation: writing back would destroy the file.
  function assertData(value: unknown): RentalData {
    const wellShaped =
      isRecord(value) &&
      Array.isArray(value.spaces) && value.spaces.every(isSpace) &&
      Array.isArray(value.tenants) && value.tenants.every(isTenant) &&
      Array.isArray(value.agreements) && value.agreements.every(isAgreement) &&
      Array.isArray(value.charges) && value.charges.every(isCharge);
    if (!wellShaped) {
      throw new Error(`Invalid rentals file ${filePath}: it must contain a JSON object with the spaces, tenants, agreements and charges`);
    }
    return value as unknown as RentalData;
  }

  return {
    read: async () => assertData(await store.read()),
    async mutate(change) {
      let result!: ReturnType<typeof change>['result'];
      await store.update((current) => {
        const outcome = change(assertData(current));
        result = outcome.result;
        return outcome.data;
      });
      return result;
    },
  };
}
