import { formatIsoDate } from '../../members/utils/member-format';
import type { HistoryMonthRows } from '../types/history';
import { formatCell, formatHistoryAmount, groupByDate } from '../utils/history-format';

const receipts = (count: number) => `${count} ${count === 1 ? 'recibo' : 'recibos'}`;
// The sheets leave a zero amount empty; so does the screen.
const amountCell = (value: number | undefined) => (value ? formatHistoryAmount(value) : '');

/**
 * One month as its sheet has it: the sheet's own labels and column order, the receipts grouped by date with the
 * subtotal of each date, and the total of the month at the end. Read-only.
 */
export function HistoryMonthTable({ month, rows }: HistoryMonthRows) {
  const groups = groupByDate(rows, month.moneyFirst);
  const label = (text: string, index: number) => <th key={index} scope="col">{text}</th>;

  return (
    <div className="history-table__scroll">
      <table className="members-table history-table">
        <caption className="visually-hidden">Recibos de {month.sheetName}</caption>
        <thead>
          <tr className="table-head">{month.labels.map(label)}</tr>
        </thead>
        {groups.map((group) => (
          <tbody key={group.date ?? 'sin-fecha'}>
            {group.rows.map((row) => (
              <tr key={row.rowNumber}>
                {month.labels.map((_unused, index) => (
                  <td key={index} className={index >= month.moneyFirst ? 'history-table__money' : undefined}>
                    {formatCell(row.cells[index] ?? null, index >= month.moneyFirst)}
                  </td>
                ))}
              </tr>
            ))}
            <tr className="history-table__subtotal">
              <th scope="row" colSpan={month.moneyFirst}>
                {group.date ? `Subtotal ${formatIsoDate(group.date)}` : 'Subtotal sin fecha'} ({receipts(group.rows.length)})
              </th>
              {group.totals.map((value, index) => <td key={index} className="history-table__money">{amountCell(value)}</td>)}
            </tr>
          </tbody>
        ))}
        <tfoot>
          <tr className="history-table__total">
            <th scope="row" colSpan={month.moneyFirst}>Total de {month.sheetName} ({receipts(month.receiptCount)})</th>
            {month.columnTotals.map((value, index) => <td key={index} className="history-table__money">{amountCell(value)}</td>)}
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
