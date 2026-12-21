import { Module } from '@nestjs/common'
import { Connections } from '../../platform/connections'
import { AUTHORIZER, type Authorizer } from '../../shared/authorizer'
import { DispatchCreateService } from './application/services/dispatch-create.service'
import { DispatchCreateRepository } from './infrastructure/persistence/dispatch-create.repository'
import { DelayService } from './application/services/delay.service'
import { DelayRepository } from './infrastructure/persistence/delay.repository'
import { DelaysController } from './presentation/controllers/delays.controller'
import { JobDispatchController } from './presentation/controllers/job-dispatch.controller'

/** District dispatch: teams, fleet units and the assignment of a team to a job. Entities: see domain/entities. */
@Module({
  controllers: [JobDispatchController, DelaysController],
  providers: [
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
