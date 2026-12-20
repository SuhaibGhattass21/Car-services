import fs from 'node:fs'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { importProblems, layoutProblems } from './structure.mjs'
const read = (p) => fs.readFileSync(p, 'utf8').trim()
const rows = (p) =>
  read(p)
    .split(/\r?\n/)
    .slice(1)
    .map((x) => x.split('\t'))
const api = JSON.parse(read('spec/contracts/openapi.json'))
const tasks = rows('docs/implementation/tasks.tsv')
const ops = tasks.flatMap((t) => (t[4] === '-' ? [] : t[4].split(' ')))
const ids = Object.values(api.paths).flatMap((p) => Object.values(p).map((o) => o.operationId))
assert.deepEqual(ops.sort(), ids.sort(), 'Missing, extra or duplicate assigned operation')
assert.equal(new Set(tasks.map((t) => t[0])).size, tasks.length)
const generated = [...read('src/platform/operations.ts').matchAll(/^ {2}'([a-z0-9_]+)',$/gm)].map(
  (m) => m[1],
)
assert.deepEqual(
  generated,
  [...ids].sort(),
  'src/platform/operations.ts is out of date. Run node scripts/gen-operations.mjs',
)
const cp = JSON.parse(read('docs/agent/checkpoint.json'))
assert(tasks.some((t) => t[0] === cp.task))
const release = process.argv.includes('--release')
for (const [id, , , , , status, file] of tasks) {
  assert(['planned', 'active', 'blocked', 'tested', 'accepted', 'review'].includes(status))
  const good = status === (id.endsWith('.99') ? 'accepted' : 'tested')
  if (good)
    assert(file !== '-' && fs.existsSync(file) && read(file).length > 0, 'Missing evidence ' + id)
  if (release && id < '12') assert(good, 'Release blocked by task ' + id)
}
for (const line of read('docs/agent/audit.ndjson').split('\n').filter(Boolean)) JSON.parse(line)
const migrations = fs.readdirSync('src/database/migrations').sort()
const checks = migrations
  .map((f, i) => {
    assert(f.startsWith(String(i + 1).padStart(4, '0') + '_') && /^\d{4}_[a-z_0-9]+\.sql$/.test(f))
    const sql = read('src/database/migrations/' + f).replace(/\r\n/g, '\n')
    assert(
      !/^\s*(BEGIN|COMMIT|ROLLBACK|DROP DATABASE|DROP SCHEMA)\b/im.test(sql),
      'Unsafe migration ' + f,
    )
    return f + ' ' + createHash('sha256').update(sql).digest('hex')
  })
  .join('\n')
assert.equal(
  read('ops/migrations.sha256'),
  checks,
  'Review added migrations and append their checksums. Never edit applied files.',
)
const sources = fs.readdirSync('src', { recursive: true }).filter((f) => f.endsWith('.ts'))
for (const f of sources) {
  const s = read('src/' + f)
  assert(!/synchronize\s*:\s*true|rejectUnauthorized\s*:\s*false/.test(s), f)
  const bad = importProblems(f, s)
  assert(bad.length === 0, 'Layer violation ' + bad.join('; '))
}
const layout = layoutProblems(sources)
assert(layout.length === 0, 'Structure violation ' + layout.join('; '))
if (release) {
  const gate = JSON.parse(read('docs/evidence/release.json'))
  for (const key of ['security', 'restore', 'load', 'acceptance', 'rollback', 'policies', 'operations'])
    assert(
      gate[key]?.approved === true &&
        /^docs\/evidence\//.test(gate[key].file) &&
        read(gate[key].file).length > 40,
      key + ' evidence missing',
    )
}
console.log(
  'Checked ' + ops.length + ' operation assignments and ' + checks.split('\n').length + ' migrations',
)
