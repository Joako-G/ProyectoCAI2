import type { RentalAnnulment, RentalCharge, RentalData, RentalKind, RentalRows } from './rental.types.js';

/** `share` only needs the row to stay as it is until the end of the transaction; `update` is for a change to it. */
export type RentalRowLock = 'share' | 'update';

/**
 * The unit of work of one catalog change, charge or annulment. Everything it does belongs to ONE database
 * transaction: the checks, the receipt number and the writes either all commit or none does.
 */
export interface RentalTransaction {
  /** The row of a catalog, locked until the end of the transaction; undefined when there is none with that id. */
  get<K extends RentalKind>(kind: K, id: string, lock: RentalRowLock): Promise<RentalRows[K] | undefined>;
  /**
   * Stores a new row. Throws a `ConflictError` when a space name (compared ignoring case and accents, inactive spaces
   * included) is taken, or when an active agreement already exists for the tenant and space.
   */
  insert<K extends RentalKind>(kind: K, row: RentalRows[K]): Promise<void>;
  /** Replaces the row with the same id. Throws the same `ConflictError`s as `insert`. */
  update<K extends RentalKind>(kind: K, row: RentalRows[K]): Promise<void>;
  /** The active agreement of the tenant for the space, if any. */
  findActiveAgreement(tenantId: string, spaceId: string): Promise<RentalRows['agreement'] | undefined>;
  /** Serializes the charges of one tenant, space and month: waits for any other transaction holding them, then holds until the end. */
  lockCharge(tenantId: string, spaceId: string, period: string): Promise<void>;
  /** The live (not annulled) charge that was recorded with this idempotency key. */
  findChargeByRequestId(requestId: string): Promise<RentalCharge | undefined>;
  /** Whether a live (not annulled) charge exists for the tenant, space and month. */
  isMonthCharged(tenantId: string, spaceId: string, period: string): Promise<boolean>;
  /** Takes the next number of the shared receipt series; it is returned to the series if the transaction rolls back. */
  nextReceiptNumber(): Promise<number>;
  /** Stores the charge. Throws a `ConflictError` when its request id, or its month for the tenant and space, belongs to another live charge. */
  insertCharge(charge: RentalCharge): Promise<void>;
  /** Locks the charge for an annulment; undefined when there is no such charge. */
  lockChargeForAnnulment(id: string): Promise<RentalCharge | undefined>;
  /** Records the annulment on the charge and answers it. */
  annulCharge(id: string, annulment: RentalAnnulment): Promise<RentalCharge>;
}

export interface RentalRepository {
  /** The spaces, tenants, agreements and charges, each in the order they were stored. Nothing stored reads as four empty lists. */
  read(): Promise<RentalData>;
  /** Every charge, in the order they were stored: what the revenue report reads. */
  listCharges(): Promise<RentalCharge[]>;
  /** Runs `work` in one transaction: it commits when `work` returns and rolls back everything when it throws. */
  inTransaction<R>(work: (tx: RentalTransaction) => Promise<R>): Promise<R>;
}
