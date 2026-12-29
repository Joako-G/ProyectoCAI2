import { useMemo } from 'react';
import type { CashCount } from '../../cashcount/types/cashcount';
import { formatIsoDate } from '../../members/utils/member-format';
import { methodLabel } from '../../payments/utils/payment-format';
import type { RevenueReport } from '../types/report';
import { conceptTotalLabel, formatAmount, formatShare, issuedLabel, rangeLabel, revenueTitle } from '../utils/report-format';
import { revenueMismatches } from '../utils/report-totals';
import { CashClosing } from './CashClosing';
import { ReportFrame } from './ReportFrame';
import { ReportLetterhead } from './ReportLetterhead';
import { SignatureBlock } from './SignatureBlock';

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

/** The TOTAL row closing a table: the label spans the leading columns and each cell is one figure. */
function TotalRow({ cells, span = 1, labels = [] }: { cells: React.ReactNode[]; span?: number; labels?: string[] }) {
  return (
    <tr className="report-table__total">
      <th scope="row" colSpan={span}>TOTAL</th>
      {cells.map((cell, index) => <td key={index} className="report-mono report-amount" data-label={labels[index]}>{cell}</td>)}
    </tr>
  );
}

// A receipt without a member is paid by a person for a trial class, by a tenant for a rental or for a camp child.
const payerKind = (concepts: RevenueReport['receipts'][number]['concepts']) =>
  concepts.includes('rental') ? 'alquiler' : concepts.includes('camp') ? 'colonia' : 'clase de prueba';
const receiptPerson = ({ member, payer, concepts }: RevenueReport['receipts'][number]) =>
  member ? `${member.fullName} (N° ${member.memberNumber})` : payer ? `${payer.fullName} (${payerKind(concepts)})` : '—';

/** Presentational: the revenue of one period with the figures that add up to its total, ready to print and sign. */
export function RevenueResult({ report, issuedBy, cashCount }: { report: RevenueReport; issuedBy?: string; cashCount?: CashCount }) {
  const issuedAt = useMemo(() => new Date(), [report]);
  const mismatches = revenueMismatches(report);
  const operations = new Map(report.operationsByConcept.map(({ concept, count }) => [concept, count]));
  const cashExpected = report.byMethod.find(({ method }) => method === 'cash')?.total ?? 0;
  const conceptSum = sum(report.byConcept.map((row) => row.total));
  const methodSum = sum(report.byMethod.map((row) => row.total));
  const receiptSum = sum(report.receipts.map((row) => row.total));

  return (
    <section className="report-sheet" aria-label="Resultado de recaudación">
      <ReportFrame header={<ReportLetterhead issuedBy={issuedBy} issuedAt={issuedAt} />}>
      <div className="report-head">
        <h2 className="report-title report-title--screen-only">{revenueTitle(report.granularity)}</h2>
        {/* A single day's date is not printed; a week or a month keeps its range, which nothing else on the sheet says. */}
        <p className={report.from === report.to ? 'report-result__range report-title--screen-only' : 'report-result__range'}>{rangeLabel(report)}</p>
        <p className="report-result__total">
          <span>Total recaudado</span> <strong data-testid="revenue-total">{formatAmount(report.total)}</strong>
        </p>

        {mismatches.length > 0 ? (
          <p className="report-warning" role="alert">
            <strong>Atención: los totales no coinciden.</strong> No suma el total recaudado: {mismatches.join(', ')}. No use este informe hasta revisarlo.
          </p>
        ) : null}

        <dl className="report-summary">
          <div><dt>Recibos emitidos</dt><dd>{report.issued ? `${issuedLabel(report.issued)} (${report.issued.count})` : 'Ninguno'}</dd></div>
          <div><dt>Recibos válidos</dt><dd>{report.receipts.length}</dd></div>
          <div><dt>Recibos anulados</dt><dd>{report.annulled.count}</dd></div>
        </dl>
        {report.annulled.count > 0 ? (
          <p className="members-page__notice">
            Pagos anulados, no incluidos en el total: {report.annulled.count} por {formatAmount(report.annulled.total)}
          </p>
        ) : null}

      </div>

      {report.receipts.length === 0 ? (
        <p className="members-page__notice">No hubo cobros en el período.</p>
      ) : (
        <>
          <section className="report-section" aria-label="Por concepto">
            <h3 className="report-section__title">Por concepto</h3>
            <table className="members-table members-table--stack report-table">
              <caption className="visually-hidden">Recaudación por concepto</caption>
              <thead>
                <tr className="table-head"><th scope="col">Concepto</th><th scope="col" className="report-amount">Cant. de operaciones</th><th scope="col" className="report-amount">% del total</th><th scope="col" className="report-amount">Importe</th></tr>
              </thead>
              <tbody>
                {report.byConcept.map(({ concept, total }) => (
                  <tr key={concept}>
                    <td>{conceptTotalLabel(concept)}</td>
                    <td className="report-mono report-amount" data-label="Cant. de operaciones">{operations.get(concept) ?? 0}</td>
                    <td className="report-mono report-amount" data-label="% del total">{formatShare(total, report.total)}</td>
                    <td className="report-mono report-amount" data-label="Importe">{formatAmount(total)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <TotalRow labels={['Cant. de operaciones', '% del total', 'Importe']} cells={[sum(report.operationsByConcept.map((row) => row.count)), formatShare(conceptSum, report.total), formatAmount(conceptSum)]} />
              </tfoot>
            </table>
          </section>

          <section className="report-section" aria-label="Por medio de pago">
            <h3 className="report-section__title">Por medio de pago</h3>
            <table className="members-table members-table--stack report-table">
              <caption className="visually-hidden">Recaudación por medio de pago</caption>
              <thead><tr className="table-head"><th scope="col">Medio de pago</th><th scope="col" className="report-amount">% del total</th><th scope="col" className="report-amount">Importe</th></tr></thead>
              <tbody>
                {report.byMethod.map(({ method, total }) => (
                  <tr key={method}>
                    <td>{methodLabel(method)}</td>
                    <td className="report-mono report-amount" data-label="% del total">{formatShare(total, report.total)}</td>
                    <td className="report-mono report-amount" data-label="Importe">{formatAmount(total)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <TotalRow labels={['% del total', 'Importe']} cells={[formatShare(methodSum, report.total), formatAmount(methodSum)]} />
              </tfoot>
            </table>
          </section>

          <section className="report-section report-section--receipts" aria-label="Detalle de recibos">
            <h3 className="report-section__title">Detalle de recibos</h3>
            <table className="members-table members-table--stack report-table report-table--receipts">
              <caption className="visually-hidden">Comprobantes del período</caption>
              <thead>
                <tr className="table-head">
                  <th scope="col">N° de recibo</th><th scope="col">Fecha</th><th scope="col">Socio</th><th scope="col">Concepto</th><th scope="col">Medio de pago</th><th scope="col" className="report-amount">Importe</th>
                </tr>
              </thead>
              <tbody>
                {report.receipts.map((receipt) => (
                  <tr key={receipt.receiptNumber}>
                    <td className="report-mono" data-label="N° de recibo">{receipt.receiptNumber}</td>
                    <td className="report-mono" data-label="Fecha">{formatIsoDate(receipt.date)}</td>
                    <td data-label="Socio">{receiptPerson(receipt)}</td>
                    <td data-label="Concepto">{receipt.concepts.map(conceptTotalLabel).join(', ')}</td>
                    <td data-label="Medio de pago">{methodLabel(receipt.method)}</td>
                    <td className="report-mono report-amount" data-label="Importe">{formatAmount(receipt.total)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <TotalRow span={5} labels={['Importe']} cells={[formatAmount(receiptSum)]} />
              </tfoot>
            </table>
          </section>
        </>
      )}

      {report.granularity === 'daily' ? <CashClosing expectedCash={cashExpected} cashCount={cashCount} /> : null}
      <SignatureBlock />
      </ReportFrame>
    </section>
  );
}
