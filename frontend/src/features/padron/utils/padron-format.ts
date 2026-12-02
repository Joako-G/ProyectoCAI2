import { formatIsoDate } from '../../members/utils/member-format';
import type { PadronRow, PadronStatusFilter } from '../types/padron';

export const STATUS_OPTIONS: ReadonlyArray<{ value: PadronStatusFilter; label: string }> = [
  { value: 'active', label: 'Activos' },
  { value: 'inactive', label: 'Inactivos o dados de baja' },
  { value: 'all', label: 'Todos' },
];

export const DEFAULT_MIN_MONTHS = 6;

export const tenureLabel = (months: number) => `${months} ${months === 1 ? 'mes' : 'meses'}`;

export const statusLabel = ({ status, endDate }: Pick<PadronRow, 'status' | 'endDate'>) =>
  status === 'active' ? 'Activo' : endDate ? `Baja el ${formatIsoDate(endDate)}` : 'Baja';

export const countLabel = (count: number) => `${count} ${count === 1 ? 'socio' : 'socios'} en el padrón`;
