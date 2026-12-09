import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { describeConsent, describeConsentError, emptyConsentDraft, localizeConsentError, validateConsentDraft } from './consent-draft';
import { CONSENT_TEXT_VERSION } from './consent-text';

const TODAY = '2026-10-05';

describe('consent text version', () => {
  it('is the version the server expects for a virtual consent', () => {
    const server = readFileSync(resolve(process.cwd(), '../backend/src/modules/members/member.consent.ts'), 'utf8');
    expect(/CURRENT_CONSENT_TEXT_VERSION\s*=\s*'([^']+)'/.exec(server)?.[1]).toBe(CONSENT_TEXT_VERSION);
  });
});

describe('validateConsentDraft', () => {
  it('asks to choose how the consent was given', () => {
    expect(validateConsentDraft(emptyConsentDraft(TODAY), TODAY)).toEqual({ error: 'Elegí cómo se dio el consentimiento.' });
  });

  it('needs the acceptance of a virtual consent and sends the text version with it', () => {
    const draft = { ...emptyConsentDraft(TODAY), form: 'virtual' as const };

    expect(validateConsentDraft(draft, TODAY).error).toBe('Marcá que el socio leyó la información y presta su consentimiento.');
    expect(validateConsentDraft({ ...draft, accepted: true }, TODAY)).toEqual({
      input: { form: 'virtual', textVersion: CONSENT_TEXT_VERSION, accepted: true },
    });
  });

  it('sends the date of a paper consent, today by default', () => {
    const draft = { ...emptyConsentDraft(TODAY), form: 'paper' as const };

    expect(validateConsentDraft(draft, TODAY)).toEqual({ input: { form: 'paper', givenOn: TODAY } });
    expect(validateConsentDraft({ ...draft, givenOn: '2026-09-20' }, TODAY).input).toEqual({ form: 'paper', givenOn: '2026-09-20' });
  });

  it.each([
    ['empty', '', 'Ingresá la fecha de firma.'],
    ['not a real date', '2026-02-31', 'Ingresá la fecha de firma.'],
    ['in the future', '2026-10-06', 'La fecha de firma no puede ser futura.'],
  ])('refuses a paper date that is %s', (_name, givenOn, error) => {
    expect(validateConsentDraft({ form: 'paper', accepted: false, givenOn }, TODAY)).toEqual({ error });
  });
});

describe('Spanish copy of the consent', () => {
  it('describes how and when it was given', () => {
    const base = { recordedBy: 'u', recordedAt: '2026-12-09T15:00:00.000Z' };
    expect(describeConsent({ ...base, form: 'virtual', textVersion: 'draft-2026-11', givenOn: '2026-12-09' })).toBe('virtual (09/12/2026)');
    expect(describeConsent({ ...base, form: 'paper', givenOn: '2026-09-20' })).toBe('en papel (firmado el 20/09/2026)');
  });

  it('maps every consent message of the server and never shows an English one', () => {
    expect(describeConsentError('Consent is required')).toBe('Elegí cómo se dio el consentimiento.');
    expect(describeConsentError('Consent form must be one of: virtual, paper')).toBe('Elegí cómo se dio el consentimiento.');
    expect(describeConsentError('Consent text version is not the current one')).toMatch(/Recargá la página/);
    expect(describeConsentError('The member must accept the consent text')).toMatch(/presta su consentimiento/);
    expect(describeConsentError('The date of the signed consent cannot be in the future')).toBe('La fecha de firma no puede ser futura.');
    expect(describeConsentError('The member already has a consent')).toBe('El socio ya tiene un consentimiento registrado.');
    expect(describeConsentError('Something new')).toBe('Revisá el consentimiento.');
  });

  it('translates only the consent field of a field error map', () => {
    expect(localizeConsentError({ dni: 'DNI must have 7 or 8 digits', consent: 'Consent is required' })).toEqual({
      dni: 'DNI must have 7 or 8 digits',
      consent: 'Elegí cómo se dio el consentimiento.',
    });
    const untouched = { dni: 'x' };
    expect(localizeConsentError(untouched)).toBe(untouched);
  });
});
