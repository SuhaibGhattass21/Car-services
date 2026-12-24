import 'reflect-metadata'
import { createServer } from 'node:http'
import { Worker } from 'bullmq'
import { Connections } from './platform/connections'
import { redisOptions } from './platform/config'
import { assertSettings } from './platform/hardening'
import { AuthorizerRepository } from './modules/identity/infrastructure/persistence/authorizer.repository'
import type { ObjectStorage } from './modules/evidence/application/ports/storage.port'
import { ExportWorkerService } from './modules/evidence/application/services/export-worker.service'
import type { PushSender } from './modules/evidence/application/ports/push-sender.port'
import { NotificationWorkerService } from './modules/evidence/application/services/notification-worker.service'
import { UnavailablePush } from './modules/evidence/infrastructure/adapters/unavailable-push.adapter'
import { DeliveryRepository } from './modules/evidence/infrastructure/persistence/delivery.repository'
import { OutboxRepository } from './modules/evidence/infrastructure/persistence/outbox.repository'
import { UnavailableStorage } from './modules/evidence/infrastructure/adapters/unavailable-storage.adapter'
import { BuiltInReportFile } from './modules/evidence/infrastructure/adapters/report-file.adapter'
import { ExportJobRepository } from './modules/evidence/infrastructure/persistence/export-job.repository'
import { ExportSourceRepository } from './modules/evidence/infrastructure/persistence/export-source.repository'

/** How often the worker looks for queued exports. */
const EXPORT_EVERY_MS =
  Number(process.env.EXPORT_POLL_MS) > 0 ? Number(process.env.EXPORT_POLL_MS) : 5000
/** How often the worker looks for notification events that are due. */
const NOTIFY_EVERY_MS =
  Number(process.env.NOTIFY_POLL_MS) > 0 ? Number(process.env.NOTIFY_POLL_MS) : 5000
export type WorkerOptions = {
  storage?: ObjectStorage
  push?: PushSender
  exportEveryMs?: number
  notifyEveryMs?: number
}
export async function startWorker(port = 3001, options: WorkerOptions = {}) {
  assertSettings()
  const db = new Connections()
  await db.open()
  const worker = new Worker(
    'platform-probes',
    async (job) => {
      if (job.name !== 'probe') throw Error('Unknown job')
      if (!(await db.ready())) throw Error('Dependency unavailable')
      return 'ok'
    },
    { connection: redisOptions(), concurrency: 1 },
  )
  worker.on('error', () => console.error('Worker connection error'))
  // Exports: the database holds the queue, so a restart or a crash loses no request. Until a storage
  // provider is activated every export fails with a clear reason instead of waiting forever.
  const exporter = new ExportWorkerService(
    new ExportJobRepository(db.db),
    new ExportSourceRepository(db.db),
    new BuiltInReportFile(),
    options.storage ?? new UnavailableStorage(),
    new AuthorizerRepository(db.db),
  )
  let passing = false
  const pass = async () => {
    if (passing) return
    passing = true
    try {
      await exporter.runOnce()
    } catch {
      console.error('Export pass failed')
    } finally {
      passing = false
    }
  }
  const timer = setInterval(pass, options.exportEveryMs ?? EXPORT_EVERY_MS)
  timer.unref()
  // Notifications: the outbox is the queue. Until a push provider is activated only in-app messages are made.
  const notifier = new NotificationWorkerService(
    new OutboxRepository(db.db),
    new DeliveryRepository(db.db),
    options.push ?? new UnavailablePush(),
  )
  let notifying = false
  const notify = async () => {
    if (notifying) return
    notifying = true
    try {
      await notifier.runOnce()
    } catch {
      console.error('Notification pass failed')
    } finally {
      notifying = false
    }
  }
  const notifyTimer = setInterval(notify, options.notifyEveryMs ?? NOTIFY_EVERY_MS)
  notifyTimer.unref()
  await worker.waitUntilReady()
  const server = createServer(async (req, res) => {
    const ok = req.url === '/ready' && worker.isRunning() && (await db.ready())
    res.writeHead(ok ? 200 : 503)
    res.end(ok ? 'ready' : 'unavailable')
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', resolve)
  })
  return {
    server,
    async stop() {
      clearInterval(timer)
      clearInterval(notifyTimer)
      server.close()
      await worker.close()
      await db.close()
    },
  }
}
if (require.main === module)
  startWorker()
    .then(({ stop }) => {
      process.once('SIGTERM', stop)
      process.once('SIGINT', stop)
    })
    .catch(() => {
      console.error('Worker startup failed')
      process.exit(1)
    })
