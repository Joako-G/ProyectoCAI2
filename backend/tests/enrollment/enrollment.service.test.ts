import { describe, expect, it, vi } from 'vitest';
import { createEnrollmentService } from '../../src/modules/enrollment/enrollment.service.js';
import { ConflictError, EnrollmentCollectionError } from '../../src/shared/errors.js';
import type { Member, MemberCreateInput } from '../../src/modules/members/member.types.js';
import type { Payment, RegisterPaymentInput } from '../../src/modules/payments/payment.types.js';

const ACTOR = 'user-secretary';

const INPUT = { firstName: 'Mateo', lastName: 'Ríos', dni: '43120877' } as unknown as MemberCreateInput;
const PAYMENT_INPUT = { concepts: [{ kind: 'enrollment' }], method: 'cash' } as unknown as RegisterPaymentInput;

const MEMBER = { id: 'member-new', memberNumber: '0003', createdAt: '2026-12-23T20:00:00.000Z', updatedAt: '2026-12-23T20:00:00.000Z' } as unknown as Member;
const PAYMENT = { id: 'payment-1', memberId: 'member-new', receiptNumber: 7 } as unknown as Payment;

/** The three ports the orchestrator drives, each answering what the case under test needs. */
function setup(options: {
  register?: () => Promise<Payment>;
  listForMember?: () => Promise<Payment[]>;
  removeNewlyCreated?: () => Promise<boolean>;
  removeForMember?: () => Promise<void>;
} = {}) {
  const calls = {
    create: vi.fn(async () => MEMBER),
    removeNewlyCreated: vi.fn(options.removeNewlyCreated ?? (async () => true)),
    removeForMember: vi.fn(options.removeForMember ?? (async () => undefined)),
    register: vi.fn(options.register ?? (async () => PAYMENT)),
    listForMember: vi.fn(options.listForMember ?? (async () => [] as Payment[])),
  };
  const service = createEnrollmentService({
    members: { list: async () => [], create: calls.create, removeNewlyCreated: calls.removeNewlyCreated },
    memberships: { removeForMember: calls.removeForMember },
    payments: { list: async () => [], register: calls.register, listForMember: calls.listForMember },
  });
  return { service, calls };
}

describe('registering a new member and collecting are one act', () => {
  it('answers the member and the payment when both succeed, and compensates nothing', async () => {
    const { service, calls } = setup();
    expect(await service.registerNewMember(INPUT, PAYMENT_INPUT, ACTOR)).toEqual({ member: MEMBER, payment: PAYMENT });
    expect(calls.register).toHaveBeenCalledWith(MEMBER.id, PAYMENT_INPUT, ACTOR);
    expect(calls.removeNewlyCreated).not.toHaveBeenCalled();
    expect(calls.removeForMember).not.toHaveBeenCalled();
  });

  // The whole point: a failed collection must not leave a member behind, because the payments module reads
  // "has paid something" as "was enrolled", and that member's enrollment could never be charged again.
  it('removes the member and its memberships when the collection fails, and reports the original error', async () => {
    const refusal = new ConflictError('Already paid: enrollment');
    const { service, calls } = setup({ register: async () => { throw refusal; } });

    // Wrapped, not replaced: the stage says the data was fine and the charge was not, and `reason` keeps the refusal.
    await expect(service.registerNewMember(INPUT, PAYMENT_INPUT, ACTOR)).rejects.toMatchObject({ name: 'EnrollmentCollectionError', reason: refusal });
    expect(calls.removeNewlyCreated).toHaveBeenCalledWith(MEMBER, ACTOR);
    expect(calls.removeForMember).toHaveBeenCalledWith(MEMBER.id);
  });

  it('never removes a member that already has a payment', async () => {
    const { service, calls } = setup({
      register: async () => { throw new ConflictError('nope'); },
      listForMember: async () => [PAYMENT],
    });

    await expect(service.registerNewMember(INPUT, PAYMENT_INPUT, ACTOR)).rejects.toBeInstanceOf(EnrollmentCollectionError);
    expect(calls.removeNewlyCreated).not.toHaveBeenCalled();
    expect(calls.removeForMember).not.toHaveBeenCalled();
  });

  it('leaves the memberships alone when the member was not the row this request created', async () => {
    const { service, calls } = setup({
      register: async () => { throw new ConflictError('nope'); },
      removeNewlyCreated: async () => false,
    });

    await expect(service.registerNewMember(INPUT, PAYMENT_INPUT, ACTOR)).rejects.toBeInstanceOf(EnrollmentCollectionError);
    expect(calls.removeForMember).not.toHaveBeenCalled();
  });

  // The secretary must learn why the collection failed; a compensation that broke too would only hide it.
  it('reports the collection failure even when the compensation itself fails', async () => {
    const refusal = new ConflictError('Already paid: enrollment');
    const { service } = setup({
      register: async () => { throw refusal; },
      removeNewlyCreated: async () => { throw new Error('the database went away'); },
    });

    await expect(service.registerNewMember(INPUT, PAYMENT_INPUT, ACTOR)).rejects.toMatchObject({ name: 'EnrollmentCollectionError', reason: refusal });
  });

  it('reports a creation failure untouched, with nothing to compensate', async () => {
    const duplicate = new ConflictError('DNI already registered');
    const service = createEnrollmentService({
      members: { list: async () => [], create: async () => { throw duplicate; }, removeNewlyCreated: async () => true },
      memberships: { removeForMember: async () => undefined },
      payments: { list: async () => [], register: async () => PAYMENT, listForMember: async () => [] },
    });

    await expect(service.registerNewMember(INPUT, PAYMENT_INPUT, ACTOR)).rejects.toBe(duplicate);
  });
});

describe('the members who were never collected', () => {
  const member = (id: string, status = 'active') => ({ id, status } as unknown as Member);
  const paymentOf = (memberId: string, annulled = false) =>
    ({ id: `payment-${memberId}`, memberId, ...(annulled ? { annulment: { reason: 'test' } } : {}) } as unknown as Payment);

  function uncollected(stored: Member[], paid: Payment[]) {
    return createEnrollmentService({
      members: { list: async () => stored, create: async () => MEMBER, removeNewlyCreated: async () => true },
      memberships: { removeForMember: async () => undefined },
      payments: { list: async () => paid, register: async () => PAYMENT, listForMember: async () => [] },
    }).uncollectedMembers();
  }

  it('finds an active member with no payment at all', async () => {
    expect(await uncollected([member('orphan')], [])).toEqual([member('orphan')]);
  });

  it('leaves out a member who has a live payment', async () => {
    expect(await uncollected([member('paid')], [paymentOf('paid')])).toEqual([]);
  });

  // An annulled payment settles nothing, so the member is as uncollected as one who never paid.
  it('still finds a member whose only payment was annulled', async () => {
    expect(await uncollected([member('annulled')], [paymentOf('annulled', true)])).toEqual([member('annulled')]);
  });

  it('leaves out a member who is no longer active', async () => {
    expect(await uncollected([member('gone', 'inactive')], [])).toEqual([]);
  });
});
