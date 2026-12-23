import type { Role } from '../users/user.types.js';

/**
 * The single place that says who may do what. Routes ask for a capability, never for a role.
 * Capabilities marked "future" have no route yet; they are declared so the decision is recorded once.
 */
export const permissions = {
  'members:read': ['secretary', 'head_secretary'],
  'members:write': ['secretary', 'head_secretary'],
  'memberships:read': ['secretary', 'head_secretary'],
  'disciplines:read': ['secretary', 'head_secretary'],
  'disciplines:write': ['head_secretary'],
  'users:manage': ['head_secretary'],
  // A teacher reads the students of the disciplines assigned to their own account (RF-20), nothing else.
  'roster:read': ['teacher'],
  // Payments: read, collect and annul are used by /api/payments. Cash count and reports are future.
  'payments:read': ['secretary', 'head_secretary'],
  'payments:collect': ['secretary', 'head_secretary'],
  'payments:annul': ['head_secretary'],
  'cashcount:run': ['head_secretary'],
  // Club expenses. PROVISIONAL(E4): the club has yet to confirm who may read and record them; both secretary roles for now.
  'expenses:read': ['secretary', 'head_secretary'],
  'expenses:write': ['secretary', 'head_secretary'],
  'reports:read': ['secretary', 'head_secretary'],
  'notices:read': ['secretary', 'head_secretary'],
  // The entrance check (RF-08): a DNI tells staff whether the member may enter. Provisional: there is no doorkeeper role yet.
  'access:check': ['secretary', 'head_secretary'],
  // Face profiles (RF-08, phase 2): enroll, remove and recognize a member's face. Provisional: the club has yet to confirm who may.
  'faces:manage': ['secretary', 'head_secretary'],
  'config:read': ['secretary', 'head_secretary'],
  'config:manage': ['head_secretary'],
  // The audit log (RF-27) is the head secretary's alone.
  'audit:read': ['head_secretary'],
  // The daily backup (RNF-03): see when the last copy ran and make one now. Provisional: the club has yet to confirm who may.
  'backup:run': ['head_secretary'],
  // "Actualizar ahora" in Morosos (RF-26): the daily run on demand. Reading the section uses notices:read.
  'standings:refresh': ['head_secretary'],
  // Rentals (RF-16): the head secretary manages the spaces, tenants and agreements. Charging uses payments:collect, annulling payments:annul.
  'rentals:manage': ['head_secretary'],
  // Summer camp (colonia): both secretary roles run it. The medical record is health data of minors, so reading and
  // writing it has its own capability; the same two roles for now.
  'camp:read': ['secretary', 'head_secretary'],
  'camp:manage': ['secretary', 'head_secretary'],
  'camp:medical': ['secretary', 'head_secretary'],
} as const satisfies Record<string, readonly Role[]>;

export type Capability = keyof typeof permissions;

/** Every capability granted to a role; an unknown role gets none. */
export function capabilitiesFor(role: string): Capability[] {
  return (Object.keys(permissions) as Capability[]).filter((capability) =>
    (permissions[capability] as readonly string[]).includes(role));
}
