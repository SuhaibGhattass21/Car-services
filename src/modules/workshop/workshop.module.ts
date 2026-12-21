import { Module } from '@nestjs/common'
import { Connections } from '../../platform/connections'
import { AUTHORIZER, type Authorizer } from '../../shared/authorizer'
import { DiagnosisActionsService } from './application/services/diagnosis-actions.service'
import { DiagnosisReadService } from './application/services/diagnosis-read.service'
import { DiagnosisReadRepository } from './infrastructure/persistence/diagnosis-read.repository'
import { DiagnosisWriteRepository } from './infrastructure/persistence/diagnosis-write.repository'
import { DiagnosesController } from './presentation/controllers/diagnoses.controller'

/** Workshop work: diagnoses and the technical decisions on them. Entities: see domain/entities. */
@Module({
  controllers: [DiagnosesController],
  providers: [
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
