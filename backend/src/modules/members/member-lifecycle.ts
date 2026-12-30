// A port owned by the members module so that other modules (face profiles, the member's debt) can react to a
// deactivation and a reactivation without members importing them or any database. The server wires it.
export interface MemberLifecycle {
  /** Runs once the member is saved: a failing listener never undoes the deactivation. */
  onMemberDeactivated(memberId: string, actorId: string): Promise<void>;
  /**
   * Runs before the member is active again, and a failure leaves them inactive: what they will owe depends on it.
   * `mistake` means the deactivation should not have happened, so it must leave nothing behind.
   */
  onMemberReactivating?(memberId: string, actorId: string, mistake: boolean): Promise<void>;
  /** Runs once the member is active again: a failing listener never undoes the reactivation. */
  onMemberReactivated?(memberId: string): Promise<void>;
}
