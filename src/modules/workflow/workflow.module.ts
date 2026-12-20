import { Module } from '@nestjs/common'
import { Connections } from '../../platform/connections'
import { AUTHORIZER, type Authorizer } from '../../shared/authorizer'
import { ApprovalService } from './application/services/approval.service'
import { ExceptionRecordService } from './application/services/exception-record.service'
import { RecordService } from './application/services/record.service'
import { TaskService } from './application/services/task.service'
import { TransitionService } from './application/services/transition.service'
import { ApprovalRepository } from './infrastructure/persistence/approval.repository'
import { ExceptionRecordRepository } from './infrastructure/persistence/exception-record.repository'
import { RecordRepository } from './infrastructure/persistence/record.repository'
import { TaskRepository } from './infrastructure/persistence/task.repository'
import { TransitionRepository } from './infrastructure/persistence/transition.repository'
import { ApprovalsController } from './presentation/controllers/approvals.controller'
import { ExceptionRecordsController } from './presentation/controllers/exception-records.controller'
import { RecordsController } from './presentation/controllers/records.controller'
import { TasksController } from './presentation/controllers/tasks.controller'
import { TransitionsController } from './presentation/controllers/transitions.controller'

/** Tasks, approvals, exception records, transition history and record archiving. Entities: see domain/entities. */
@Module({
  controllers: [
    ApprovalsController,
    ExceptionRecordsController,
    RecordsController,
    TasksController,
    TransitionsController,
  ],
  providers: [
    {
      provide: TaskService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) => new TaskService(new TaskRepository(c.db), a),
    },
    {
      provide: ApprovalService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new ApprovalService(new ApprovalRepository(c.db), a),
    },
    {
      provide: ExceptionRecordService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new ExceptionRecordService(new ExceptionRecordRepository(c.db), a),
    },
    {
      provide: RecordService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) => new RecordService(new RecordRepository(c.db), a),
    },
    {
      provide: TransitionService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new TransitionService(new TransitionRepository(c.db), a),
    },
  ],
})
export class WorkflowModule {}
