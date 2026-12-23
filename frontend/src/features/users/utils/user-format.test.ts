import { describe, expect, it } from 'vitest';
import { USER_EMAIL_MESSAGE, emptyUserForm, roleLabel, roleOptions, toFormValues, toUserPayload, userEmailError, userInitial } from './user-format';

const form = { name: '  Ana Pérez ', email: ' ana@club.test ', role: 'head_secretary' as const, password: '', active: false, disciplineIds: ['disc-1'] };

describe('user-format', () => {
  it('labels known roles in Spanish and falls back to the raw role', () => {
    expect(roleLabel('secretary')).toBe('Secretaria');
    expect(roleLabel('head_secretary')).toBe('Jefa de secretaría');
    expect(roleLabel('teacher')).toBe('Docente');
    expect(roleLabel('owner')).toBe('owner');
  });

  it('offers exactly the three current roles in the select, and creates secretaries by default', () => {
    expect(roleOptions).toEqual([
      { value: 'secretary', label: 'Secretaria' },
      { value: 'head_secretary', label: 'Jefa de secretaría' },
      { value: 'teacher', label: 'Docente' },
    ]);
    expect(emptyUserForm.role).toBe('secretary');
  });

  it('uses the uppercase first letter of the trimmed name as initial', () => {
    expect(userInitial('  ana')).toBe('A');
  });

  it('builds a create payload with trimmed fields, omitting a blank password and the active flag', () => {
    expect(toUserPayload(form, false)).toEqual({ name: 'Ana Pérez', email: 'ana@club.test', role: 'head_secretary' });
  });

  it('includes the active flag and a typed password when editing', () => {
    expect(toUserPayload({ ...form, password: 'NuevaClave123' }, true))
      .toEqual({ name: 'Ana Pérez', email: 'ana@club.test', role: 'head_secretary', password: 'NuevaClave123', active: false });
  });

  it('loads an existing user into the form with an empty password', () => {
    expect(toFormValues({ id: '1', name: 'Ana', email: 'ana@club.test', role: 'teacher', active: true }))
      .toEqual({ name: 'Ana', email: 'ana@club.test', role: 'teacher', password: '', active: true, disciplineIds: [] });
    expect(toFormValues({ id: '1', name: 'Ana', email: 'ana@club.test', role: 'teacher', active: true, disciplineIds: ['disc-2'] }).disciplineIds)
      .toEqual(['disc-2']);
  });

  it.each(['a@b', 'a@b.', 'a..b@c.com', 'a@b.c', 'a b@c.com', '', `${'a'.repeat(250)}@club.com`])(
    'flags the email %j before saving',
    (email) => {
      expect(userEmailError(email)).toBe(USER_EMAIL_MESSAGE);
    },
  );

  it.each(['demo@club.test', ' ana@club.com ', 'ana.perez+club@sub.club.com.ar'])('accepts the email %j', (email) => {
    expect(userEmailError(email)).toBeUndefined();
  });

  it('sends the assigned disciplines only for teachers', () => {
    expect(toUserPayload({ ...form, role: 'teacher' }, false))
      .toEqual({ name: 'Ana Pérez', email: 'ana@club.test', role: 'teacher', disciplineIds: ['disc-1'] });
    expect(toUserPayload({ ...form, role: 'secretary' }, false)).not.toHaveProperty('disciplineIds');
  });
});

describe('roleLabel', () => {
  it('names the actor of what the system does by itself, as the audit log shows it', () => {
    expect(roleLabel('system')).toBe('Automático');
  });
});
