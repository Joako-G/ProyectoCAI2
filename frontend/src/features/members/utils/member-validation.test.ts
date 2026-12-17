import { describe, expect, it } from 'vitest';
import { buildMember } from '../test/fixtures';
import {
  GUARDIAN_CONTACT_MESSAGE,
  MAX_EMAIL_LENGTH,
  WHATSAPP_MESSAGE,
  emptyMemberForm,
  isMinorOn,
  memberToFormValues,
  validateMemberForm,
  type MemberFormValues,
} from './member-validation';

const TODAY = '2026-10-05';

function adultForm(overrides: Partial<MemberFormValues> = {}): MemberFormValues {
  return {
    firstName: 'Lucía',
    lastName: 'Ríos',
    dni: '30123456',
    birthDate: '1990-03-15',
    category: 'Mayor',
    memberSince: '2015-02-01',
    whatsapp: '1155551234',
    email: '',
    guardianName: '',
    guardianContact: '',
    disciplineIds: ['disc-1'],
    ...overrides,
  };
}

describe('isMinorOn', () => {
  it('is true until the 18th birthday and false from that day on', () => {
    expect(isMinorOn('2008-10-06', TODAY)).toBe(true);
    expect(isMinorOn('2008-10-05', TODAY)).toBe(false);
  });

  it('is false for an empty or invalid birth date', () => {
    expect(isMinorOn('', TODAY)).toBe(false);
    expect(isMinorOn('2008-02-31', TODAY)).toBe(false);
    expect(isMinorOn('2008-1-5', TODAY)).toBe(false);
  });

  it('counts a Feb 29 birthday as Mar 1 in non-leap years', () => {
    expect(isMinorOn('2008-02-29', '2026-02-28')).toBe(true);
    expect(isMinorOn('2008-02-29', '2026-03-01')).toBe(false);
  });
});

describe('validateMemberForm', () => {
  it('accepts a valid adult and builds the payload without optional fields', () => {
    const result = validateMemberForm(adultForm(), TODAY);

    expect(result.errors).toEqual({});
    expect(result.input).toEqual({
      firstName: 'Lucía',
      lastName: 'Ríos',
      dni: '30123456',
      birthDate: '1990-03-15',
      category: 'Mayor',
      memberSince: '2015-02-01',
      whatsapp: '1155551234',
      disciplineIds: ['disc-1'],
    });
  });

  it('requires at least one discipline', () => {
    const { errors, input } = validateMemberForm(adultForm({ disciplineIds: [] }), TODAY);

    expect(errors.disciplineIds).toBe('Elegí al menos una disciplina.');
    expect(input).toBeUndefined();
  });

  it('rejects a repeated discipline and keeps several distinct ones', () => {
    expect(validateMemberForm(adultForm({ disciplineIds: ['disc-1', 'disc-1'] }), TODAY).errors.disciplineIds).toBe(
      'No repitas disciplinas.',
    );
    expect(validateMemberForm(adultForm({ disciplineIds: ['disc-1', 'disc-2'] }), TODAY).input?.disciplineIds).toEqual([
      'disc-1',
      'disc-2',
    ]);
  });

  it('trims text, normalizes DNI and phones, and keeps a valid email', () => {
    const result = validateMemberForm(
      adultForm({
        firstName: '  Lucía ',
        dni: '30.123.456',
        whatsapp: '(388) 460-5498',
        email: ' lucia@club.test ',
      }),
      TODAY,
    );

    expect(result.errors).toEqual({});
    expect(result.input).toMatchObject({
      firstName: 'Lucía',
      dni: '30123456',
      whatsapp: '3884605498',
      email: 'lucia@club.test',
    });
  });

  it('requires first and last name', () => {
    const { errors, input } = validateMemberForm(adultForm({ firstName: ' ', lastName: '' }), TODAY);

    expect(errors.firstName).toBe('Ingresá el nombre.');
    expect(errors.lastName).toBe('Ingresá el apellido.');
    expect(input).toBeUndefined();
  });

  it('requires a DNI with 7 or 8 digits', () => {
    for (const dni of ['', '123456', '123456789', '12a45678']) {
      expect(validateMemberForm(adultForm({ dni }), TODAY).errors.dni).toBe(
        'El DNI debe tener 7 u 8 dígitos.',
      );
    }
    expect(validateMemberForm(adultForm({ dni: '1234567' }), TODAY).errors.dni).toBeUndefined();
  });

  it.each([
    '',
    '388460549',
    '38846054981',
    '+543884605498',
    '+3884605498',
    '03884605498',
    '3884605498a',
    'abc',
    '1'.repeat(16),
  ])('rejects the WhatsApp %j', (whatsapp) => {
    expect(validateMemberForm(adultForm({ whatsapp }), TODAY).errors.whatsapp).toBe(WHATSAPP_MESSAGE);
    expect(WHATSAPP_MESSAGE).toBe('Ingresá el WhatsApp con 10 dígitos, sin 0 ni 15 (ej.: 3884605498).');
  });

  it.each([
    ['3884605498', '3884605498'],
    [' 388 460 5498 ', '3884605498'],
    ['(388) 460-5498', '3884605498'],
    ['388-460-5498', '3884605498'],
  ])('accepts the WhatsApp %j and stores %j', (whatsapp, expected) => {
    const result = validateMemberForm(adultForm({ whatsapp }), TODAY);
    expect(result.errors.whatsapp).toBeUndefined();
    expect(result.input?.whatsapp).toBe(expected);
  });

  it('requires a category from the list', () => {
    expect(validateMemberForm(adultForm({ category: '' }), TODAY).errors.category).toBe(
      'Elegí una categoría.',
    );
  });

  it('rejects impossible and future birth dates', () => {
    expect(validateMemberForm(adultForm({ birthDate: '2001-02-30' }), TODAY).errors.birthDate).toBe(
      'Ingresá una fecha de nacimiento válida.',
    );
    expect(validateMemberForm(adultForm({ birthDate: '2026-10-06' }), TODAY).errors.birthDate).toBe(
      'La fecha de nacimiento no puede ser futura.',
    );
    expect(
      validateMemberForm(adultForm({ birthDate: '2024-10-05', category: 'Infantil', memberSince: TODAY }), TODAY).errors,
    ).toMatchObject({ 'guardian.name': expect.any(String) });
  });

  it('accepts a member whose birth date is unknown and leaves it out of the payload', () => {
    const { errors, input } = validateMemberForm(adultForm({ birthDate: '' }), TODAY);

    expect(errors).toEqual({});
    expect(input).toBeDefined();
    expect(input).not.toHaveProperty('birthDate');
  });

  it('keeps the chosen category and asks for no guardian while the birth date is unknown', () => {
    // Without the date nobody can tell the age, so the category the secretary picked stands and the minor rules
    // cannot apply: 'Infantil' with no guardian would both fail if a date said the member is a child.
    const { errors } = validateMemberForm(adultForm({ birthDate: '', category: 'Infantil' }), TODAY);

    expect(errors).toEqual({});
  });

  it('checks the category against the age again once the birth date is filled in', () => {
    const { errors } = validateMemberForm(adultForm({ birthDate: '1990-03-15', category: 'Infantil' }), TODAY);

    expect(errors.category).toBe('La categoría no corresponde a la edad.');
  });

  it('rejects a birth date under the minimum age and accepts the second birthday', () => {
    const young = (birthDate: string) => adultForm({ birthDate, category: 'Infantil', memberSince: TODAY });

    expect(validateMemberForm(young('2024-10-06'), TODAY).errors.birthDate).toBe('El socio debe tener al menos 2 años.');
    expect(validateMemberForm(young('2024-10-05'), TODAY).errors.birthDate).toBeUndefined();
    expect(validateMemberForm(young(TODAY), TODAY).errors.category).toBeUndefined();
  });

  it.each([
    ['2013-10-06', 'Infantil', true],
    ['2013-10-05', 'Infantil', false],
    ['2013-10-05', 'Cadete', true],
    ['2008-10-06', 'Cadete', true],
    ['2008-10-06', 'Mayor', false],
    ['2008-10-05', 'Mayor', true],
    ['2008-10-05', 'Cadete', false],
    ['1961-10-06', 'Mayor', true],
    ['1961-10-06', 'Vitalicia', false],
    ['1961-10-05', 'Vitalicia', true],
    ['1961-10-05', 'Mayor', true],
    ['1990-03-15', 'Infantil', false],
  ])('birth date %s with category %s is consistent: %s', (birthDate, category, consistent) => {
    const form = adultForm({
      birthDate,
      category: category as MemberFormValues['category'],
      guardianName: 'Silvia Ríos',
      guardianContact: '3815442019',
    });

    const { errors } = validateMemberForm(form, TODAY);

    expect(errors.category).toBe(consistent ? undefined : 'La categoría no corresponde a la edad.');
  });

  it('rejects invalid, future and pre-birth member-since dates', () => {
    expect(validateMemberForm(adultForm({ memberSince: '' }), TODAY).errors.memberSince).toBe(
      'Ingresá una fecha de alta válida.',
    );
    expect(validateMemberForm(adultForm({ memberSince: '2026-10-06' }), TODAY).errors.memberSince).toBe(
      'La fecha de alta no puede ser futura.',
    );
    expect(validateMemberForm(adultForm({ memberSince: '1989-12-31' }), TODAY).errors.memberSince).toBe(
      'La fecha de alta no puede ser anterior al nacimiento.',
    );
  });

  it('validates the email only when it is filled in', () => {
    expect(validateMemberForm(adultForm({ email: 'no-es-un-mail' }), TODAY).errors.email).toBe(
      'Ingresá un email válido.',
    );
    expect(validateMemberForm(adultForm({ email: '' }), TODAY).errors.email).toBeUndefined();
    expect(validateMemberForm(adultForm({ email: '   ' }), TODAY).errors.email).toBeUndefined();
  });

  it.each(['a@b', 'a@b.', 'a..b@c.com', 'a@b.c', 'a b@c.com', '.a@c.com', 'a.@c.com', 'a@-b.com', 'a@b-.com', 'a@b..com'])(
    'rejects the email %j',
    (email) => {
      expect(validateMemberForm(adultForm({ email }), TODAY).errors.email).toBe('Ingresá un email válido.');
    },
  );

  it.each(['lucia@club.test', 'a.b+c_d%e-f@sub.dominio-1.com.ar', ' x@y.co '])('accepts the email %j', (email) => {
    expect(validateMemberForm(adultForm({ email }), TODAY).errors.email).toBeUndefined();
  });

  it('rejects an email over the length limit', () => {
    const long = `${'a'.repeat(MAX_EMAIL_LENGTH)}@club.com`;
    expect(validateMemberForm(adultForm({ email: long }), TODAY).errors.email).toBe('Ingresá un email válido.');
  });

  it('requires guardian name and contact for a minor and includes them in the payload', () => {
    const minor = adultForm({ birthDate: '2015-04-01', category: 'Infantil', memberSince: '2023-01-10' });

    const missing = validateMemberForm(minor, TODAY);
    expect(missing.errors['guardian.name']).toBe('Ingresá el nombre del tutor.');
    expect(missing.errors['guardian.contact']).toBe(GUARDIAN_CONTACT_MESSAGE);
    expect(GUARDIAN_CONTACT_MESSAGE).toBe('Ingresá el contacto del tutor con 10 dígitos, sin 0 ni 15 (ej.: 3884605498).');

    for (const guardianContact of ['381544201', '38154420191', '+543815442019', '03815442019', 'xx']) {
      const bad = validateMemberForm({ ...minor, guardianName: 'Silvia Ríos', guardianContact }, TODAY);
      expect(bad.errors['guardian.contact']).toBe(GUARDIAN_CONTACT_MESSAGE);
    }

    const ok = validateMemberForm(
      { ...minor, guardianName: ' Silvia Ríos ', guardianContact: '381 544-2019' },
      TODAY,
    );
    expect(ok.errors).toEqual({});
    expect(ok.input?.guardian).toEqual({ name: 'Silvia Ríos', contact: '3815442019' });
  });

  it('ignores guardian data for an adult and omits it from the payload', () => {
    const result = validateMemberForm(
      adultForm({ guardianName: 'Alguien', guardianContact: 'xx' }),
      TODAY,
    );

    expect(result.errors).toEqual({});
    expect(result.input).not.toHaveProperty('guardian');
  });
});

describe('form values', () => {
  it('starts an empty form with today as the member-since date', () => {
    expect(emptyMemberForm(TODAY)).toMatchObject({
      firstName: '',
      category: '',
      memberSince: TODAY,
      disciplineIds: [],
    });
  });

  it('maps the assigned disciplines, including none for a legacy member', () => {
    expect(memberToFormValues(buildMember({ disciplineIds: ['disc-1', 'disc-2'] })).disciplineIds).toEqual([
      'disc-1',
      'disc-2',
    ]);
    expect(memberToFormValues(buildMember({ disciplineIds: [] })).disciplineIds).toEqual([]);
  });

  it('maps a member (with optional fields) to form values', () => {
    const values = memberToFormValues(
      buildMember({ email: 'a@b.co', guardian: { name: 'Silvia', contact: '3815442019' } }),
    );

    expect(values).toMatchObject({
      firstName: 'Lucía',
      email: 'a@b.co',
      guardianName: 'Silvia',
      guardianContact: '3815442019',
    });
    expect(memberToFormValues(buildMember())).toMatchObject({ email: '', guardianName: '' });
  });
});
