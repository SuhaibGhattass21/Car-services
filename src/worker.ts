import 'reflect-metadata'
import { createServer } from 'node:http'
import { Worker } from 'bullmq'
import { Connections } from './platform/connections'
import { redisOptions } from './platform/config'
export async function startWorker(port = 3001) {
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
