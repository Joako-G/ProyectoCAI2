import { useMemo } from 'react';
import { formatPeriod, formatPesos } from '../../pricing/utils/pricing-format';
import type { DisciplineSettlement } from '../types/report';
import { studentMonth } from '../utils/report-format';
import { SETTLEMENT_AMOUNT_NOTE } from '../utils/report-export';
import { ReportFrame } from './ReportFrame';
import { ReportLetterhead } from './ReportLetterhead';

/** Presentational: a discipline's fees, classes and trial classes for a month, and the up-to-date members who paid the fee. No DNI, by the club's decision. */
export function SettlementResult({ report, issuedBy }: { report: DisciplineSettlement; issuedBy?: string }) {
  const issuedAt = useMemo(() => new Date(), [report]);
  const month = formatPeriod(report.period);
  return (
    <section className="report-sheet" aria-label="Resultado de liquidación">
      <ReportFrame header={<ReportLetterhead issuedBy={issuedBy} issuedAt={issuedAt} />}>
      <div className="report-head">
        <h2 className="report-title">Liquidación de {report.discipline.name}</h2>
        <p className="report-result__range">{report.discipline.name}, {month}</p>
        <p className="report-result__total">
          <span>Cuotas de la disciplina</span> <strong data-testid="settlement-fees">{formatPesos(report.feeTotal)}</strong>
        </p>
        <p className="report-result__total">
          <span>Clases de prueba ({report.trialClasses.count}), 100% para el profesor</span>{' '}
          <strong data-testid="settlement-trial-classes">{formatPesos(report.trialClasses.total)}</strong>
        </p>
        <p className="report-result__total">
          <span>Clases sueltas ({report.classPasses.count}), parte de la disciplina</span>{' '}
          <strong data-testid="settlement-class-passes">{formatPesos(report.classPasses.disciplineTotal)}</strong>
        </p>
        {/* The PDF is handed to the teacher, so what belongs to the club stays on the screen. */}
        <p className="report-result__total report-result__total--secondary report-result__total--screen-only">
          <span>Clases sueltas (para el club)</span>{' '}
          <strong data-testid="settlement-class-passes-club">{formatPesos(report.classPasses.total - report.classPasses.disciplineTotal)}</strong>
        </p>
        <p className="report-result__range">{SETTLEMENT_AMOUNT_NOTE}</p>
      </div>

      {report.students.length === 0 ? (
        <p className="members-page__notice">Ningún socio al día pagó la cuota de esta disciplina en el mes elegido.</p>
      ) : (
        <section className="report-section report-section--receipts" aria-label="Socios al día">
          <h3 className="report-section__title report-title--screen-only">Socios al día</h3>
          <table className="members-table members-table--stack report-table">
            <caption className="visually-hidden">Socios de {report.discipline.name} al día en {month}</caption>
            <thead>
              <tr className="table-head"><th scope="col">Nombre</th><th scope="col">N° de socio</th><th scope="col">Mes</th></tr>
            </thead>
            <tbody>
              {report.students.map((student) => (
                <tr key={student.memberNumber}>
                  <td><span className="members-table__name">{student.fullName}</span></td>
                  <td className="members-table__number" data-label="N° de socio">{student.memberNumber}</td>
                  <td className="members-table__mono" data-label="Mes">{studentMonth(student)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      </ReportFrame>
    </section>
  );
}
