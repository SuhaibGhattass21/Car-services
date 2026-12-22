import { Module } from '@nestjs/common'
import { Connections } from '../../platform/connections'
import { AUTHORIZER, type Authorizer } from '../../shared/authorizer'
import { PurchaseService } from './application/services/purchase.service'
import { PurchaseRepository } from './infrastructure/persistence/purchase.repository'
import { PurchasesController } from './presentation/controllers/purchases.controller'
import { ConsumptionService } from './application/services/consumption.service'
import { ConsumptionRepository } from './infrastructure/persistence/consumption.repository'
import { ConsumptionsController } from './presentation/controllers/consumptions.controller'
import { MovementService } from './application/services/movement.service'
import { MovementRepository } from './infrastructure/persistence/movement.repository'
import { MovementsController } from './presentation/controllers/movements.controller'
import { PartRequestService } from './application/services/part-request.service'
import { PartRequestRepository } from './infrastructure/persistence/part-request.repository'
import { PartRequestsController } from './presentation/controllers/part-requests.controller'
import { PurchaseLineService } from './application/services/purchase-line.service'
import { PurchaseLineRepository } from './infrastructure/persistence/purchase-line.repository'
import { PurchaseLinesController } from './presentation/controllers/purchase-lines.controller'
import { SupplierOfferService } from './application/services/supplier-offer.service'
import { SupplierOfferRepository } from './infrastructure/persistence/supplier-offer.repository'
import { SupplierOffersController } from './presentation/controllers/supplier-offers.controller'

/** Buying for jobs and for the company. */
@Module({
  controllers: [
    PurchasesController,
    ConsumptionsController,
    MovementsController,
    PartRequestsController,
    PurchaseLinesController,
    SupplierOffersController,
  ],
  providers: [
    {
      provide: SupplierOfferService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new SupplierOfferService(new SupplierOfferRepository(c.db), a),
    },
    {
      provide: PurchaseLineService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new PurchaseLineService(new PurchaseLineRepository(c.db), a),
    },
    {
      provide: PartRequestService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new PartRequestService(new PartRequestRepository(c.db), a),
    },
    {
      provide: MovementService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new MovementService(new MovementRepository(c.db), a),
    },
    {
      provide: ConsumptionService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new ConsumptionService(new ConsumptionRepository(c.db), a),
    },
    {
      provide: PurchaseService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new PurchaseService(new PurchaseRepository(c.db), a),
    },
  ],
})
export class ProcurementModule {}
