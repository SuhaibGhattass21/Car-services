import { Module } from '@nestjs/common'
import { Connections } from '../../platform/connections'
import { AUTHORIZER, type Authorizer } from '../../shared/authorizer'
import { CAPABILITIES, type Capabilities } from '../identity/application/ports/capability.port'
import { STORAGE, type ObjectStorage } from './application/ports/storage.port'
import { AttachmentService } from './application/services/attachment.service'
import { AuditEventService } from './application/services/audit-event.service'
import { DeviceService } from './application/services/device.service'
import { ExportService } from './application/services/export.service'
import { FileService } from './application/services/file.service'
import { MilestoneService } from './application/services/milestone.service'
import { RecordVersionService } from './application/services/record-version.service'
import { TimelineService } from './application/services/timeline.service'
import { NotificationService } from './application/services/notification.service'
import { ReportService } from './application/services/report.service'
import { SyncService } from './application/services/sync.service'
import { AttachmentRepository } from './infrastructure/persistence/attachment.repository'
import { AuditEventRepository } from './infrastructure/persistence/audit-event.repository'
import { DeviceRepository } from './infrastructure/persistence/device.repository'
import { ExportRepository } from './infrastructure/persistence/export.repository'
import { FileRepository } from './infrastructure/persistence/file.repository'
import { MilestoneRepository } from './infrastructure/persistence/milestone.repository'
import { RecordVersionRepository } from './infrastructure/persistence/record-version.repository'
import { TimelineRepository } from './infrastructure/persistence/timeline.repository'
import { NotificationRepository } from './infrastructure/persistence/notification.repository'
import { ReportRepository } from './infrastructure/persistence/report.repository'
import { SyncRepository } from './infrastructure/persistence/sync.repository'
import { AttachmentsController } from './presentation/controllers/attachments.controller'
import { AuditEventsController } from './presentation/controllers/audit-events.controller'
import { DevicesController } from './presentation/controllers/devices.controller'
import { ExportsController } from './presentation/controllers/exports.controller'
import { FilesController } from './presentation/controllers/files.controller'
import { MilestonesController } from './presentation/controllers/milestones.controller'
import { RecordVersionsController } from './presentation/controllers/record-versions.controller'
import { TimelineController } from './presentation/controllers/timeline.controller'
import { NotificationsController } from './presentation/controllers/notifications.controller'
import { MyNotificationsController } from './presentation/controllers/my-notifications.controller'
import { ReportsController } from './presentation/controllers/reports.controller'
import { SyncController } from './presentation/controllers/sync.controller'

/** Files, attachments, report exports, audit history, record versions and offline sync. Entities: see domain/entities. */
@Module({
  controllers: [
    AttachmentsController,
    AuditEventsController,
    DevicesController,
    ExportsController,
    FilesController,
    MilestonesController,
    RecordVersionsController,
    MyNotificationsController,
    NotificationsController,
    ReportsController,
    SyncController,
    TimelineController,
  ],
  providers: [
    {
      provide: AttachmentService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new AttachmentService(new AttachmentRepository(c.db), a),
    },
    {
      provide: AuditEventService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new AuditEventService(new AuditEventRepository(c.db), a),
    },
    {
      provide: DeviceService,
      inject: [Connections],
      useFactory: (c: Connections) => new DeviceService(new DeviceRepository(c.db)),
    },
    {
      provide: ExportService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) => new ExportService(new ExportRepository(c.db), a),
    },
    {
      provide: FileService,
      inject: [Connections, AUTHORIZER, CAPABILITIES, STORAGE],
      useFactory: (c: Connections, a: Authorizer, caps: Capabilities, storage: ObjectStorage) =>
        new FileService(new FileRepository(c.db), a, caps, storage),
    },
    {
      provide: MilestoneService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new MilestoneService(new MilestoneRepository(c.db), a),
    },
    {
      provide: RecordVersionService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new RecordVersionService(new RecordVersionRepository(c.db), a),
    },
    {
      provide: TimelineService,
      inject: [Connections],
      useFactory: (c: Connections) => new TimelineService(new TimelineRepository(c.db)),
    },
    {
      provide: NotificationService,
      inject: [Connections],
      useFactory: (c: Connections) => new NotificationService(new NotificationRepository(c.db)),
    },
    {
      provide: ReportService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) => new ReportService(new ReportRepository(c.db), a),
    },
    {
      provide: SyncService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) => new SyncService(new SyncRepository(c.db), a),
    },
  ],
})
export class EvidenceModule {}
