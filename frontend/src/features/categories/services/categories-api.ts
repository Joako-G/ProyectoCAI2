import { ApiError, request, sendJson } from '../../members/services/members-api';
import type { Category, CategoryInput, CategoryStatusFilter } from '../types/category';

// The HTTP plumbing and error contract are shared with the members client.
export { ApiError };

function categoryUrl(id: string, action = ''): string {
  return `/api/member-categories/${encodeURIComponent(id)}${action}`;
}

/**
 * The club's categories. `status` filters them: 'active' is what the member form offers, and 'all' is what
 * Configuración lists, because a retired category still has to be visible to be reactivated.
 */
export function fetchCategories(status: CategoryStatusFilter, signal?: AbortSignal): Promise<Category[]> {
  const query = status === 'all' ? '' : `?status=${status}`;
  return request<Category[]>(`/api/member-categories${query}`, { signal });
}

export function createCategory(input: CategoryInput): Promise<Category> {
  return request<Category>('/api/member-categories', sendJson('POST', input));
}

export function updateCategory(id: string, input: CategoryInput): Promise<Category> {
  return request<Category>(categoryUrl(id), sendJson('PUT', input));
}

export function deactivateCategory(id: string): Promise<Category> {
  return request<Category>(categoryUrl(id, '/deactivate'), sendJson('POST'));
}

export function reactivateCategory(id: string): Promise<Category> {
  return request<Category>(categoryUrl(id, '/reactivate'), sendJson('POST'));
}
