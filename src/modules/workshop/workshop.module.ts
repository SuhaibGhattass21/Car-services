import { Module } from '@nestjs/common'
import { Connections } from '../../platform/connections'
import { AUTHORIZER, type Authorizer } from '../../shared/authorizer'
import { CompatibilityService } from './application/services/compatibility.service'
import { CompatibilityRepository } from './infrastructure/persistence/compatibility.repository'
import { CompatibilitiesController } from './presentation/controllers/compatibilities.controller'
import { JobSourcingService } from './application/services/job-sourcing.service'
import { JobSourcingRepository } from './infrastructure/persistence/job-sourcing.repository'
import { JobSourcingController } from './presentation/controllers/job-sourcing.controller'
import { PartnerService } from './application/services/partner.service'
import { PartnerRepository } from './infrastructure/persistence/partner.repository'
import { PartnersController } from './presentation/controllers/partners.controller'
import { ProviderService } from './application/services/provider.service'
import { ProviderRepository } from './infrastructure/persistence/provider.repository'
import { ProvidersController } from './presentation/controllers/providers.controller'
import { DiagnosisActionsService } from './application/services/diagnosis-actions.service'
import { DiagnosisReadService } from './application/services/diagnosis-read.service'
import { DiagnosisReadRepository } from './infrastructure/persistence/diagnosis-read.repository'
import { DiagnosisWriteRepository } from './infrastructure/persistence/diagnosis-write.repository'
import { DiagnosesController } from './presentation/controllers/diagnoses.controller'

/** Workshop work: diagnoses and the technical decisions on them. Entities: see domain/entities. */
@Module({
  controllers: [
    DiagnosesController,
    CompatibilitiesController,
    JobSourcingController,
    PartnersController,
    ProvidersController,
  ],
  providers: [
    {
      provide: ProviderService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new ProviderService(new ProviderRepository(c.db), a),
    },
    {
      provide: PartnerService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) => new PartnerService(new PartnerRepository(c.db), a),
    },
    {
      provide: JobSourcingService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new JobSourcingService(new JobSourcingRepository(c.db), a),
    },
    {
      provide: CompatibilityService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new CompatibilityService(new CompatibilityRepository(c.db), a),
    },
    {
      provide: DiagnosisReadService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new DiagnosisReadService(new DiagnosisReadRepository(c.db), a),
    },
    {
      provide: DiagnosisActionsService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new DiagnosisActionsService(new DiagnosisWriteRepository(c.db), a),
    },
  ],
})
export class WorkshopModule {}
