import { receiptPdfUrl } from '../services/payments-api';

type ReceiptPdfLinkProps = {
  /** Id of a hint that explains what to do with the file. */
  describedBy?: string;
  /** Runs on click; a click cannot prove the file was saved, only that the download was requested. */
  onDownload?: () => void;
} & (
  | { /** The payment whose receipt is downloaded. */ paymentId: string; href?: never }
  | { /** Address of a PDF that is not a payment's, for example a trial class receipt. */ href: string; paymentId?: never }
);

/** Downloads the receipt as a PDF. A plain link: the server answers with an attachment, so the browser saves the file. */
export function ReceiptPdfLink({ paymentId, href, describedBy, onDownload }: ReceiptPdfLinkProps) {
  return (
    <a className="button button--secondary" href={href ?? receiptPdfUrl(paymentId)} download aria-describedby={describedBy} onClick={onDownload}>
      Descargar PDF
    </a>
  );
}
