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

/** Buying for jobs and for the company. */
@Module({
  controllers: [PurchasesController, ConsumptionsController, MovementsController],
  providers: [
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
