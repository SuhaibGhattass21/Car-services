import { Module } from '@nestjs/common'
import { Connections } from '../../platform/connections'
import { AUTHORIZER, type Authorizer } from '../../shared/authorizer'
import { EstimateService } from './application/services/estimate.service'
import { EstimateRepository } from './infrastructure/persistence/estimate.repository'
import { JobEstimatesController } from './presentation/controllers/job-estimates.controller'
import { QuoteRevisionService } from './application/services/quote-revision.service'
import { QuoteRevisionRepository } from './infrastructure/persistence/quote-revision.repository'
import { JobQuoteRevisionsController } from './presentation/controllers/job-quote-revisions.controller'
import { QuoteService } from './application/services/quote.service'
import { QuoteRepository } from './infrastructure/persistence/quote.repository'
import { JobQuotesController } from './presentation/controllers/job-quotes.controller'
import { QuotationService } from './application/services/quotation.service'
import { QuotationRepository } from './infrastructure/persistence/quotation.repository'
import { QuotationsController } from './presentation/controllers/quotations.controller'
import { QuoteLineService } from './application/services/quote-line.service'
import { QuoteLineRepository } from './infrastructure/persistence/quote-line.repository'
import { QuoteLinesController } from './presentation/controllers/quote-lines.controller'
import { EstimateInputService } from './application/services/estimate-input.service'
import { EstimateInputRepository } from './infrastructure/persistence/estimate-input.repository'
import { JobEstimateInputsController } from './presentation/controllers/job-estimate-inputs.controller'

/** Quotation work: estimates in, quotes out. Entities: see domain/entities. */
@Module({
  controllers: [
    JobEstimateInputsController,
    JobEstimatesController,
    JobQuoteRevisionsController,
    JobQuotesController,
    QuotationsController,
    QuoteLinesController,
  ],
  providers: [
    {
      provide: QuoteLineService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new QuoteLineService(new QuoteLineRepository(c.db), a),
    },
    {
      provide: QuotationService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new QuotationService(new QuotationRepository(c.db), a),
    },
    {
      provide: QuoteService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) => new QuoteService(new QuoteRepository(c.db), a),
    },
    {
      provide: QuoteRevisionService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new QuoteRevisionService(new QuoteRevisionRepository(c.db), a),
    },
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
