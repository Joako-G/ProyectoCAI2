import { Link } from 'react-router';
import { RentalChargePanel } from '../../rentals/components/RentalChargePanel';

/**
 * The Alquileres tab of Cobros: money that arrived by bank transfer for a rent. It is the charge of the Alquileres
 * section with the method fixed, so the receipt, the checks and the history are the same ones.
 */
export function RentalTransfers({ canCollect }: { canCollect: boolean }) {
  return (
    <>
      {canCollect ? (
        <RentalChargePanel fixedMethod="transfer" title="Cobrar alquiler por transferencia" />
      ) : (
        <p className="members-page__notice">Su usuario no puede registrar cobros de alquileres.</p>
      )}
      <div className="member-form__actions">
        <Link className="button button--secondary" to="/alquileres">Ver alquileres</Link>
      </div>
    </>
  );
}
