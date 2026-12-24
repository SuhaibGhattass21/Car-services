import { Module } from '@nestjs/common'
import { Connections } from '../../platform/connections'
import { AUTHORIZER, type Authorizer } from '../../shared/authorizer'
import { CallbackWindowService } from './application/services/callback-window.service'
import { CallbackWindowRepository } from './infrastructure/persistence/callback-window.repository'
import { CallbackWindowController } from './presentation/controllers/callback-window.controller'
import { JobWarrantyService } from './application/services/job-warranty.service'
import { JobWarrantyRepository } from './infrastructure/persistence/job-warranty.repository'
import { JobWarrantiesController } from './presentation/controllers/job-warranties.controller'
import { SupportCaseService } from './application/services/support-case.service'
import { SupportCaseRepository } from './infrastructure/persistence/support-case.repository'
import { SupportCasesController } from './presentation/controllers/support-cases.controller'
import { SurveyService } from './application/services/survey.service'
import { SurveyRepository } from './infrastructure/persistence/survey.repository'
import { SurveysController } from './presentation/controllers/surveys.controller'
import { WarrantyService } from './application/services/warranty.service'
import { WarrantyRepository } from './infrastructure/persistence/warranty.repository'
import { WarrantiesController } from './presentation/controllers/warranties.controller'
import { ClaimService } from './application/services/claim.service'
import { ClaimRepository } from './infrastructure/persistence/claim.repository'
import { ClaimsController } from './presentation/controllers/claims.controller'
import { DeliveryService } from './application/services/delivery.service'
import { DeliveryRepository } from './infrastructure/persistence/delivery.repository'
import { DeliveriesController } from './presentation/controllers/deliveries.controller'
import { JobReleaseService } from './application/services/job-release.service'
import { JobReleaseRepository } from './infrastructure/persistence/job-release.repository'
import { JobReleaseController } from './presentation/controllers/job-release.controller'
import { MyCaseService } from './application/services/my-case.service'
import { MyCaseRepository } from './infrastructure/persistence/my-case.repository'
import { MyCasesController } from './presentation/controllers/my-cases.controller'
import { QcItemService } from './application/services/qc-item.service'
import { QcItemRepository } from './infrastructure/persistence/qc-item.repository'
import { QcItemsController } from './presentation/controllers/qc-items.controller'
import { QcReportService } from './application/services/qc-report.service'
import { QcReportRepository } from './infrastructure/persistence/qc-report.repository'
import { QcReportsController } from './presentation/controllers/qc-reports.controller'
import { ReleaseExceptionService } from './application/services/release-exception.service'
import { ReleaseExceptionRepository } from './infrastructure/persistence/release-exception.repository'
import { ReleaseExceptionsController } from './presentation/controllers/release-exceptions.controller'
import { QcService } from './application/services/qc.service'
import { QcRepository } from './infrastructure/persistence/qc.repository'
import { ReleaseCheckService } from './application/services/release-check.service'
import { ReleaseCheckRepository } from './infrastructure/persistence/release-check.repository'
import { QcController, ReleaseCheckController } from './presentation/controllers/qc.controller'

/** Inspections of finished work. */
@Module({
  controllers: [
    QcController,
    ReleaseCheckController,
    CallbackWindowController,
    ClaimsController,
    WarrantiesController,
    SurveysController,
    SupportCasesController,
    JobWarrantiesController,
    DeliveriesController,
    JobReleaseController,
    MyCasesController,
    QcItemsController,
    QcReportsController,
    ReleaseExceptionsController,
  ],
  providers: [
    {
      provide: WarrantyService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new WarrantyService(new WarrantyRepository(c.db), a),
    },
    {
      provide: SurveyService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) => new SurveyService(new SurveyRepository(c.db), a),
    },
    {
      provide: SupportCaseService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new SupportCaseService(new SupportCaseRepository(c.db), a),
    },
    {
      provide: JobWarrantyService,
      inject: [Connections],
      useFactory: (c: Connections) => new JobWarrantyService(new JobWarrantyRepository(c.db)),
    },
    {
      provide: CallbackWindowService,
      inject: [Connections],
      useFactory: (c: Connections) => new CallbackWindowService(new CallbackWindowRepository(c.db)),
    },
    {
      provide: ClaimService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) => new ClaimService(new ClaimRepository(c.db), a),
    },
    {
      provide: ReleaseExceptionService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new ReleaseExceptionService(new ReleaseExceptionRepository(c.db), a),
    },
    {
      provide: QcReportService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new QcReportService(new QcReportRepository(c.db), a),
    },
    {
      provide: QcItemService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) => new QcItemService(new QcItemRepository(c.db), a),
    },
    {
      provide: MyCaseService,
      inject: [Connections],
      useFactory: (c: Connections) => new MyCaseService(new MyCaseRepository(c.db)),
    },
    {
      provide: JobReleaseService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new JobReleaseService(new JobReleaseRepository(c.db), a),
    },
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
