import { Module } from '@nestjs/common'
import { Connections } from '../../platform/connections'
import { AUTHORIZER, type Authorizer } from '../../shared/authorizer'
import { CustodyReadService } from './application/services/custody-read.service'
import { HandoverCreateService } from './application/services/handover-create.service'
import { CustodyReadRepository } from './infrastructure/persistence/custody-read.repository'
import { HandoverCreateRepository } from './infrastructure/persistence/handover-create.repository'
import { FieldLegService } from './application/services/field-leg.service'
import { FieldLegRepository } from './infrastructure/persistence/field-leg.repository'
import { FieldLegsController } from './presentation/controllers/field-legs.controller'
import { FleetMapService } from './application/services/fleet-map.service'
import { FleetMapRepository } from './infrastructure/persistence/fleet-map.repository'
import { FleetMapController } from './presentation/controllers/fleet-map.controller'
import { HandoverActionsService } from './application/services/handover-actions.service'
import { HandoverReadService } from './application/services/handover-read.service'
import { HandoverReadRepository } from './infrastructure/persistence/handover-read.repository'
import { HandoverSignRepository } from './infrastructure/persistence/handover-sign.repository'
import { HandoverSubmitRepository } from './infrastructure/persistence/handover-submit.repository'
import { HandoverVerifyRepository } from './infrastructure/persistence/handover-verify.repository'
import { HandoversController } from './presentation/controllers/handovers.controller'
import { JobCustodyService } from './application/services/job-custody.service'
import { JobCustodyRepository } from './infrastructure/persistence/job-custody.repository'
import { JobCustodyController } from './presentation/controllers/job-custody.controller'
import { JobHandoversController } from './presentation/controllers/job-handovers.controller'
import { JobLocationService } from './application/services/job-location.service'
import { JobLocationRepository } from './infrastructure/persistence/job-location.repository'
import { JobLocationController } from './presentation/controllers/job-location.controller'
import { LegActionsService } from './application/services/leg-actions.service'
import { LegReadService } from './application/services/leg-read.service'
import { LegCreateRepository } from './infrastructure/persistence/leg-create.repository'
import { LegReadRepository } from './infrastructure/persistence/leg-read.repository'
import { LegTransitionRepository } from './infrastructure/persistence/leg-transition.repository'
import { LegsController } from './presentation/controllers/legs.controller'
import { SignatureReadService } from './application/services/signature-read.service'
import { SignatureReadRepository } from './infrastructure/persistence/signature-read.repository'
import { SignaturesController } from './presentation/controllers/signatures.controller'
import { TrackAuthorityService } from './application/services/track-authority.service'
import { TrackAuthorityRepository } from './infrastructure/persistence/track-authority.repository'
import { TrackSourcesController } from './presentation/controllers/track-sources.controller'
import { TrackingActionsService } from './application/services/tracking-actions.service'
import { TrackingReadService } from './application/services/tracking-read.service'
import { TrackingReadRepository } from './infrastructure/persistence/tracking-read.repository'
import { TrackingWriteRepository } from './infrastructure/persistence/tracking-write.repository'
import { TrackingController } from './presentation/controllers/tracking.controller'
import { CustodiesController } from './presentation/controllers/custodies.controller'

/** Possession of a customer's vehicle: custody chains and the handovers that move it. Entities: see domain/entities. */
@Module({
  controllers: [
    CustodiesController,
    FieldLegsController,
    FleetMapController,
    HandoversController,
    JobCustodyController,
    JobHandoversController,
    JobLocationController,
    LegsController,
    SignaturesController,
    TrackSourcesController,
    TrackingController,
  ],
  providers: [
    {
      provide: JobCustodyService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new JobCustodyService(new JobCustodyRepository(c.db), a),
    },
    {
      provide: HandoverReadService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new HandoverReadService(new HandoverReadRepository(c.db), a),
    },
    {
      provide: HandoverActionsService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new HandoverActionsService(
          new HandoverSubmitRepository(c.db),
          new HandoverSignRepository(c.db),
          new HandoverVerifyRepository(c.db),
          a,
        ),
    },
    {
      provide: JobLocationService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new JobLocationService(new JobLocationRepository(c.db), a),
    },
    {
      provide: LegReadService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) => new LegReadService(new LegReadRepository(c.db), a),
    },
    {
      provide: LegActionsService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new LegActionsService(new LegCreateRepository(c.db), new LegTransitionRepository(c.db), a),
    },
    {
      provide: SignatureReadService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new SignatureReadService(new SignatureReadRepository(c.db), a),
    },
    {
      provide: TrackAuthorityService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new TrackAuthorityService(new TrackAuthorityRepository(c.db), a),
    },
    {
      provide: TrackingReadService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new TrackingReadService(new TrackingReadRepository(c.db), a),
    },
    {
      provide: TrackingActionsService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new TrackingActionsService(new TrackingWriteRepository(c.db), a),
    },
    {
      provide: FleetMapService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new FleetMapService(new FleetMapRepository(c.db), a),
    },
    {
      provide: FieldLegService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new FieldLegService(new FieldLegRepository(c.db), a),
    },
    {
      provide: CustodyReadService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new CustodyReadService(new CustodyReadRepository(c.db), a),
    },
    {
      provide: HandoverCreateService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new HandoverCreateService(new HandoverCreateRepository(c.db), a),
    },
  ],
})
export class CustodyModule {}
