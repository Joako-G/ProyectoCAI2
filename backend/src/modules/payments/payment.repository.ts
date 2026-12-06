import type { Queryable } from '../../database/transaction.js';
import type { Payment, PaymentAnnulment } from './payment.types.js';

/**
 * The unit of work of one registration or annulment. Everything it does belongs to ONE database transaction: the
 * receipt number, the payment, and (through `client`) the re-registration close either all commit or none does.
 */
export interface PaymentTransaction {
  /** The transaction's connection, for collaborators that must join it (closing a deregistration record). */
  client: Queryable;
  /** Serializes this member's registrations: waits for any other transaction holding the member, then holds it until the end. */
  lockMember(memberId: string): Promise<void>;
  /** Every payment of the member, annulled ones included, in the order they were stored. */
  listForMember(memberId: string): Promise<Payment[]>;
  /** The live (not annulled) payment that was registered with this idempotency key. */
  findByRequestId(requestId: string): Promise<Payment | undefined>;
  /** Takes the next number of the shared receipt series; it is returned to the series if the transaction rolls back. */
  nextReceiptNumber(): Promise<number>;
  /** Stores the payment. Throws a `ConflictError` when its request id already belongs to another live payment. */
  insert(payment: Payment): Promise<void>;
  /** Locks the payment's member and then the payment itself for an annulment; undefined when there is no such payment. */
  lockForAnnulment(paymentId: string): Promise<Payment | undefined>;
  /** Records the annulment on the payment and answers it. */
  annul(paymentId: string, annulment: PaymentAnnulment): Promise<Payment>;
}

export interface PaymentRepository {
  /** Every payment, in the order they were stored. No payments reads as an empty list. */
  list(): Promise<Payment[]>;
  /** Runs `work` in one transaction: it commits when `work` returns and rolls back everything when it throws. */
  inTransaction<R>(work: (tx: PaymentTransaction) => Promise<R>): Promise<R>;
}
