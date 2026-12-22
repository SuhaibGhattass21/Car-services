import { Module } from '@nestjs/common'
import { Connections } from '../../platform/connections'
import { AUTHORIZER, type Authorizer } from '../../shared/authorizer'
import { EstimateInputService } from './application/services/estimate-input.service'
import { EstimateInputRepository } from './infrastructure/persistence/estimate-input.repository'
import { JobEstimateInputsController } from './presentation/controllers/job-estimate-inputs.controller'

/** Quotation work: estimates in, quotes out. Entities: see domain/entities. */
@Module({
  controllers: [JobEstimateInputsController],
  providers: [
    {
      provide: EstimateInputService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new EstimateInputService(new EstimateInputRepository(c.db), a),
    },
  ],
})
export class QuotesModule {}
