/** What the server lets a signed-in user do; mirrors the back-end capability policy. */
export type Capability =
  | 'members:read'
  | 'members:write'
  | 'memberships:read'
  | 'disciplines:read'
  | 'disciplines:write'
  | 'users:manage'
  | 'roster:read'
  | 'payments:read'
  | 'payments:collect'
  | 'payments:annul'
  | 'notices:read'
  | 'access:check'
  | 'faces:manage'
  | 'cashcount:run'
  | 'expenses:read'
  | 'expenses:write'
  | 'reports:read'
  | 'config:read'
  | 'config:manage'
  | 'audit:read'
  | 'backup:run'
  | 'standings:refresh'
  | 'rentals:manage'
  | 'camp:read'
  | 'camp:manage'
  | 'camp:medical';

/** The signed-in account as returned by `POST /auth/login`, with the capabilities of its role. */
export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: string;
  capabilities: Capability[];
}

export type LoginStatus = 'idle' | 'pending' | 'error';
