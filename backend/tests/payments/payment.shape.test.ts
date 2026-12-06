import { describe, expect, it } from 'vitest';
import { assertPayments } from '../../src/modules/payments/payment.shape.js';
import { payment } from './payment.contract.js';

describe('payment file shape', () => {
  const goodLine = { kind: 'socialFee', period: '2026-10', amount: 20_000 };

  it('accepts a list of well-formed payments, annulled and registration ones included', () => {
    const list = [
      payment(),
      payment({ id: 'pay-2', receiptNumber: 2, requestId: 'request-0001', registration: { enrollmentDate: '2026-10-05' } }),
      payment({ id: 'pay-3', receiptNumber: 3, annulment: { reason: 'Mistake', annulledBy: 'user-head', annulledAt: '2026-10-06T10:00:00.000Z' } }),
    ];
    expect(assertPayments(list, 'file x')).toEqual(list);
  });

  it.each([
    ['an object', { payments: [] }],
    ['a payment without a receipt number', { ...payment(), receiptNumber: undefined }],
    ['a receipt number below 1', { ...payment(), receiptNumber: 0 }],
    ['an unknown method', { ...payment(), method: 'cheque' }],
    ['a text total', { ...payment(), total: 'free' }],
    ['a half annulment', { ...payment(), annulment: { reason: 'x' } }],
  ])('refuses %s, naming the source', (_name, value) => {
    expect(() => assertPayments(value, 'file payments.json')).toThrow(/Invalid payments file payments\.json/);
  });

  it.each([
    ['an unknown kind', { ...goodLine, kind: 'bogus' }],
    ['a malformed period', { ...goodLine, period: '2026-13' }],
    ['a decimal amount', { ...goodLine, amount: 100.5 }],
    ['a negative amount', { ...goodLine, amount: -1 }],
    ['an activity fee without a discipline', { kind: 'activityFee', period: '2026-10', amount: 20_000 }],
  ])('refuses a line with %s', (_name, line) => {
    expect(() => assertPayments([{ ...payment(), lines: [line] }], 'file x')).toThrow(/Invalid payments file x/);
  });

  it('accepts an activity fee line with its discipline', () => {
    const lines = [goodLine, { kind: 'activityFee', period: '2026-10', amount: 20_000, disciplineId: 'basket' }];
    expect(assertPayments([{ ...payment(), lines }], 'file x')).toHaveLength(1);
  });
});
