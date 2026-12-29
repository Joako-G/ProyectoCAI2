/** Whether an enrollment has a live charge, in the colours the members list uses for an account. */
export function ChargeChip({ charged }: { charged: boolean }) {
  return <span className={`account-chip account-chip--${charged ? 'upToDate' : 'debtors'}`}>{charged ? 'Cobrado' : 'Sin cobrar'}</span>;
}
