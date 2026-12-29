import { afterEach, describe, expect, it } from 'vitest';
import { owedConcepts } from '../../src/modules/payments/account.js';
import { calculateCharge, MAX_CLASSES } from '../../src/modules/payments/charge.js';
import type { ChargeConcept, ChargeInput } from '../../src/modules/payments/charge.types.js';
import {
  classPriceOn,
  DEFAULT_CLASS_PASS_RULE,
  DEFAULT_PRORATION_RULE,
  DEFAULT_SURCHARGE_TIERS,
  DEFAULT_TARIFF,
  disciplineShare,
} from '../../src/modules/payments/pricing.js';
import { ConflictError, ValidationError } from '../../src/shared/errors.js';
import { ACTOR, MEMBER_ID, membership, trackContexts } from './payment.helpers.js';

const contexts = trackContexts();
afterEach(() => contexts.cleanup());

const PRICE = 10_000;
const TARIFF = { ...DEFAULT_TARIFF, classPrice: PRICE };
const at = (date: string) => () => new Date(`${date}T15:00:00Z`);
const classes = (disciplineId: string, quantity: number, period = '2026-12'): ChargeConcept => ({ kind: 'classPass', period, disciplineId, quantity });
const enrollment: ChargeConcept = { kind: 'enrollment' };

function charge(concepts: ChargeConcept[], overrides: Partial<ChargeInput> = {}) {
  return calculateCharge({
    tariffs: [TARIFF],
    surchargeTiers: DEFAULT_SURCHARGE_TIERS,
    prorationRule: DEFAULT_PRORATION_RULE,
    classPassRule: DEFAULT_CLASS_PASS_RULE,
    paymentDate: '2026-12-29',
    registration: { enrollmentDate: '2026-12-29' },
    concepts,
    ...overrides,
  });
}

describe('classPriceOn: when enrolling by class is offered', () => {
  it.each([
    ['2026-12-26', undefined],
    ['2026-12-27', PRICE],
    ['2026-12-31', PRICE],
    ['2026-11-25', undefined],
    ['2026-11-26', PRICE],
    // February decides by its own length, leap years included.
    ['2027-02-23', undefined],
    ['2027-02-24', PRICE],
    ['2028-02-24', undefined],
    ['2028-02-25', PRICE],
  ])('with the last 5 days, %s answers %s', (date, expected) => {
    expect(classPriceOn([TARIFF], DEFAULT_CLASS_PASS_RULE, date)).toBe(expected);
  });

  it('follows the number of days the club sets', () => {
    expect(classPriceOn([TARIFF], { lastDays: 1, disciplinePercent: 50 }, '2026-12-30')).toBeUndefined();
    expect(classPriceOn([TARIFF], { lastDays: 1, disciplinePercent: 50 }, '2026-12-31')).toBe(PRICE);
    expect(classPriceOn([TARIFF], { lastDays: 31, disciplinePercent: 50 }, '2026-12-01')).toBe(PRICE);
  });

  it('is not offered while the tariff in force has no class price', () => {
    expect(classPriceOn([DEFAULT_TARIFF], DEFAULT_CLASS_PASS_RULE, '2026-12-29')).toBeUndefined();
  });
});

describe('disciplineShare', () => {
  it('rounds half up to whole pesos and leaves the rest to the club', () => {
    expect(disciplineShare(20_000, DEFAULT_CLASS_PASS_RULE)).toBe(10_000);
    expect(disciplineShare(10_001, DEFAULT_CLASS_PASS_RULE)).toBe(5_001);
    expect(disciplineShare(10_000, { lastDays: 5, disciplinePercent: 0 })).toBe(0);
  });
});

describe('calculateCharge: classes', () => {
  it('charges the enrollment in full plus each discipline\'s classes, never prorated nor surcharged', () => {
    const result = charge([enrollment, classes('basket', 2), classes('gym', 1)]);
    expect(result.lines).toEqual([
      { kind: 'enrollment', period: '2026-12', amount: TARIFF.enrollment },
      { kind: 'classPass', period: '2026-12', disciplineId: 'basket', amount: 20_000, quantity: 2, disciplineAmount: 10_000 },
      { kind: 'classPass', period: '2026-12', disciplineId: 'gym', amount: 10_000, quantity: 1, disciplineAmount: 5_000 },
    ]);
    expect(result.total).toBe(TARIFF.enrollment + 30_000);
  });

  it.each([0, -1, 1.5, MAX_CLASSES + 1, '2', undefined])('refuses %s classes', (quantity) => {
    expect(() => charge([enrollment, classes('basket', quantity as number)])).toThrow(ValidationError);
  });

  it.each<[string, ChargeConcept[]]>([
    ['the social fee of the month', [enrollment, classes('basket', 1), { kind: 'socialFee', period: '2026-12' }]],
    ['an activity fee of the month', [enrollment, classes('basket', 1), { kind: 'activityFee', period: '2026-12', disciplineId: 'gym' }]],
    ['the same discipline twice', [enrollment, classes('basket', 1), classes('basket', 2)]],
    ['no enrollment', [classes('basket', 1)]],
    ['another month', [enrollment, classes('basket', 1, '2027-01')]],
  ])('refuses classes with %s', (_label, concepts) => {
    expect(() => charge(concepts)).toThrow(ValidationError);
  });

  it('refuses classes outside a first-time registration', () => {
    expect(() => charge([classes('basket', 1)], { registration: undefined })).toThrow(ValidationError);
  });

  it('answers a conflict once the window is closed or the price is gone', () => {
    const early = { paymentDate: '2026-12-26', registration: { enrollmentDate: '2026-12-26' } };
    expect(() => charge([enrollment, classes('basket', 1)], early)).toThrow(ConflictError);
    expect(() => charge([enrollment, classes('basket', 1)], { tariffs: [DEFAULT_TARIFF] })).toThrow(ConflictError);
  });
});

/** A member born on 2026-12-29 in the given disciplines, with a class price in force. */
async function newMember(disciplineIds: string[] = ['basket'], date = '2026-12-29') {
  let now = at(date);
  const context = await contexts.create({ now: () => now(), memberships: disciplineIds.map((id) => membership(id, date)) });
  await context.pricing.addTariff({ ...TARIFF, effectiveFrom: date.slice(0, 7) }, ACTOR);
  return {
    ...context,
    moveTo(next: string) {
      now = at(next);
    },
    collect: (concepts: ChargeConcept[], requestId?: string) =>
      context.service.register(MEMBER_ID, { concepts, method: 'cash', registration: {}, ...(requestId ? { requestId } : {}) }, ACTOR),
  };
}

describe('enrolling by class', () => {
  it('leaves the member up to date, owing neither the social nor the activity fee of that month', async () => {
    const { service, collect } = await newMember(['basket', 'gym']);
    const payment = await collect([enrollment, classes('basket', 2), classes('gym', 1)]);
    expect(payment.registration).toEqual({ enrollmentDate: '2026-12-29', byClass: true });
    const account = await service.account(MEMBER_ID);
    expect(account).toMatchObject({ standing: 'up_to_date', unpaidPeriodCount: 0, owed: [] });
  });

  it('owes the next month in full', async () => {
    const { service, collect, moveTo } = await newMember();
    await collect([enrollment, classes('basket', 2)]);
    moveTo('2027-01-05');
    const account = await service.account(MEMBER_ID);
    expect(account.owed).toEqual([
      { period: '2027-01', concepts: [{ kind: 'socialFee', period: '2027-01' }, { kind: 'activityFee', period: '2027-01', disciplineId: 'basket' }] },
    ]);
  });

  it('refuses to leave a discipline out, or to charge classes of one the member does not have', async () => {
    const { collect, repository } = await newMember(['basket', 'gym']);
    await expect(collect([enrollment, classes('basket', 2)])).rejects.toBeInstanceOf(ValidationError);
    await expect(collect([enrollment, classes('basket', 2), classes('gym', 1), classes('judo', 1)])).rejects.toBeInstanceOf(ValidationError);
    expect(await repository.list()).toEqual([]);
  });

  it('answers a retry with the same payment, and refuses the same key for another number of classes', async () => {
    const { collect, repository } = await newMember();
    const first = await collect([enrollment, classes('basket', 2)], 'request-0001');
    expect((await collect([enrollment, classes('basket', 2)], 'request-0001')).id).toBe(first.id);
    await expect(collect([enrollment, classes('basket', 3)], 'request-0001')).rejects.toBeInstanceOf(ConflictError);
    expect(await repository.list()).toHaveLength(1);
  });

  it('owes the month again when the payment is annulled', async () => {
    const { service, collect } = await newMember();
    const payment = await collect([enrollment, classes('basket', 2)]);
    await service.annul(payment.id, 'Error de carga', ACTOR);
    expect((await service.account(MEMBER_ID)).owed[0]?.concepts).toHaveLength(2);
  });

  it('settles only the disciplines whose classes were paid', () => {
    const owed = owedConcepts({
      member: { id: MEMBER_ID, status: 'active' },
      firstPeriod: '2026-12',
      asOf: '2026-12-29',
      memberships: [membership('basket', '2026-12-29'), membership('gym', '2026-12-29')],
      payments: [
        {
          id: 'p1', receiptNumber: 1, memberId: MEMBER_ID, method: 'cash', paymentDate: '2026-12-29', total: 20_000, createdBy: ACTOR, createdAt: '2026-12-29T15:00:00.000Z',
          registration: { enrollmentDate: '2026-12-29', byClass: true },
          lines: [{ kind: 'classPass', period: '2026-12', disciplineId: 'basket', amount: 20_000, quantity: 2, disciplineAmount: 10_000 }],
        },
      ],
    });
    expect(owed).toEqual([{ period: '2026-12', concepts: [{ kind: 'activityFee', period: '2026-12', disciplineId: 'gym' }] }]);
  });
});

describe('enrollment preview by class', () => {
  it('says what a class costs only on the days it is offered', async () => {
    const { service, moveTo } = await newMember(['basket'], '2026-12-26');
    expect(await service.previewEnrollment(['basket'])).not.toHaveProperty('classPrice');
    moveTo('2026-12-27');
    expect(await service.previewEnrollment(['basket'])).toMatchObject({ classPrice: PRICE });
  });

  it('prices the enrollment and the classes instead of the month, the same the registration collects', async () => {
    const { service, collect } = await newMember(['basket', 'gym']);
    const preview = await service.previewEnrollment(['basket', 'gym'], [{ disciplineId: 'gym', quantity: 1 }, { disciplineId: 'basket', quantity: 2 }]);
    expect(preview.lines.map(({ kind, disciplineId, quantity }) => [kind, disciplineId, quantity])).toEqual([
      ['enrollment', undefined, undefined],
      ['classPass', 'basket', 2],
      ['classPass', 'gym', 1],
    ]);
    const payment = await collect([enrollment, classes('basket', 2), classes('gym', 1)]);
    expect(payment.total).toBe(preview.total);
  });

  it.each<[string, unknown]>([
    ['zero classes', [{ disciplineId: 'basket', quantity: 0 }]],
    ['a discipline that was not chosen', [{ disciplineId: 'judo', quantity: 1 }]],
    ['no classes', []],
    ['a repeated discipline', [{ disciplineId: 'basket', quantity: 1 }, { disciplineId: 'basket', quantity: 1 }]],
    ['something that is not a list', 'basket'],
    ['an empty entry', [null]],
  ])('rejects %s', async (_label, selection) => {
    const { service } = await newMember();
    await expect(service.previewEnrollment(['basket'], selection as never)).rejects.toBeInstanceOf(ValidationError);
  });
});
