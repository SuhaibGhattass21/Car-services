import { Module } from '@nestjs/common'
import { Connections } from '../../platform/connections'
import { AUTHORIZER, type Authorizer } from '../../shared/authorizer'
import { QcService } from './application/services/qc.service'
import { QcRepository } from './infrastructure/persistence/qc.repository'
import { QcController } from './presentation/controllers/qc.controller'

/** Inspections of finished work. */
@Module({
  controllers: [QcController],
  providers: [
    {
      provide: QcService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) => new QcService(new QcRepository(c.db), a),
    },
  ],
})
export class QualityModule {}
