import { describe, expect, it } from 'vitest';
import { validEmail, validUserUpdate } from '../../src/modules/users/user.validation.js';

describe('validEmail', () => {
  it.each([
    'demo@club.test',
    'secretary@club.test',
    'teacher@club.test',
    'inactive@club.test',
    'a.b+c_d%e-f@sub.dominio-1.com.ar',
    ' ana@club.com ',
  ])('accepts %j', (email) => {
    expect(validEmail(email)).toBe(true);
  });

  it.each([
    'a@b',
    'a@b.',
    'a..b@c.com',
    'a@b.c',
    'a b@c.com',
    '.a@c.com',
    'a.@c.com',
    'a@-b.com',
    'a@b-.com',
    'a@b..com',
    'a@@b.com',
    '',
    42,
    undefined,
  ])('rejects %j', (email) => {
    expect(validEmail(email)).toBe(false);
  });

  it('allows up to 254 characters and rejects more', () => {
    const domain = '@club.com';
    expect(validEmail('a'.repeat(254 - domain.length) + domain)).toBe(true);
    expect(validEmail('a'.repeat(255 - domain.length) + domain)).toBe(false);
  });

  it('is applied to an email update', () => {
    expect(validUserUpdate({ email: 'new@club.com' })).toBe(true);
    expect(validUserUpdate({ email: 'a@b.c' })).toBe(false);
  });
});
