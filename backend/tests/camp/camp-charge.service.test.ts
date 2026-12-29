import { describe, expect, it } from 'vitest';
import { ConflictError, NotFoundError, ValidationError } from '../../src/shared/errors.js';
import { chargeBody, createChargeContext, DAILY_RATE, enrollmentBody, NOW, setDiscount, setPrice } from './enrollment.helpers.js';

const ACTOR = 'user-secretary';
const MEMBER = { id: 'member-1', dni: '50111222', status: 'active' as const };

async function enrolled(members: Parameters<typeof createChargeContext>[0] = [], overrides: Record<string, unknown> = {}) {
  const context = await createChargeContext(members);
  const enrollment = await context.service.create(enrollmentBody(overrides), ACTOR);
  context.recorded.length = 0;
  return { ...context, enrollment };
}

describe('camp charge service', () => {
  it('charges the list price of the modality with snapshots, a receipt number and an audit without values', async () => {
    const { charges, enrollment, recorded } = await enrolled();
    const charge = await charges.charge(chargeBody(enrollment.id), ACTOR);
    expect(charge).toEqual({
      id: expect.any(String),
      receiptNumber: 1,
      requestId: 'camp-request-1',
      enrollmentId: enrollment.id,
      childName: 'Mora Sintética',
      dni: '50111222',
      modality: 'fortnight',
      modalityName: 'Quincena',
      turno: 'morning',
      startsOn: '2027-01-04',
      endsOn: '2027-01-18',
      listPrice: 120_000,
      discount: 'none',
      discountAmount: 0,
      amount: 120_000,
      method: 'transfer',
      date: '2026-12-23',
      createdBy: ACTOR,
      createdAt: NOW.toISOString(),
    });
    expect(await charges.getById(charge.id)).toEqual(charge);
    expect(recorded).toEqual([{ actorId: ACTOR, action: 'create', entityType: 'camp_charge', entityId: charge.id }]);
  });

  it.each([
    ['week', 'none', 'transfer', 70_000, 0],
    ['week', 'member', 'transfer', 70_000, 20_000],
    ['fortnight', 'member', 'transfer', 120_000, 20_000],
    ['month', 'member', 'transfer', 220_000, 20_000],
    ['month', 'agreement', 'debit', 220_000, 44_000],
    ['fortnight', 'cash', 'cash', 120_000, 5_000],
  ])('takes one discount: %s with %s', async (modality, discount, method, listPrice, discountAmount) => {
    const { charges, enrollment } = await enrolled([MEMBER], { modality });
    const charge = await charges.charge(chargeBody(enrollment.id, { discount, method }), ACTOR);
    expect(charge).toMatchObject({ listPrice, discount, discountAmount, amount: listPrice - discountAmount });
  });

  it('charges the whole week to a child who starts three days before the season ends', async () => {
    const { charges, enrollment } = await enrolled([], { modality: 'week', startsOn: '2027-02-24' });
    expect(enrollment.endsOn).toBe('2027-02-28');
    await expect(charges.charge(chargeBody(enrollment.id, { discount: 'none', method: 'transfer' }), ACTOR)).resolves.toMatchObject({ modality: 'week', endsOn: '2027-02-28', amount: 70_000 });
  });

  // The project's percentage rounding: half a peso goes up.
  it('rounds the agreement percentage to whole pesos, half up', async () => {
    const { charges, enrollment, season } = await enrolled();
    setPrice(season, 'fortnight', 1_005);
    setDiscount(season, 'agreement', 10);
    await expect(charges.charge(chargeBody(enrollment.id, { discount: 'agreement' }), ACTOR)).resolves.toMatchObject({ discountAmount: 101, amount: 904 });
  });

  it.each([
    ['the child is not linked to a member', []],
    ['the linked member is inactive at charge time', [{ ...MEMBER, status: 'inactive' as const }]],
  ])('refuses the member discount when %s', async (_label, members) => {
    const { charges, enrollment, recorded } = await enrolled(members);
    await expect(charges.charge(chargeBody(enrollment.id, { discount: 'member' }), ACTOR)).rejects.toBeInstanceOf(ConflictError);
    expect(await charges.list()).toEqual([]);
    expect(recorded).toEqual([]);
  });

  it.each([
    ['cash with a transfer', { discount: 'cash', method: 'transfer' }, 'discount'],
    ['two discounts', { discount: ['member', 'cash'] }, 'discount'],
    ['no discount field', { discount: undefined }, 'discount'],
    ['an unknown method', { method: 'cheque' }, 'method'],
    ['a short request id', { requestId: 'x' }, 'requestId'],
    ['no enrollment', { enrollmentId: ' ' }, 'enrollmentId'],
  ])('refuses %s', async (_label, override, field) => {
    const { charges, enrollment } = await enrolled();
    await expect(charges.charge(chargeBody(enrollment.id, override), ACTOR)).rejects.toMatchObject({ fieldErrors: { [field]: expect.any(String) } });
    expect(await charges.list()).toEqual([]);
  });

  it('refuses a discount that leaves nothing to charge', async () => {
    const { charges, enrollment, season } = await enrolled();
    setDiscount(season, 'agreement', 100);
    await expect(charges.charge(chargeBody(enrollment.id, { discount: 'agreement' }), ACTOR)).rejects.toBeInstanceOf(ConflictError);
    setDiscount(season, 'cash', 119_999);
    await expect(charges.charge(chargeBody(enrollment.id, { discount: 'cash', method: 'cash' }), ACTOR)).resolves.toMatchObject({ amount: 1 });
  });

  it('charges a price per day for the days from Monday to Friday', async () => {
    const context = await createChargeContext();
    context.season.rates.push({ ...DAILY_RATE });
    // Thursday to Tuesday: the weekend between them is not charged.
    const enrollment = await context.service.create(enrollmentBody({ modality: 'day', startsOn: '2027-01-07', endsOn: '2027-01-12' }), ACTOR);
    await expect(context.charges.charge(chargeBody(enrollment.id), ACTOR)).resolves.toMatchObject({ modalityName: 'Día suelto', endsOn: '2027-01-12', listPrice: 60_000 });
  });

  it('keeps the names of the price and the discount after both are removed from the season', async () => {
    const { charges, enrollment, season } = await enrolled();
    season.discounts.push({ id: 'siblings', name: 'Hermanos', kind: 'percent', value: 10, condition: 'none' });
    const charge = await charges.charge(chargeBody(enrollment.id, { discount: 'siblings' }), ACTOR);
    season.rates = season.rates.filter((rate) => rate.id !== 'fortnight');
    season.discounts = [];
    expect(await charges.getById(charge.id)).toMatchObject({ modalityName: 'Quincena', discount: 'siblings', discountName: 'Hermanos', discountAmount: 12_000 });
  });

  it('refuses a price or a discount that is no longer in the season', async () => {
    const { charges, enrollment, season } = await enrolled();
    await expect(charges.charge(chargeBody(enrollment.id, { discount: 'siblings' }), ACTOR)).rejects.toThrow('discount is no longer available');
    season.rates = season.rates.filter((rate) => rate.id !== 'fortnight');
    await expect(charges.charge(chargeBody(enrollment.id), ACTOR)).rejects.toThrow('modality no longer has a price');
    expect(await charges.list()).toEqual([]);
  });

  it('refuses an unknown enrollment', async () => {
    const { charges } = await enrolled();
    await expect(charges.charge(chargeBody('missing'), ACTOR)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('answers a replay with the same charge, even after the tariffs changed, and refuses the key for another request', async () => {
    const { charges, enrollment, season, recorded } = await enrolled();
    const first = await charges.charge(chargeBody(enrollment.id), ACTOR);
    setPrice(season, 'fortnight', 999_000);
    expect(await charges.charge(chargeBody(enrollment.id), ACTOR)).toEqual(first);
    await expect(charges.charge(chargeBody(enrollment.id, { method: 'qr' }), ACTOR)).rejects.toBeInstanceOf(ConflictError);
    expect(await charges.list()).toHaveLength(1);
    expect(recorded).toHaveLength(1);
  });

  it('charges an enrollment once while the charge is live; an annulled one can be charged again and keeps its number', async () => {
    const { charges, enrollment, season, recorded } = await enrolled();
    const first = await charges.charge(chargeBody(enrollment.id), ACTOR);
    await expect(charges.charge(chargeBody(enrollment.id, { requestId: 'camp-request-2' }), ACTOR)).rejects.toBeInstanceOf(ConflictError);

    const annulled = await charges.annul(first.id, ' Cobro duplicado ', 'user-head');
    expect(annulled.annulment).toEqual({ reason: 'Cobro duplicado', by: 'user-head', at: NOW.toISOString() });
    await expect(charges.annul(first.id, 'Otra vez', 'user-head')).rejects.toBeInstanceOf(ConflictError);
    expect(recorded.at(-1)).toEqual({ actorId: 'user-head', action: 'annul', entityType: 'camp_charge', entityId: first.id });

    setPrice(season, 'fortnight', 130_000);
    const again = await charges.charge(chargeBody(enrollment.id, { requestId: 'camp-request-2' }), ACTOR);
    expect(again).toMatchObject({ receiptNumber: 2, amount: 130_000 });
    // The old charge keeps the price it was charged at.
    expect((await charges.getById(first.id)).listPrice).toBe(120_000);
  });

  it('lets only one of two simultaneous charges of one enrollment in, without burning a receipt number', async () => {
    const { charges, enrollment, pool } = await enrolled();
    const results = await Promise.allSettled([1, 2].map((n) => charges.charge(chargeBody(enrollment.id, { requestId: `camp-race-${n}` }), ACTOR)));
    expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect((await pool.query('SELECT last_number FROM receipt_counter')).rows[0].last_number).toBe(1);
  });

  it('needs a reason to annul, and lists by enrollment, DNI and date', async () => {
    const { charges, service, enrollment } = await enrolled();
    const other = await service.create(enrollmentBody({ dni: '50111333' }), ACTOR);
    const first = await charges.charge(chargeBody(enrollment.id), ACTOR);
    const second = await charges.charge(chargeBody(other.id, { requestId: 'camp-request-2' }), ACTOR);
    await expect(charges.annul(first.id, '  ', 'user-head')).rejects.toBeInstanceOf(ValidationError);
    await expect(charges.annul('missing', 'Motivo', 'user-head')).rejects.toBeInstanceOf(NotFoundError);

    expect((await charges.list()).map((charge) => charge.id)).toEqual([second.id, first.id]);
    expect(await charges.list({ enrollmentId: enrollment.id })).toEqual([first]);
    expect(await charges.list({ dni: '50.111.333' })).toEqual([second]);
    expect(await charges.list({ from: '2026-12-23', to: '2026-12-23' })).toHaveLength(2);
    expect(await charges.list({ from: '2026-12-24' })).toEqual([]);
    await expect(charges.list({ dni: 'abc' })).rejects.toBeInstanceOf(ValidationError);
  });
});

describe('camp enrollment with a charge (modality and dates are locked)', () => {
  const locked = async () => {
    const context = await enrolled();
    const charge = await context.charges.charge(chargeBody(context.enrollment.id), ACTOR);
    return { ...context, charge };
  };

  it.each([
    ['the modality', { modality: 'month' }],
    ['the start date', { startsOn: '2027-01-05' }],
  ])('refuses to change %s while the charge is live', async (_label, override) => {
    const { service, enrollment } = await locked();
    await expect(service.update(enrollment.id, enrollmentBody(override), ACTOR)).rejects.toThrow('cannot change while the enrollment has a live charge');
    expect(await service.getById(enrollment.id)).toEqual(enrollment);
  });

  it('keeps the other data editable, and unlocks once the charge is annulled', async () => {
    const { service, charges, enrollment, charge } = await locked();
    await expect(service.update(enrollment.id, enrollmentBody({ motherPhone: '3825550009', turno: 'afternoon', address: 'Otra 1' }), ACTOR)).resolves.toMatchObject({ motherPhone: '3825550009' });
    await charges.annul(charge.id, 'Cambio de modalidad', 'user-head');
    await expect(service.update(enrollment.id, enrollmentBody({ modality: 'month' }), ACTOR)).resolves.toMatchObject({ endsOn: '2027-01-31' });
  });
});
