require('./guard.cjs')
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { Client } = require('pg')
const { createApp } = require('../dist/main')
const { dbConfig } = require('../dist/platform/config')

test('reference: public, active options of public families only', { timeout: 60000 }, async () => {
  const q = new Client(dbConfig('migrator'))
  const tag = 'rf' + randomBytes(4).toString('hex'),
    ids = []
  let app
  const lookup = async (family, o = {}) => {
    const id = randomUUID()
    ids.push(id)
    await q.query(
      `insert into lookup(id,family,code,parent,label_en,label_ar,active) values($1,$2,$3,$4,$5,$6,$7)`,
      [id, family, 'c' + id.slice(0, 8) + tag, o.parent ?? null, 'Toyota', 'تويوتا', o.active ?? true],
    )
    return id
  }
  try {
    await q.connect()
    const make = await lookup('make'),
      deadMake = await lookup('make', { active: false }),
      m1 = await lookup('model', { parent: make }),
      m2 = await lookup('model', { parent: make }),
      deadModel = await lookup('model', { parent: make, active: false }),
      otherModel = await lookup('model', { parent: await lookup('make') }),
      color = await lookup('color'),
      bundle = await lookup('bundle'),
      secret = await lookup('secretfam')
    app = await createApp()
    await app.listen(0, '127.0.0.1')
    const base = (await app.getUrl()) + '/api/v1/reference/'
    const get = (path) => fetch(base + path)

    // No sign-in needed. Cacheable.
    const r = await get('model?parent=' + make)
    assert.equal(r.status, 200)
    assert.equal(r.headers.get('cache-control'), 'public, max-age=60')
    const body = await r.json()
    assert.deepEqual(
      body.items.map((x) => x.id).sort(),
      [m1, m2].sort(),
      'only active children of that make',
    )
    assert.deepEqual(Object.keys(body.items[0]).sort(), ['code', 'id', 'label_ar', 'label_en', 'parent'])
    assert.equal(body.items[0].parent, make)
    assert.equal(body.items[0].label_ar, 'تويوتا')
    assert.equal(body.next_cursor, undefined)

    // Families. Private families look like they do not exist.
    for (const f of ['bundle', 'secretfam', 'nope', 'Make']) assert.equal((await get(f)).status, 404, f)
    const col = await (await get('color?limit=100')).json()
    assert.ok(col.items.some((x) => x.id === color))
    assert.equal('parent' in col.items.find((x) => x.id === color), false, 'no parent when unset')
    // A make may have no parent. Inactive rows and other families never appear.
    const seen = []
    let cursor
    for (let i = 0; i < 200; i++) {
      const pg = await (
        await get('make?limit=100' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''))
      ).json()
      seen.push(...pg.items.map((x) => x.id))
      cursor = pg.next_cursor
      if (!cursor) break
    }
    assert.ok(seen.includes(make))
    assert.ok(![deadMake, deadModel, bundle, secret, color, m1].some((x) => seen.includes(x)))

    // Paging, filters, validation.
    const p1 = await (await get('model?parent=' + make + '&limit=1')).json()
    assert.equal(p1.items.length, 1)
    assert.ok(p1.next_cursor)
    const p2 = await (
      await get('model?parent=' + make + '&limit=1&cursor=' + encodeURIComponent(p1.next_cursor))
    ).json()
    assert.deepEqual([p1.items[0].id, p2.items[0].id].sort(), [m1, m2].sort())
    assert.equal(p2.next_cursor, undefined)
    assert.equal(
      (await get('model?parent=' + otherModel + '&limit=1&cursor=' + encodeURIComponent(p1.next_cursor)))
        .status,
      400,
      'cursor bound to its filter',
    )
    assert.deepEqual(
      (await (await get('model?parent=' + make + '&updated_after=2999-01-01T00:00:00Z')).json()).items,
      [],
    )
    for (const bad of [
      '?parent=x',
      '?limit=0',
      '?limit=101',
      '?cursor=zz',
      '?updated_after=soon',
      '?family=color',
      '?extra=1',
    ])
      assert.equal((await get('model' + bad)).status, 400, bad)
  } finally {
    if (app) await app.close()
    const run = (sql, p) => q.query(sql, p).catch(() => {})
    await run('delete from lookup where id=any($1) AND parent is not null', [ids])
    await run('delete from lookup where id=any($1)', [ids])
    await q.end().catch(() => {})
  }
})
