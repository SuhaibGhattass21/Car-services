import { Module } from '@nestjs/common'
import { Connections } from '../../platform/connections'
import { AUTHORIZER, type Authorizer } from '../../shared/authorizer'
import { DispatchCreateService } from './application/services/dispatch-create.service'
import { DispatchCreateRepository } from './infrastructure/persistence/dispatch-create.repository'
import { DelayService } from './application/services/delay.service'
import { DelayRepository } from './infrastructure/persistence/delay.repository'
import { DispatchReadService } from './application/services/dispatch-read.service'
import { DispatchStatusService } from './application/services/dispatch-status.service'
import { DispatchReadRepository } from './infrastructure/persistence/dispatch-read.repository'
import { DispatchStatusRepository } from './infrastructure/persistence/dispatch-status.repository'
import { DispatchesController } from './presentation/controllers/dispatches.controller'
import { DistrictService } from './application/services/district.service'
import { DistrictRepository } from './infrastructure/persistence/district.repository'
import { DistrictsController } from './presentation/controllers/districts.controller'
import { FieldService } from './application/services/field.service'
import { FieldRepository } from './infrastructure/persistence/field.repository'
import { FieldController } from './presentation/controllers/field.controller'
import { FieldReportService } from './application/services/field-report.service'
import { FieldReportRepository } from './infrastructure/persistence/field-report.repository'
import { FieldReportsController } from './presentation/controllers/field-reports.controller'
import { FleetEventService } from './application/services/fleet-event.service'
import { FleetEventRepository } from './infrastructure/persistence/fleet-event.repository'
import { FleetEventsController } from './presentation/controllers/fleet-events.controller'
import { FleetUnitService } from './application/services/fleet-unit.service'
import { FleetUnitRepository } from './infrastructure/persistence/fleet-unit.repository'
import { FleetUnitsController } from './presentation/controllers/fleet-units.controller'
import { TeamMemberService } from './application/services/team-member.service'
import { TeamMemberRepository } from './infrastructure/persistence/team-member.repository'
import { TeamMembersController } from './presentation/controllers/team-members.controller'
import { TeamService } from './application/services/team.service'
import { TeamRepository } from './infrastructure/persistence/team.repository'
import { TeamsController } from './presentation/controllers/teams.controller'
import { DelaysController } from './presentation/controllers/delays.controller'
import { JobDispatchController } from './presentation/controllers/job-dispatch.controller'

/** District dispatch: teams, fleet units and the assignment of a team to a job. Entities: see domain/entities. */
@Module({
  controllers: [
    JobDispatchController,
    DelaysController,
    DispatchesController,
    DistrictsController,
    FieldController,
    FieldReportsController,
    FleetEventsController,
    FleetUnitsController,
    TeamMembersController,
    TeamsController,
  ],
  providers: [
    {
      provide: TeamService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) => new TeamService(new TeamRepository(c.db), a),
    },
    {
      provide: TeamMemberService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new TeamMemberService(new TeamMemberRepository(c.db), a),
    },
    {
      provide: FleetUnitService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new FleetUnitService(new FleetUnitRepository(c.db), a),
    },
    {
      provide: FleetEventService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new FleetEventService(new FleetEventRepository(c.db), a),
    },
    {
      provide: FieldReportService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new FieldReportService(new FieldReportRepository(c.db), a),
    },
    {
      provide: FieldService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) => new FieldService(new FieldRepository(c.db), a),
    },
    {
      provide: DistrictService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new DistrictService(new DistrictRepository(c.db), a),
    },
    {
      provide: DispatchReadService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new DispatchReadService(new DispatchReadRepository(c.db), a),
    },
    {
      provide: DispatchStatusService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new DispatchStatusService(new DispatchStatusRepository(c.db), a),
    },
    {
      provide: DelayService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) => new DelayService(new DelayRepository(c.db), a),
    },
    {
      provide: DispatchCreateService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new DispatchCreateService(new DispatchCreateRepository(c.db), a),
    },
  ],
})
export class DispatchModule {}
