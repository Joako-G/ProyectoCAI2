import { request, sendJson } from '../../members/services/members-api';
import type { Member, MemberCreateInput } from '../../members/types/member';
import type { ChargeConcept, Payment, PaymentMethod } from '../../payments/types/payment';

/** What the server answers when a new member is taken on: the member and the enrollment that paid for them. */
export interface Enrollment {
  member: Member;
  payment: Payment;
}

export interface EnrollmentCollection {
  concepts: ChargeConcept[];
  method: PaymentMethod;
  /** One key for this enrollment, so a retry after a failure can never charge twice. */
  requestId: string;
}

/**
 * Registers a new member and collects their enrollment in one request. A failure leaves nothing stored: the server
 * removes the member when the collection fails, so a retry starts clean and never needs a half-saved member to be
 * picked up from Cobros. A failed collection is marked with `stage: "collection"` on the error, which is what tells
 * the screen to retry the charge rather than send the secretary back to the form. With `scholarshipTypeId` the member
 * is granted that scholarship from this month, for the months its kind lasts.
 */
export function registerEnrollment(member: MemberCreateInput, payment: EnrollmentCollection, scholarshipTypeId?: string): Promise<Enrollment> {
  return request<Enrollment>('/api/enrollment', sendJson('POST', { member, payment, ...(scholarshipTypeId ? { scholarship: { typeId: scholarshipTypeId } } : {}) }));
}

/** The active members who were never collected, so an enrollment that escaped is visible instead of silent. */
export function fetchUncollectedMembers(signal?: AbortSignal): Promise<Member[]> {
  return request<Member[]>('/api/enrollment/uncollected', { signal });
}
