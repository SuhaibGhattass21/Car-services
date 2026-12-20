import { Module } from '@nestjs/common'
import { HealthController } from './presentation/controllers/health.controller'

/** Liveness and readiness probes. No tables, no entities. */
@Module({ controllers: [HealthController] })
export class HealthModule {}
