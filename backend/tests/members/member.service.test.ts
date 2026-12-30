import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createMemberService } from '../../src/modules/members/member.service.js';
import type { Member } from '../../src/modules/members/member.types.js';
import { ConflictError, NotFoundError, ValidationError } from '../../src/shared/errors.js';
import { BASKET, fakeCategoryLookup, adultInput, createMemberRepository, fakeDisciplineLookup, minorInput, storeMembers, TODAY, trackContexts, VOLLEY, withoutConsent } from './helpers.js';
import { noAudit } from '../audit/helpers.js';

const contexts = trackContexts();
let ctx: Awaited<ReturnType<typeof contexts.create>>;

beforeEach(async () => {
  ctx = await contexts.create();
});

afterEach(() => contexts.cleanup());

async function fieldErrors(action: Promise<unknown>): Promise<Record<string, string>> {
  const error = await action.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(ValidationError);
  return (error as ValidationError).fieldErrors;
}

describe('create', () => {
  it('creates an active member with generated id, normalized fields and timestamps', async () => {
    const member = await ctx.service.create({ ...adultInput, firstName: '  Lucía ', email: 'lucia@example.com' }, 'user-test');

    expect(member).toMatchObject({
      memberNumber: '0001',
      firstName: 'Lucía',
      lastName: 'Ríos',
      dni: '30123456',
      whatsapp: '1155551234',
      email: 'lucia@example.com',
      status: 'active',
    });
    expect(member.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(member.createdAt).toBe(TODAY.toISOString());
    expect(member.updatedAt).toBe(member.createdAt);
    expect(member.deactivation).toBeUndefined();
    expect(member).not.toHaveProperty('age');
  });

  it('persists the member so getById returns it', async () => {
    const created = await ctx.service.create(adultInput, 'user-test');

    expect(await ctx.service.getById(created.id)).toEqual(created);
  });

  it('assigns sequential zero-padded member numbers', async () => {
    const first = await ctx.service.create(adultInput, 'user-test');
    const second = await ctx.service.create({ ...minorInput }, 'user-test');

    expect([first.memberNumber, second.memberNumber]).toEqual(['0001', '0002']);
  });

  it('never reuses a member number, even for inactive members', async () => {
    const first = await ctx.service.create(adultInput, 'user-test');
    await ctx.service.deactivate(first.id, 'Moved away', 'user-test');
    const second = await ctx.service.create({ ...minorInput }, 'user-test');

    expect(second.memberNumber).toBe('0002');
  });

  it('collects every field error at once', async () => {
    const errors = await fieldErrors(
      ctx.service.create({
        firstName: ' ',
        lastName: '',
        dni: '12',
        birthDate: '2020-02-30',
        memberSince: 'yesterday',
        whatsapp: 'abc',
        disciplineIds: [],
        email: 'not-an-email',
      }, 'user-test'),
    );

    expect(Object.keys(errors).sort()).toEqual([
      'birthDate',
      'consent',
      'disciplineIds',
      'dni',
      'email',
      'firstName',
      'lastName',
      'memberSince',
      'whatsapp',
    ]);
  });

  it('reports a bad category together with the bad fields', async () => {
    const errors = await fieldErrors(
      ctx.service.create({ ...adultInput, dni: '12', disciplineIds: [BASKET, VOLLEY], disciplineCategories: { [BASKET]: 'Junior', [VOLLEY]: 7 as never } }, 'user-test'),
    );

    expect(Object.keys(errors).sort()).toEqual([`disciplineCategories.${BASKET}`, `disciplineCategories.${VOLLEY}`, 'dni']);
  });

  it('keeps one category per discipline, and none where the body has none', async () => {
    const disciplineIds = [VOLLEY, BASKET];
    const both = await ctx.service.create({ ...adultInput, disciplineIds, disciplineCategories: { [BASKET]: 'Mayor', [VOLLEY]: 'Vitalicia' }, birthDate: '1950-01-01' }, 'user-test');
    expect(both.disciplineCategories).toEqual({ [BASKET]: 'Mayor', [VOLLEY]: 'Vitalicia' });

    const { disciplineCategories: _none, ...without } = withoutConsent(adultInput);
    const cleared = await ctx.service.update(both.id, { ...without, disciplineIds }, 'user-test');
    expect(cleared.disciplineCategories).toEqual({});
  });

  it('drops the category of a discipline the member does not do', async () => {
    const created = await ctx.service.create({ ...adultInput, disciplineCategories: { [BASKET]: 'Mayor', [VOLLEY]: 'Mayor' } }, 'user-test');

    expect(created.disciplineCategories).toEqual({ [BASKET]: 'Mayor' });
  });

  it('rejects non-object input and non-string fields', async () => {
    const errors = await fieldErrors(ctx.service.create({ ...adultInput, firstName: 42 as never }, 'user-test'));

    expect(errors).toHaveProperty('firstName');
    await expect(ctx.service.create(null as never, 'user-test')).rejects.toBeInstanceOf(ValidationError);
  });

  it('rejects a birth date in the future', async () => {
    const errors = await fieldErrors(ctx.service.create({ ...adultInput, birthDate: '2026-10-06' }, 'user-test'));

    expect(errors).toHaveProperty('birthDate');
  });

  describe('without a birth date (migration 207)', () => {
    // Optional while the club loads members whose date nobody has. Absent means unknown, so every rule that needs the
    // age is skipped for that member and nothing is stored in its place.
    const undated = ({ birthDate: _unknown, ...rest }: typeof adultInput) => rest;

    it('creates the member and stores no birth date at all', async () => {
      const member = await ctx.service.create(undated(adultInput) as never, 'user-test');

      expect(member).not.toHaveProperty('birthDate');
      expect(member.status).toBe('active');
    });

    it('keeps the chosen category and asks for no guardian, because the age is unknown', async () => {
      // 'Infantil' with no guardian is exactly what a known child's date would reject.
      const member = await ctx.service.create({ ...undated(adultInput), disciplineCategories: { [BASKET]: 'Infantil' } } as never, 'user-test');

      expect(member.disciplineCategories).toEqual({ [BASKET]: 'Infantil' });
      expect(member.guardian).toBeUndefined();
    });

    it('checks the category against the age again once the birth date is recorded', async () => {
      const member = await ctx.service.create({ ...undated(adultInput), disciplineCategories: { [BASKET]: 'Infantil' } } as never, 'user-test');
      const input = { ...withoutConsent(undated(adultInput)), disciplineCategories: { [BASKET]: 'Infantil' }, birthDate: '1990-03-15' };

      const errors = await fieldErrors(ctx.service.update(member.id, input as never, 'user-test'));

      expect(Object.keys(errors)).toEqual([`disciplineCategories.${BASKET}`]);
    });

    it('records the birth date when it is filled in with a category that fits', async () => {
      const member = await ctx.service.create(undated(adultInput) as never, 'user-test');
      const input = { ...withoutConsent(adultInput), birthDate: '1990-03-15' };

      const updated = await ctx.service.update(member.id, input as never, 'user-test');

      expect(updated.birthDate).toBe('1990-03-15');
    });
  });

  it('rejects a member-since date in the future or before the birth date', async () => {
    const future = await fieldErrors(ctx.service.create({ ...adultInput, memberSince: '2026-10-06' }, 'user-test'));
    const early = await fieldErrors(ctx.service.create({ ...adultInput, memberSince: '1989-01-01' }, 'user-test'));

    expect(future).toHaveProperty('memberSince');
    expect(early).toHaveProperty('memberSince');
  });

  it('accepts a member-since date equal to today', async () => {
    const member = await ctx.service.create({ ...adultInput, memberSince: '2026-10-05' }, 'user-test');

    expect(member.memberSince).toBe('2026-10-05');
  });

  it('only accepts real calendar dates', async () => {
    const leap = await ctx.service.create({ ...adultInput, birthDate: '2000-02-29' }, 'user-test');
    const errors = await fieldErrors(ctx.service.create({ ...adultInput, dni: '30999888', birthDate: '2001-02-29' }, 'user-test'));

    expect(leap.birthDate).toBe('2000-02-29');
    expect(errors).toHaveProperty('birthDate');
  });

  describe('dni', () => {
    it.each(['30.123.456', '30 123 456', '30123456'])('normalizes %s to digits only', async (dni) => {
      const member = await ctx.service.create({ ...adultInput, dni }, 'user-test');

      expect(member.dni).toBe('30123456');
    });

    it.each(['1234567', '12345678'])('accepts %s digits', async (dni) => {
      expect((await ctx.service.create({ ...adultInput, dni }, 'user-test')).dni).toBe(dni);
    });

    it.each(['123456', '123456789', '12a45678', ''])('rejects %j', async (dni) => {
      expect(await fieldErrors(ctx.service.create({ ...adultInput, dni }, 'user-test'))).toHaveProperty('dni');
    });

    it('rejects a duplicate dni regardless of formatting', async () => {
      await ctx.service.create(adultInput, 'user-test');

      await expect(ctx.service.create({ ...minorInput, dni: '30 123 456' }, 'user-test')).rejects.toBeInstanceOf(ConflictError);
    });

    it('rejects a dni that belongs to an inactive member', async () => {
      const first = await ctx.service.create(adultInput, 'user-test');
      await ctx.service.deactivate(first.id, 'Left the club', 'user-test');

      await expect(ctx.service.create({ ...minorInput, dni: first.dni }, 'user-test')).rejects.toBeInstanceOf(ConflictError);
    });
  });

  describe('whatsapp', () => {
    it.each([
      ['3884605498', '3884605498'],
      ['(388) 460-5498', '3884605498'],
      ['388 460 5498', '3884605498'],
      ['388-460-5498', '3884605498'],
      [' 3884605498 ', '3884605498'],
    ])('normalizes %s to the compact ten digits', async (input, expected) => {
      expect((await ctx.service.create({ ...adultInput, whatsapp: input }, 'user-test')).whatsapp).toBe(expected);
    });

    it.each([
      '388460549',
      '38846054981',
      '03884605498',
      '+543884605498',
      '+3884605498',
      '3884605498a',
      '1234567',
      '12-ab-5678',
      '',
    ])('rejects %j', async (whatsapp) => {
      expect(await fieldErrors(ctx.service.create({ ...adultInput, whatsapp }, 'user-test'))).toHaveProperty('whatsapp');
    });
  });

  describe('email', () => {
    it.each(['lucia@example.com', 'a.b+c_d%e-f@sub.dominio-1.com.ar', ' x@y.co '])('accepts %j', async (email) => {
      const member = await ctx.service.create({ ...adultInput, email }, 'user-test');

      expect(member.email).toBe(email.trim());
    });

    it.each(['a@b', 'a@b.', 'a..b@c.com', 'a@b.c', 'a b@c.com', '.a@c.com', 'a.@c.com', 'a@-b.com', 'a@b-.com', 'a@b..com', 'a@@b.com'])(
      'rejects %j',
      async (email) => {
        expect(await fieldErrors(ctx.service.create({ ...adultInput, email }, 'user-test'))).toHaveProperty('email');
      },
    );

    it('rejects an email over 120 characters', async () => {
      const email = `${'a'.repeat(120)}@club.com`;

      expect(await fieldErrors(ctx.service.create({ ...adultInput, email }, 'user-test'))).toHaveProperty('email');
    });

    it('is optional and empty values are dropped', async () => {
      const member = await ctx.service.create({ ...adultInput, email: '  ' }, 'user-test');

      expect(member).not.toHaveProperty('email');
    });
  });

  describe('guardian', () => {
    it('is required for minors', async () => {
      const { guardian: _guardian, ...withoutGuardian } = minorInput;

      const errors = await fieldErrors(ctx.service.create(withoutGuardian, 'user-test'));

      expect(Object.keys(errors).sort()).toEqual(['guardian.contact', 'guardian.name']);
    });

    it.each(['call me', '115555222', '11555522223', '01155552222', '+541155552222'])(
      'requires the guardian contact %j to be a ten-digit phone',
      async (contact) => {
        const errors = await fieldErrors(ctx.service.create({ ...minorInput, guardian: { name: 'Ana', contact } }, 'user-test'));

        expect(Object.keys(errors)).toEqual(['guardian.contact']);
      },
    );

    it('stores a normalized guardian for minors', async () => {
      const member = await ctx.service.create({
        ...minorInput,
        guardian: { name: ' Ana Gómez ', contact: '11 5555-2222' },
      }, 'user-test');

      expect(member.guardian).toEqual({ name: 'Ana Gómez', contact: '1155552222' });
    });

    it('is optional for adults and dropped when empty', async () => {
      const member = await ctx.service.create({ ...adultInput, guardian: { name: '', contact: ' ' } }, 'user-test');

      expect(member).not.toHaveProperty('guardian');
    });

    it('validates a partially filled guardian for adults', async () => {
      const errors = await fieldErrors(ctx.service.create({ ...adultInput, guardian: { name: 'Ana', contact: '' } }, 'user-test'));

      expect(Object.keys(errors)).toEqual(['guardian.contact']);
    });
  });

  describe('minor boundary', () => {
    it('is a minor the day before the 18th birthday', async () => {
      const dayBefore = await contexts.create(() => new Date('2026-10-04T15:00:00Z'));
      const { guardian: _guardian, ...input } = minorInput;

      const errors = await fieldErrors(dayBefore.service.create({ ...input, disciplineCategories: { [VOLLEY]: 'Cadete' }, birthDate: '2008-10-05', memberSince: '2020-01-01' }, 'user-test'));

      expect(errors).toHaveProperty('guardian.name');
    });

    it('is an adult on the 18th birthday', async () => {
      const { guardian: _guardian, ...input } = minorInput;

      const member = await ctx.service.create({ ...input, disciplineCategories: { [VOLLEY]: 'Mayor' }, birthDate: '2008-10-05', memberSince: '2020-01-01' }, 'user-test');

      expect(member).not.toHaveProperty('guardian');
    });

    it('is a minor one day before the 18th birthday on the current date', async () => {
      const { guardian: _guardian, ...input } = minorInput;

      const errors = await fieldErrors(ctx.service.create({ ...input, disciplineCategories: { [VOLLEY]: 'Cadete' }, birthDate: '2008-10-06', memberSince: '2020-01-01' }, 'user-test'));

      expect(errors).toHaveProperty('guardian.name');
    });
  });
});

describe('age and category', () => {
  // The club date is 2026-10-05: the member turns the age on the birth date below.
  const member = (birthDate: string, category: string) =>
    ({ ...minorInput, birthDate, disciplineCategories: { [VOLLEY]: category }, memberSince: '2026-01-01' }) as never;

  it.each([
    ['2024-10-05', 'Infantil'],
    ['2013-10-06', 'Infantil'],
    ['2013-10-05', 'Cadete'],
    ['2008-10-06', 'Cadete'],
    ['2008-10-05', 'Mayor'],
    ['1961-10-06', 'Mayor'],
    ['1961-10-05', 'Mayor'],
    ['1961-10-05', 'Vitalicia'],
  ])('accepts a birth date of %s as %s', async (birthDate, category) => {
    const created = await ctx.service.create(member(birthDate, category), 'user-test');

    expect(created.disciplineCategories).toEqual({ [VOLLEY]: category });
  });

  it('rejects a birth date under the minimum age, but accepts the second birthday', async () => {
    const errors = await fieldErrors(ctx.service.create(member('2024-10-06', 'Infantil'), 'user-test'));

    expect(errors).toEqual({ birthDate: 'Member must be at least 2 years old' });
  });

  it.each([
    ['2013-10-05', 'Infantil'],
    ['2013-10-06', 'Cadete'],
    ['2008-10-05', 'Cadete'],
    ['2008-10-06', 'Mayor'],
    ['1961-10-06', 'Vitalicia'],
    ['1990-03-15', 'Infantil'],
    ['2016-03-15', 'Mayor'],
  ])('rejects a birth date of %s with category %s', async (birthDate, category) => {
    const errors = await fieldErrors(ctx.service.create(member(birthDate, category), 'user-test'));

    expect(Object.keys(errors)).toEqual([`disciplineCategories.${VOLLEY}`]);
  });

  it('checks the age and category on update too', async () => {
    const created = await ctx.service.create(adultInput, 'user-test');

    const tooYoung = await fieldErrors(ctx.service.update(created.id, member('2024-10-06', 'Infantil'), 'user-test'));
    const mismatch = await fieldErrors(ctx.service.update(created.id, { ...adultInput, disciplineCategories: { [BASKET]: 'Infantil' } }, 'user-test'));

    expect(tooYoung).toHaveProperty('birthDate');
    expect(Object.keys(mismatch)).toEqual([`disciplineCategories.${BASKET}`]);
    expect((await ctx.service.getById(created.id)).disciplineCategories).toEqual({ [BASKET]: 'Mayor' });
  });
});

describe('club calendar date', () => {
  const { guardian: _guardian, ...withoutGuardian } = minorInput;
  const at = (instant: string) => contexts.create(() => new Date(instant));

  it.each([
    ['2026-10-05T02:00:00Z', '2026-10-04'],
    ['2026-10-05T03:00:00Z', '2026-10-05'],
  ])('dates a deactivation at %s as %s in Tucumán', async (instant, date) => {
    const local = await at('2026-01-01T12:00:00Z');
    const created = await local.service.create(adultInput, 'user-test');
    const later = await at(instant);
    await later.repository.mutate(() => ({ members: [created], result: null }));

    const inactive = await later.service.deactivate(created.id, 'Left', 'user-test');

    expect(inactive.deactivation?.date).toBe(date);
    expect(inactive.updatedAt).toBe(instant.replace('Z', '.000Z'));
  });

  it('treats the 18th birthday as not yet reached until midnight in Tucumán', async () => {
    const input = { ...withoutGuardian, birthDate: '2008-10-05', memberSince: '2020-01-01' };
    const before = await at('2026-10-05T02:00:00Z');
    const after = await at('2026-10-05T03:30:00Z');

    const errors = await fieldErrors(before.service.create({ ...input, disciplineCategories: { [VOLLEY]: 'Cadete' } }, 'user-test'));
    const adult = await after.service.create({ ...input, disciplineCategories: { [VOLLEY]: 'Mayor' } }, 'user-test');

    expect(errors).toHaveProperty('guardian.name');
    expect(adult).not.toHaveProperty('guardian');
  });

  it('rejects dates in the future relative to the club date, not UTC', async () => {
    const late = await at('2026-10-05T02:00:00Z');

    const errors = await fieldErrors(late.service.create({ ...adultInput, memberSince: '2026-10-05' }, 'user-test'));

    expect(errors).toHaveProperty('memberSince');
  });

  it('counts a Feb 29 birthday as March 1 in non-leap years', async () => {
    const input = { ...withoutGuardian, birthDate: '2008-02-29', memberSince: '2020-01-01' };
    const eve = await at('2026-02-28T15:00:00Z');
    const day = await at('2026-03-01T15:00:00Z');

    const errors = await fieldErrors(eve.service.create({ ...input, disciplineCategories: { [VOLLEY]: 'Cadete' } }, 'user-test'));
    const adult = await day.service.create({ ...input, disciplineCategories: { [VOLLEY]: 'Mayor' } }, 'user-test');

    expect(errors).toHaveProperty('guardian.name');
    expect(adult).not.toHaveProperty('guardian');
  });
});

describe('update', () => {
  it('changes personal fields and keeps identity, number, status and createdAt', async () => {
    const clock = { value: TODAY };
    const local = await contexts.create(() => clock.value);
    const created = await local.service.create(adultInput, 'user-test');
    clock.value = new Date('2026-10-06T15:00:00Z');

    const updated = await local.service.update(created.id, { ...adultInput, lastName: 'Rios Pérez', dni: '31000111' }, 'user-test');

    expect(updated).toMatchObject({
      id: created.id,
      memberNumber: '0001',
      lastName: 'Rios Pérez',
      dni: '31000111',
      status: 'active',
      createdAt: created.createdAt,
      updatedAt: clock.value.toISOString(),
    });
  });

  it('ignores attempts to change protected fields', async () => {
    const created = await ctx.service.create(adultInput, 'user-test');

    const updated = await ctx.service.update(created.id, {
      ...adultInput,
      memberNumber: '9999',
      status: 'inactive',
      id: 'other',
    } as never, 'user-test');

    expect(updated).toMatchObject({ id: created.id, memberNumber: '0001', status: 'active' });
  });

  it('removes email and guardian that the update omits', async () => {
    const created = await ctx.service.create({ ...adultInput, email: 'lucia@example.com', guardian: minorInput.guardian }, 'user-test');

    const updated = await ctx.service.update(created.id, adultInput, 'user-test');

    expect(updated).not.toHaveProperty('email');
    expect(updated).not.toHaveProperty('guardian');
    expect(await ctx.service.getById(created.id)).not.toHaveProperty('email');
    expect(await ctx.service.getById(created.id)).not.toHaveProperty('guardian');
  });

  it('replaces email and guardian when the update provides them', async () => {
    const created = await ctx.service.create({ ...adultInput, email: 'old@example.com', guardian: minorInput.guardian }, 'user-test');

    const updated = await ctx.service.update(created.id, {
      ...adultInput,
      email: 'new@example.com',
      guardian: { name: 'Berta', contact: '1155553333' },
    }, 'user-test');

    expect(updated).toMatchObject({ email: 'new@example.com', guardian: { name: 'Berta', contact: '1155553333' } });
    expect(await ctx.service.getById(created.id)).toEqual(updated);
  });

  it('allows keeping the same dni', async () => {
    const created = await ctx.service.create(adultInput, 'user-test');

    const updated = await ctx.service.update(created.id, { ...adultInput, firstName: 'Lu' }, 'user-test');

    expect(updated.firstName).toBe('Lu');
  });

  it('rejects the dni of another member, including inactive ones', async () => {
    const first = await ctx.service.create(adultInput, 'user-test');
    const second = await ctx.service.create(minorInput, 'user-test');
    await ctx.service.deactivate(first.id, 'Left', 'user-test');

    await expect(ctx.service.update(second.id, { ...minorInput, dni: first.dni }, 'user-test')).rejects.toBeInstanceOf(
      ConflictError,
    );
  });

  it('validates the input', async () => {
    const created = await ctx.service.create(adultInput, 'user-test');

    expect(await fieldErrors(ctx.service.update(created.id, { ...adultInput, firstName: '' }, 'user-test'))).toHaveProperty(
      'firstName',
    );
  });

  it('fails with NotFoundError for an unknown id', async () => {
    await expect(ctx.service.update('missing', adultInput, 'user-test')).rejects.toBeInstanceOf(NotFoundError);
  });

  it('can edit an inactive member without reactivating it', async () => {
    const created = await ctx.service.create(adultInput, 'user-test');
    await ctx.service.deactivate(created.id, 'Left', 'user-test');

    const updated = await ctx.service.update(created.id, { ...adultInput, firstName: 'Lu' }, 'user-test');

    expect(updated.status).toBe('inactive');
    expect(updated.deactivation).toBeDefined();
  });
});

describe('deactivate and reactivate', () => {
  it('deactivates with today as date and a trimmed reason', async () => {
    const created = await ctx.service.create(adultInput, 'user-test');

    const inactive = await ctx.service.deactivate(created.id, '  Moved abroad ', 'user-test');

    expect(inactive.status).toBe('inactive');
    expect(inactive.deactivation).toEqual({ date: '2026-10-05', reason: 'Moved abroad' });
    expect((await ctx.service.getById(created.id)).status).toBe('inactive');
  });

  it('requires a non-empty reason', async () => {
    const created = await ctx.service.create(adultInput, 'user-test');

    expect(await fieldErrors(ctx.service.deactivate(created.id, '   ', 'user-test'))).toHaveProperty('reason');
    expect((await ctx.service.getById(created.id)).status).toBe('active');
  });

  it('fails with ConflictError when already inactive', async () => {
    const created = await ctx.service.create(adultInput, 'user-test');
    await ctx.service.deactivate(created.id, 'Left', 'user-test');

    await expect(ctx.service.deactivate(created.id, 'Again', 'user-test')).rejects.toBeInstanceOf(ConflictError);
  });

  it('fails with NotFoundError for an unknown id', async () => {
    await expect(ctx.service.deactivate('missing', 'Left', 'user-test')).rejects.toBeInstanceOf(NotFoundError);
    await expect(ctx.service.reactivate('missing', 'user-test')).rejects.toBeInstanceOf(NotFoundError);
  });

  it('reactivates and removes the deactivation data', async () => {
    const created = await ctx.service.create(adultInput, 'user-test');
    await ctx.service.deactivate(created.id, 'Left', 'user-test');

    const active = await ctx.service.reactivate(created.id, 'user-test');

    expect(active.status).toBe('active');
    expect(active).not.toHaveProperty('deactivation');
    expect(await ctx.service.getById(created.id)).toEqual(active);
  });

  it('fails with ConflictError when already active', async () => {
    const created = await ctx.service.create(adultInput, 'user-test');

    await expect(ctx.service.reactivate(created.id, 'user-test')).rejects.toBeInstanceOf(ConflictError);
  });
});

describe('getById', () => {
  it('fails with NotFoundError for an unknown id', async () => {
    await expect(ctx.service.getById('missing')).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('list', () => {
  beforeEach(async () => {
    await ctx.service.create({ ...adultInput, firstName: 'Lucía', lastName: 'Ríos', dni: '30111111' }, 'user-test');
    await ctx.service.create({ ...adultInput, firstName: 'Ana', lastName: 'Ríos', dni: '30222222' }, 'user-test');
    const third = await ctx.service.create({ ...adultInput, firstName: 'Bruno', lastName: 'Álvarez', dni: '30333333' }, 'user-test');
    await ctx.service.deactivate(third.id, 'Left', 'user-test');
  });

  const names = async (query?: Parameters<typeof ctx.service.list>[0]) =>
    (await ctx.service.list(query)).map((m) => `${m.lastName} ${m.firstName}`);

  it('sorts by last name then first name, accent-insensitively', async () => {
    expect(await names()).toEqual(['Álvarez Bruno', 'Ríos Ana', 'Ríos Lucía']);
  });

  it('filters by status', async () => {
    expect(await names({ status: 'inactive' })).toEqual(['Álvarez Bruno']);
    expect(await names({ status: 'active' })).toEqual(['Ríos Ana', 'Ríos Lucía']);
  });

  it('searches case- and accent-insensitively', async () => {
    expect(await names({ search: 'rios' })).toEqual(['Ríos Ana', 'Ríos Lucía']);
    expect(await names({ search: 'LUCIA' })).toEqual(['Ríos Lucía']);
    expect(await names({ search: 'alvarez' })).toEqual(['Álvarez Bruno']);
  });

  it('searches the full name in both orders', async () => {
    expect(await names({ search: 'ana rios' })).toEqual(['Ríos Ana']);
    expect(await names({ search: 'rios ana' })).toEqual(['Ríos Ana']);
  });

  it('searches by dni digits, ignoring dots', async () => {
    expect(await names({ search: '30.222' })).toEqual(['Ríos Ana']);
    expect(await names({ search: '33333' })).toEqual(['Álvarez Bruno']);
  });

  it.each(['55.812', '55 812', '55-812'])('matches dni with separators in %j', async (search) => {
    await ctx.service.create({ ...adultInput, firstName: 'Zoe', lastName: 'Paz', dni: '30558123' }, 'user-test');

    expect(await names({ search })).toEqual(['Paz Zoe']);
  });

  it('does not extract digits from a query that mixes text and digits', async () => {
    await ctx.service.create({ ...adultInput, firstName: 'Rocío', lastName: 'Vega', dni: '30444555' }, 'user-test');

    expect(await names({ search: 'Rocío 2' })).toEqual([]);
    expect(await names({ search: 'Rocío' })).toEqual(['Vega Rocío']);
  });

  describe('member number search', () => {
    // Member numbers are 0001..0003 here, DNIs are 3011xxxx..3033xxxx.
    it.each(['2', '02', '0002', '  0002 '])('finds a member by number %j', async (search) => {
      expect(await names({ search })).toContain('Ríos Ana');
    });

    it('matches the number exactly, not as a prefix or substring', async () => {
      expect(await names({ search: '0002' })).toEqual(['Ríos Ana']);
      expect(await names({ search: '000' })).toEqual([]);
    });

    it('does not treat separators as a member number', async () => {
      expect(await names({ search: '0.002' })).toEqual([]);
    });

    it('ignores leading zeros at any length when matching a member number', async () => {
      expect(await names({ search: '00000002' })).toEqual(['Ríos Ana']);
    });

    it('finds members whose number grew past 9999, exactly', async () => {
      await storeMembers(ctx.repository, [
        { ...(await ctx.repository.list())[0]!, id: 'big', firstName: 'Zed', lastName: 'Zeta', memberNumber: '10000', dni: '40999888' },
      ]);

      expect(await names({ search: '10000' })).toEqual(['Zeta Zed']);
      expect(await names({ search: '010000' })).toEqual(['Zeta Zed']);
      expect(await names({ search: '1000' })).toEqual([]);
    });

    it('does not match short bare numbers against dni digits', async () => {
      expect(await names({ search: '333' })).toEqual([]);
      expect(await names({ search: '3' })).toEqual(['Álvarez Bruno']);
    });

    it('matches dni digits from 5 digits on, or when separators are used', async () => {
      expect(await names({ search: '33333' })).toEqual(['Álvarez Bruno']);
      expect(await names({ search: '30.3' })).toEqual(['Álvarez Bruno']);
    });

    it('combines member number search with status', async () => {
      expect(await names({ search: '3', status: 'active' })).toEqual([]);
      expect(await names({ search: '3', status: 'inactive' })).toEqual(['Álvarez Bruno']);
    });
  });

  it('combines search and status', async () => {
    expect(await names({ search: 'rios', status: 'inactive' })).toEqual([]);
  });

  it('treats a blank search as no search', async () => {
    expect(await names({ search: '  ' })).toHaveLength(3);
  });
});

describe('member numbers with corrupted data', () => {
  it('ignores stored numbers that are not non-negative integers', async () => {
    const repository = await createMemberRepository();
    const stored = (memberNumber: string, dni: string): Member => ({
      ...withoutConsent(adultInput),
      id: dni,
      dni,
      memberNumber,
      status: 'active',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    });
    await storeMembers(repository, [stored('0007', '30000001'), stored('abc', '30000002'), stored('-3', '30000003'), stored('1.5', '30000004')]);
    const service = createMemberService({ categoryLookup: fakeCategoryLookup(),
      audit: noAudit,
      repository,
      now: () => TODAY,
      disciplineLookup: fakeDisciplineLookup(),
    });

    const member = await service.create({ ...adultInput, dni: '30999999' }, 'user-test');

    expect(member.memberNumber).toBe('0008');
  });
});

describe('concurrency', () => {
  it('gives distinct member numbers to concurrent creates', async () => {
    const inputs = Array.from({ length: 10 }, (_, i) => ({ ...adultInput, dni: `3000000${i}` }));

    const members = await Promise.all(inputs.map((input) => ctx.service.create(input, 'user-test')));

    expect(new Set(members.map((m) => m.memberNumber)).size).toBe(10);
    expect((await ctx.service.list()).length).toBe(10);
  });

  it('lets only one of two concurrent creates with the same dni succeed', async () => {
    const results = await Promise.allSettled([ctx.service.create(adultInput, 'user-test'), ctx.service.create(adultInput, 'user-test')]);

    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect((results.find((r) => r.status === 'rejected') as PromiseRejectedResult).reason).toBeInstanceOf(
      ConflictError,
    );
    expect(await ctx.service.list()).toHaveLength(1);
  });
});
