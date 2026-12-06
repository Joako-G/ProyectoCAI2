import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { activityPausesFilePath, auditFilePath, cashCountsFilePath, deregistrationsFilePath, disciplinesFilePath, membersFilePath, membershipsFilePath, paymentsFilePath, pricingConfigFilePath, rentalsFilePath, standingsFilePath, trialClassesFilePath } from '../../src/config/paths.js';

describe('membersFilePath', () => {
  it('defaults to backend/data/members.json when MEMBERS_FILE is unset', () => {
    expect(membersFilePath({})).toBe(resolve(__dirname, '../../data/members.json'));
  });

  it('passes an absolute MEMBERS_FILE through', () => {
    const absolute = resolve('/var/club/members.json');
    expect(membersFilePath({ MEMBERS_FILE: absolute })).toBe(absolute);
  });

  it('resolves a relative MEMBERS_FILE against the cwd', () => {
    expect(membersFilePath({ MEMBERS_FILE: 'tmp/members.json' })).toBe(resolve(process.cwd(), 'tmp/members.json'));
  });
});

describe('disciplinesFilePath', () => {
  it('defaults to backend/data/disciplines.json when DISCIPLINES_FILE is unset', () => {
    expect(disciplinesFilePath({})).toBe(resolve(__dirname, '../../data/disciplines.json'));
  });

  it('passes an absolute DISCIPLINES_FILE through', () => {
    const absolute = resolve('/var/club/disciplines.json');
    expect(disciplinesFilePath({ DISCIPLINES_FILE: absolute })).toBe(absolute);
  });

  it('resolves a relative DISCIPLINES_FILE against the cwd', () => {
    expect(disciplinesFilePath({ DISCIPLINES_FILE: 'tmp/d.json' })).toBe(resolve(process.cwd(), 'tmp/d.json'));
  });
});

describe('membershipsFilePath', () => {
  it('defaults to data/memberships.json and honors MEMBERSHIPS_FILE', () => {
    expect(membershipsFilePath({})).toMatch(/data[\\/]memberships\.json$/);
    expect(membershipsFilePath({ MEMBERSHIPS_FILE: '/abs/custom.json' })).toMatch(/custom\.json$/);
  });
});

describe('pricingConfigFilePath', () => {
  it('defaults to backend/data/pricing-config.json when PRICING_CONFIG_FILE is unset', () => {
    expect(pricingConfigFilePath({})).toBe(resolve(__dirname, '../../data/pricing-config.json'));
  });

  it('passes an absolute PRICING_CONFIG_FILE through and resolves a relative one against the cwd', () => {
    const absolute = resolve('/var/club/pricing-config.json');
    expect(pricingConfigFilePath({ PRICING_CONFIG_FILE: absolute })).toBe(absolute);
    expect(pricingConfigFilePath({ PRICING_CONFIG_FILE: 'tmp/p.json' })).toBe(resolve(process.cwd(), 'tmp/p.json'));
  });
});

describe('paymentsFilePath', () => {
  it('defaults to backend/data/payments.json when PAYMENTS_FILE is unset', () => {
    expect(paymentsFilePath({})).toBe(resolve(__dirname, '../../data/payments.json'));
  });

  it('passes an absolute PAYMENTS_FILE through and resolves a relative one against the cwd', () => {
    const absolute = resolve('/var/club/payments.json');
    expect(paymentsFilePath({ PAYMENTS_FILE: absolute })).toBe(absolute);
    expect(paymentsFilePath({ PAYMENTS_FILE: 'tmp/pay.json' })).toBe(resolve(process.cwd(), 'tmp/pay.json'));
  });
});

describe('cashCountsFilePath', () => {
  it('defaults to backend/data/cashcounts.json when CASHCOUNTS_FILE is unset', () => {
    expect(cashCountsFilePath({})).toBe(resolve(__dirname, '../../data/cashcounts.json'));
  });

  it('passes an absolute CASHCOUNTS_FILE through and resolves a relative one against the cwd', () => {
    const absolute = resolve('/var/club/cashcounts.json');
    expect(cashCountsFilePath({ CASHCOUNTS_FILE: absolute })).toBe(absolute);
    expect(cashCountsFilePath({ CASHCOUNTS_FILE: 'tmp/cc.json' })).toBe(resolve(process.cwd(), 'tmp/cc.json'));
  });
});

describe('auditFilePath', () => {
  it('defaults to backend/data/audit.json when AUDIT_FILE is unset', () => {
    expect(auditFilePath({})).toBe(resolve(__dirname, '../../data/audit.json'));
  });

  it('passes an absolute AUDIT_FILE through and resolves a relative one against the cwd', () => {
    const absolute = resolve('/var/club/audit.json');
    expect(auditFilePath({ AUDIT_FILE: absolute })).toBe(absolute);
    expect(auditFilePath({ AUDIT_FILE: 'tmp/a.json' })).toBe(resolve(process.cwd(), 'tmp/a.json'));
  });
});

describe('deregistrationsFilePath', () => {
  it('defaults to backend/data/deregistrations.json when DEREGISTRATIONS_FILE is unset', () => {
    expect(deregistrationsFilePath({})).toBe(resolve(__dirname, '../../data/deregistrations.json'));
  });

  it('passes an absolute DEREGISTRATIONS_FILE through and resolves a relative one against the cwd', () => {
    const absolute = resolve('/var/club/deregistrations.json');
    expect(deregistrationsFilePath({ DEREGISTRATIONS_FILE: absolute })).toBe(absolute);
    expect(deregistrationsFilePath({ DEREGISTRATIONS_FILE: 'tmp/bajas.json' })).toBe(resolve(process.cwd(), 'tmp/bajas.json'));
  });
});

describe('activityPausesFilePath', () => {
  it('defaults to backend/data/activity-pauses.json when ACTIVITY_PAUSES_FILE is unset', () => {
    expect(activityPausesFilePath({})).toBe(resolve(__dirname, '../../data/activity-pauses.json'));
  });

  it('passes an absolute ACTIVITY_PAUSES_FILE through and resolves a relative one against the cwd', () => {
    const absolute = resolve('/var/club/activity-pauses.json');
    expect(activityPausesFilePath({ ACTIVITY_PAUSES_FILE: absolute })).toBe(absolute);
    expect(activityPausesFilePath({ ACTIVITY_PAUSES_FILE: 'tmp/sin-actividad.json' })).toBe(resolve(process.cwd(), 'tmp/sin-actividad.json'));
  });
});

describe('trialClassesFilePath', () => {
  it('defaults to backend/data/trial-classes.json when TRIAL_CLASSES_FILE is unset', () => {
    expect(trialClassesFilePath({})).toBe(resolve(__dirname, '../../data/trial-classes.json'));
  });

  it('passes an absolute TRIAL_CLASSES_FILE through and resolves a relative one against the cwd', () => {
    const absolute = resolve('/var/club/trial-classes.json');
    expect(trialClassesFilePath({ TRIAL_CLASSES_FILE: absolute })).toBe(absolute);
    expect(trialClassesFilePath({ TRIAL_CLASSES_FILE: 'tmp/pruebas.json' })).toBe(resolve(process.cwd(), 'tmp/pruebas.json'));
  });
});

describe('standingsFilePath', () => {
  it('defaults to backend/data/standings.json when STANDINGS_FILE is unset', () => {
    expect(standingsFilePath({})).toBe(resolve(__dirname, '../../data/standings.json'));
  });

  it('passes an absolute STANDINGS_FILE through and resolves a relative one against the cwd', () => {
    const absolute = resolve('/var/club/standings.json');
    expect(standingsFilePath({ STANDINGS_FILE: absolute })).toBe(absolute);
    expect(standingsFilePath({ STANDINGS_FILE: 'tmp/morosos.json' })).toBe(resolve(process.cwd(), 'tmp/morosos.json'));
  });
});

describe('rentalsFilePath', () => {
  it('defaults to backend/data/rentals.json when RENTALS_FILE is unset', () => {
    expect(rentalsFilePath({})).toBe(resolve(__dirname, '../../data/rentals.json'));
  });

  it('passes an absolute RENTALS_FILE through and resolves a relative one against the cwd', () => {
    const absolute = resolve('/var/club/rentals.json');
    expect(rentalsFilePath({ RENTALS_FILE: absolute })).toBe(absolute);
    expect(rentalsFilePath({ RENTALS_FILE: 'tmp/alquileres.json' })).toBe(resolve(process.cwd(), 'tmp/alquileres.json'));
  });
});
