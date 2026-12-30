import { toIsoDate } from '../../shared/date.js';
import { copyFolderInstant } from '../backup/backup.naming.js';
import type { ExpenseCategory } from '../expenses/expense.types.js';
import type { AuditEntityType, AuditEntry } from './audit.types.js';

/**
 * Where display labels come from. Each port returns only the fields a label needs, so the audit module never
 * sees names or DNI of members. Sources are read once per request, and only when an entry needs them.
 */
export interface AuditLabelSources {
  members(): Promise<ReadonlyArray<{ id: string; memberNumber: string }>>;
  disciplines(): Promise<ReadonlyArray<{ id: string; name: string }>>;
  users(): Promise<ReadonlyArray<{ id: string; name: string }>>;
  /** `memberId` is read only to filter the log by member; no label shows it. */
  payments(): Promise<ReadonlyArray<{ id: string; receiptNumber: number; memberId?: string }>>;
  cashCounts(): Promise<ReadonlyArray<{ id: string; businessDate: string }>>;
  /** Only the receipt number is read: a trial class is named by it, never by the person's name or DNI. Optional: without it the short fallback is shown. */
  trialClasses?(): Promise<ReadonlyArray<{ id: string; receiptNumber: number }>>;
  /** Only the receipt number is read: a camp charge is named by it, never by the child. Optional: without it the short fallback is shown. */
  campCharges?(): Promise<ReadonlyArray<{ id: string; receiptNumber: number }>>;
  /**
   * The rental catalog and charges. Only names and the receipt number are read: a tax id, a contact, an amount or a bank
   * reference never reaches a label. Optional: without it the short fallback is shown.
   */
  rentals?(): Promise<{
    spaces: ReadonlyArray<{ id: string; name: string }>;
    tenants: ReadonlyArray<{ id: string; name: string }>;
    agreements: ReadonlyArray<{ id: string; tenantId: string; spaceId: string }>;
    charges: ReadonlyArray<{ id: string; receiptNumber: number }>;
  }>;
  /** Only the category and the date are read: the description is free text that may name a person. Optional: without it the short fallback is shown. */
  expenses?(): Promise<ReadonlyArray<{ id: string; date: string; category: ExpenseCategory }>>;
}

/** The rows of a source that need an id lookup, keyed by the entity type they describe. */
type LookupType = 'member' | 'discipline' | 'user' | 'payment' | 'cash_count' | 'face_profile' | 'activity_pause' | 'member_scholarship' | 'trial_class' | 'rental_space' | 'rental_tenant' | 'rental_agreement' | 'rental' | 'expense' | 'camp_charge';
type Names = ReadonlyMap<string, string>;

const kindLabels: Record<AuditEntityType, string> = {
  member: 'Socio',
  member_category: 'Categoría de socio',
  discipline: 'Disciplina',
  user: 'Usuario',
  tariff: 'Tarifa desde',
  surcharge_tiers: 'Recargos por pago tardío',
  proration_rule: 'Prorrateo',
  class_pass_rule: 'Inscripción por clase',
  deregistration_threshold: 'Baja por falta de pago',
  payment: 'Pago',
  cash_count: 'Arqueo',
  expense: 'Gasto',
  backup: 'Respaldo',
  face_profile: 'Perfil facial',
  activity_pause: 'Sin actividad',
  scholarship_type: 'Tipo de beca',
  member_scholarship: 'Beca',
  trial_class: 'Clase de prueba',
  rental_space: 'Espacio de alquiler',
  rental_tenant: 'Inquilino',
  rental_agreement: 'Convenio de alquiler',
  rental: 'Alquiler',
  camp_season: 'Temporada de colonia',
  // No lookup: a child is never named in the log, only the start of the record's id.
  camp_enrollment: 'Inscripción de colonia',
  camp_medical_record: 'Ficha médica de colonia',
  camp_medical_purge: 'Borrado de fichas médicas de colonia',
  camp_charge: 'Cobro de colonia',
};

// A club has one of each, so the id adds nothing and only the fixed name is shown.
const singletons: ReadonlySet<AuditEntityType> = new Set(['surcharge_tiers', 'proration_rule', 'class_pass_rule', 'deregistration_threshold', 'camp_season']);

// The names the expenses screen shows (frontend/src/features/expenses/utils/expense-format.ts).
const expenseCategoryLabels: Record<ExpenseCategory, string> = {
  services: 'Servicios',
  maintenance: 'Mantenimiento',
  supplies: 'Insumos',
  salaries: 'Sueldos',
  other: 'Otros',
};

/** `2026-11-01` -> `01/11/2026`. */
const dayMonthYear = (isoDate: string) => isoDate.split('-').reverse().join('/');

const lookups: Record<LookupType, { read: (sources: AuditLabelSources) => Promise<Array<[string, string]>>; text: (value: string) => string }> = {
  member: { read: async (s) => (await s.members()).map((row) => [row.id, row.memberNumber]), text: (value) => `Socio ${value}` },
  discipline: { read: async (s) => (await s.disciplines()).map((row) => [row.id, row.name]), text: (value) => `Disciplina ${value}` },
  user: { read: async (s) => (await s.users()).map((row) => [row.id, row.name]), text: (value) => `Usuario ${value}` },
  payment: { read: async (s) => (await s.payments()).map((row) => [row.id, String(row.receiptNumber)]), text: (value) => `Pago N.º ${value}` },
  // A face profile is keyed by its member's id, so it is named by the member number, never by a name.
  face_profile: { read: async (s) => (await s.members()).map((row) => [row.id, row.memberNumber]), text: (value) => `Perfil facial del socio ${value}` },
  // A month without activity is keyed by its member's id, so it is named by the member number, never by a name.
  activity_pause: { read: async (s) => (await s.members()).map((row) => [row.id, row.memberNumber]), text: (value) => `Sin actividad del socio ${value}` },
  // So is a scholarship.
  member_scholarship: { read: async (s) => (await s.members()).map((row) => [row.id, row.memberNumber]), text: (value) => `Beca del socio ${value}` },
  trial_class: { read: async (s) => ((await s.trialClasses?.()) ?? []).map((row) => [row.id, String(row.receiptNumber)]), text: (value) => `Clase de prueba N.º ${value}` },
  camp_charge: { read: async (s) => ((await s.campCharges?.()) ?? []).map((row) => [row.id, String(row.receiptNumber)]), text: (value) => `Cobro de colonia N.º ${value}` },
  rental_space: { read: async (s) => ((await s.rentals?.())?.spaces ?? []).map((row) => [row.id, row.name]), text: (value) => `Espacio ${value}` },
  rental_tenant: { read: async (s) => ((await s.rentals?.())?.tenants ?? []).map((row) => [row.id, row.name]), text: (value) => `Inquilino ${value}` },
  rental_agreement: {
    read: async (s) => {
      const data = await s.rentals?.();
      if (!data) return [];
      const tenantName = new Map(data.tenants.map((row) => [row.id, row.name]));
      const spaceName = new Map(data.spaces.map((row) => [row.id, row.name]));
      return data.agreements.map((row): [string, string] => [row.id, `${tenantName.get(row.tenantId) ?? '?'} en ${spaceName.get(row.spaceId) ?? '?'}`]);
    },
    text: (value) => `Convenio de ${value}`,
  },
  rental: { read: async (s) => ((await s.rentals?.())?.charges ?? []).map((row) => [row.id, String(row.receiptNumber)]), text: (value) => `Alquiler N.º ${value}` },
  cash_count: { read: async (s) => (await s.cashCounts()).map((row) => [row.id, row.businessDate]), text: (value) => `Arqueo del ${dayMonthYear(value)}` },
  expense: {
    read: async (s) => ((await s.expenses?.()) ?? []).map((row) => [row.id, `Gasto ${expenseCategoryLabels[row.category]} del ${dayMonthYear(row.date)}`]),
    text: (value) => value,
  },
};

const isLookup = (type: AuditEntityType): type is LookupType => type in lookups;

/** A short readable form for a record that cannot be resolved: the kind and the start of its id. */
function fallbackLabel(type: AuditEntityType, id: string): string {
  return `${kindLabels[type]} ${id.length > 8 ? `${id.slice(0, 8)}…` : id}`;
}

/**
 * Resolves the label of every entry at read time. The log never stores labels, so a renamed or removed record
 * cannot leave stale text in it and no personal data is copied into it. A source that fails only costs its
 * entries the short fallback.
 */
export async function resolveEntityLabels(entries: readonly AuditEntry[], sources?: AuditLabelSources): Promise<string[]> {
  const needed = new Set<LookupType>();
  for (const { entityType } of entries) if (isLookup(entityType)) needed.add(entityType);

  const names = new Map<LookupType, Names>();
  await Promise.all(
    [...needed].map(async (type) => {
      if (!sources) return;
      try {
        names.set(type, new Map(await lookups[type].read(sources)));
      } catch (error) {
        // Names the kind only: no ids and no file content.
        console.error(`Could not read the ${type} records to label the audit log`, error);
      }
    }),
  );

  return entries.map(({ entityType, entityId }) => {
    if (singletons.has(entityType)) return kindLabels[entityType];
    if (entityType === 'tariff') return `${kindLabels.tariff} ${entityId}`;
    if (entityType === 'backup') {
      // The id is the copy's folder name, which carries its date.
      const madeAt = copyFolderInstant(entityId);
      if (madeAt) return `${kindLabels.backup} del ${dayMonthYear(toIsoDate(madeAt))}`;
    }
    if (entityType === 'camp_medical_purge') {
      // The id carries the season's first day and how many records were deleted.
      const [, startDate, count] = /^(\d{4}-\d{2}-\d{2})_(\d+)$/.exec(entityId) ?? [];
      if (startDate && count) return `${kindLabels[entityType]} (temporada desde el ${dayMonthYear(startDate)}): ${count} ${count === '1' ? 'ficha' : 'fichas'}`;
    }
    if (isLookup(entityType)) {
      const value = names.get(entityType)?.get(entityId);
      if (value !== undefined) return lookups[entityType].text(value);
    }
    return fallbackLabel(entityType, entityId);
  });
}
