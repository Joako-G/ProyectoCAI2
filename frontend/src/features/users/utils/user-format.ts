import { isValidEmail } from '../../../utils/contact-format';
import type { ManagedUser, UserFormValues, UserPayload, UserRole } from '../types/user';

export const roleOptions: ReadonlyArray<{ value: UserRole; label: string }> = [
  { value: 'secretary', label: 'Secretaria' },
  { value: 'head_secretary', label: 'Jefa de secretaría' },
  { value: 'teacher', label: 'Docente' },
];

// 'system' is no user role: the audit log uses it for what the server does by itself.
const roleLabels: Record<string, string> = { ...Object.fromEntries(roleOptions.map(({ value, label }) => [value, label])), system: 'Automático' };

export const emptyUserForm: UserFormValues = { name: '', email: '', role: 'secretary', password: '', active: true, disciplineIds: [] };

export function roleLabel(role: string): string {
  return roleLabels[role] ?? role;
}

export function userInitial(name: string): string {
  return name.trim().charAt(0).toUpperCase();
}

export function toFormValues(user: ManagedUser): UserFormValues {
  return { name: user.name, email: user.email, role: user.role as UserRole, password: '', active: user.active, disciplineIds: user.disciplineIds ?? [] };
}

export const USER_EMAIL_MESSAGE = 'Ingrese un correo electrónico válido (por ejemplo, nombre@club.com).';
export const MAX_USER_EMAIL_LENGTH = 254;

/** The message to show when the typed email cannot be saved, or `undefined` when it is acceptable. */
export function userEmailError(email: string): string | undefined {
  const trimmed = email.trim();
  return trimmed.length > MAX_USER_EMAIL_LENGTH || !isValidEmail(trimmed) ? USER_EMAIL_MESSAGE : undefined;
}

/** A blank password keeps the current one; `active` is only sent when editing and `disciplineIds` only for teachers. */
export function toUserPayload(form: UserFormValues, editing: boolean): UserPayload {
  return {
    name: form.name.trim(),
    email: form.email.trim(),
    role: form.role,
    ...(form.role === 'teacher' ? { disciplineIds: form.disciplineIds } : {}),
    ...(form.password ? { password: form.password } : {}),
    ...(editing ? { active: form.active } : {}),
  };
}
