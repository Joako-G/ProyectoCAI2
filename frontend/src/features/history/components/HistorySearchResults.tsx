import { formatIsoDate } from '../../members/utils/member-format';
import type { HistorySearchResult } from '../types/history';
import { formatHistoryAmount } from '../utils/history-format';

interface HistorySearchResultsProps {
  query: string;
  result: HistorySearchResult;
  /** Opens the month a result belongs to. */
  onOpenMonth: (period: string) => void;
}

/** The receipts that match a search, with the month each one is from. */
export function HistorySearchResults({ query, result, onOpenMonth }: HistorySearchResultsProps) {
  if (result.results.length === 0) return <p className="members-page__notice">No se encontraron recibos para "{query}".</p>;
  return (
    <>
      {result.truncated ? <p className="members-page__notice">Se muestran los primeros resultados; escriba más del nombre, del DNI o del número para acotar la búsqueda.</p> : null}
      <div className="history-table__scroll">
        <table className="members-table history-table">
          <caption className="visually-hidden">Resultados de la búsqueda</caption>
          <thead>
            <tr className="table-head">
              <th scope="col">Mes</th><th scope="col">Recibo</th><th scope="col">Fecha</th><th scope="col">Apellido y nombre</th>
              <th scope="col">DNI</th><th scope="col">Total</th><th scope="col"><span className="visually-hidden">Abrir el mes</span></th>
            </tr>
          </thead>
          <tbody>
            {result.results.map((hit) => (
              <tr key={`${hit.period}-${hit.rowNumber}`}>
                <td>{hit.sheetName}</td>
                <td>{hit.receiptNumber ?? ''}</td>
                <td>{hit.date ? formatIsoDate(hit.date) : ''}</td>
                <td>{hit.name ?? ''}</td>
                <td>{hit.dni ?? ''}</td>
                <td className="history-table__money">{hit.total === null ? '' : formatHistoryAmount(hit.total)}</td>
                <td><button type="button" className="button button--secondary" onClick={() => onOpenMonth(hit.period)}>Ver en {hit.sheetName}</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
