import { Module } from '@nestjs/common'
import { Connections } from '../../platform/connections'
import { AUTHORIZER, type Authorizer } from '../../shared/authorizer'
import { PurchaseService } from './application/services/purchase.service'
import { PurchaseRepository } from './infrastructure/persistence/purchase.repository'
import { PurchasesController } from './presentation/controllers/purchases.controller'

/** Buying for jobs and for the company. */
@Module({
  controllers: [PurchasesController],
  providers: [
    {
      provide: PurchaseService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new PurchaseService(new PurchaseRepository(c.db), a),
    },
  ],
})
export class ProcurementModule {}
