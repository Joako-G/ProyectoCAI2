import { createRentalCatalogService } from './rental.catalog.service.js';
import { createRentalChargeService, type RentalChargeDeps } from './rental.charge.service.js';

/** The catalogs (the head secretary's) and the charges (RF-16) over one store. */
export function createRentalService(deps: RentalChargeDeps) {
  return { catalog: createRentalCatalogService(deps), charges: createRentalChargeService(deps) };
}

export type RentalService = ReturnType<typeof createRentalService>;
