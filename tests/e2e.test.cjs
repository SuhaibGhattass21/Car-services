require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { createApp } = require('../dist/main'),
  { startWorker } = require('../dist/worker')
const { Client } = require('pg'),
  { dbConfig, redisOptions } = require('../dist/platform/config')
const { randomUUID } = require('node:crypto')
const { Queue, QueueEvents } = require('bullmq')
test('real HTTP, PostgreSQL and cursor projection', { timeout: 25000 }, async () => {
  const app = await createApp(),
    q = new Client(dbConfig('migrator'))
  await q.connect()
  const uid = randomUUID()
  try {
    await q.query(
      "insert into lookup(id,family,code,label_en,label_ar,active) values($1,'make',$2,'Test','اختبار',true)",
      [uid, uid],
    )
    for (let i = 0; i < 3; i++)
      await q.query(
        "insert into lookup(id,family,code,label_en,label_ar,parent,active) values($1,'model',$2,'Test','اختبار',$3,$4)",
        [randomUUID(), randomUUID(), uid, i < 2],
      )
    await app.listen(0, '127.0.0.1')
    const base = (await app.getUrl()) + '/api/v1'
    for (const path of ['/health/live', '/health/ready'])
      assert.equal((await fetch(base + path)).status, 200)
    assert.equal((await fetch(base + '/catalog/lookups?family=private')).status, 400)
    assert.equal((await fetch(base + '/no-such-route')).status, 404)
    const url = base + '/catalog/lookups?family=model&parent=' + uid + '&limit=1'
    const a = await (await fetch(url)).json(),
      b = await (await fetch(url + '&cursor=' + a.next_cursor)).json()
    assert(a.next_cursor)
    assert(!b.next_cursor)
    assert.notEqual(a.items[0].id, b.items[0].id)
    assert.deepEqual(Object.keys(a.items[0]).sort(), ['code', 'id', 'label_ar', 'label_en', 'parent'])
  } finally {
    await app.close()
    await q.query('delete from lookup where parent=$1 or id=$1', [uid])
    await q.end()
  }
})
test('BullMQ probe and isolated worker readiness', { timeout: 20000 }, async () => {
  const w = await startWorker(0),
    options = { connection: redisOptions() },
    queue = new Queue('platform-probes', options),
    events = new QueueEvents('platform-probes', options)
  try {
    await events.waitUntilReady()
    assert.equal((await fetch('http://127.0.0.1:' + w.server.address().port + '/ready')).status, 200)
    const job = await queue.add('probe', {}, { removeOnComplete: 10, removeOnFail: 10 })
    assert.equal(await job.waitUntilFinished(events, 7000), 'ok')
  } finally {
    await Promise.all([events.close(), queue.close(), w.stop()])
  }
})
