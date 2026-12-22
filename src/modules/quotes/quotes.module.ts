import { Module } from '@nestjs/common'
import { Connections } from '../../platform/connections'
import { AUTHORIZER, type Authorizer } from '../../shared/authorizer'
import { EstimateService } from './application/services/estimate.service'
import { EstimateRepository } from './infrastructure/persistence/estimate.repository'
import { JobEstimatesController } from './presentation/controllers/job-estimates.controller'
import { EstimateInputService } from './application/services/estimate-input.service'
import { EstimateInputRepository } from './infrastructure/persistence/estimate-input.repository'
import { JobEstimateInputsController } from './presentation/controllers/job-estimate-inputs.controller'

/** Quotation work: estimates in, quotes out. Entities: see domain/entities. */
@Module({
  controllers: [JobEstimateInputsController, JobEstimatesController],
  providers: [
    {
      provide: EstimateService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new EstimateService(new EstimateRepository(c.db), a),
    },
    {
      provide: EstimateInputService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new EstimateInputService(new EstimateInputRepository(c.db), a),
    },
  ],
})
export class QuotesModule {}
