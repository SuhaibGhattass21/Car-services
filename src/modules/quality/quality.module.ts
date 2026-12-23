import { Module } from '@nestjs/common'
import { Connections } from '../../platform/connections'
import { AUTHORIZER, type Authorizer } from '../../shared/authorizer'
import { DeliveryService } from './application/services/delivery.service'
import { DeliveryRepository } from './infrastructure/persistence/delivery.repository'
import { DeliveriesController } from './presentation/controllers/deliveries.controller'
import { QcService } from './application/services/qc.service'
import { QcRepository } from './infrastructure/persistence/qc.repository'
import { ReleaseCheckService } from './application/services/release-check.service'
import { ReleaseCheckRepository } from './infrastructure/persistence/release-check.repository'
import { QcController, ReleaseCheckController } from './presentation/controllers/qc.controller'

/** Inspections of finished work. */
@Module({
  controllers: [QcController, ReleaseCheckController, DeliveriesController],
  providers: [
    {
      provide: DeliveryService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new DeliveryService(new DeliveryRepository(c.db), a),
    },
    {
      provide: ReleaseCheckService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new ReleaseCheckService(new ReleaseCheckRepository(c.db), a),
    },
    {
      provide: QcService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) => new QcService(new QcRepository(c.db), a),
    },
  ],
})
export class QualityModule {}
