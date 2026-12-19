import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
const read = (p) => fs.readFileSync(p, 'utf8').trim()
const rows = (p) =>
  read(p)
    .split(/\r?\n/)
    .slice(1)
    .map((x) => x.split('\t'))
const ref = (n) => rows('spec/reference/' + n + '.tsv')
const root = 'docs/agent/',
  path = root + 'checkpoint.json',
  plan = 'docs/implementation/tasks.tsv'
const tasks = rows(plan),
  state = JSON.parse(read(path)),
  [command = 'resume', id = state.task, ...args] = process.argv.slice(2)
const task = tasks.find((t) => t[0] === id),
  ops = ref('operations')
const trim = (s) => s.replace(/\s+/g, ' ').trim().slice(0, 300)
let text = ''
function out(value) {
  text += (typeof value === 'string' ? value : JSON.stringify(value)) + '\n'
}
function requireThat(ok, message) {
  if (!ok) throw Error(message)
}
function git(...a) {
  try {
    return execFileSync('git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    return 'unavailable'
  }
}
function write(p, data) {
  fs.writeFileSync(p + '.tmp', data)
  fs.renameSync(p + '.tmp', p)
}
function files(dir) {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((e) =>
      e.isDirectory() ? files(dir + '/' + e.name) : e.isFile() ? [dir + '/' + e.name] : [],
    )
}
function safety(s) {
  requireThat(
    s.length <= 350 &&
      !/(password=|bearer |private key|postgres:\/\/|redis[s]?:\/\/|AKIA[A-Z0-9]{16})/i.test(s),
    'Use short redacted notes',
  )
}
function outputTask(t) {
  const [i, m, folder, , keys] = t
  out(t)
  out(rows('docs/implementation/stages.tsv').find((s) => s[0] === i.split('.')[0]))
  if (m === '--') {
    out('Read docs/implementation/gates.md for ' + i)
    return
  }
  const relevant = keys.split(' ')
  out(read('docs/implementation/' + m + '-' + folder + '.md'))
  out(
    files('src')
      .filter((p) => p.startsWith('src/modules/' + folder + '/'))
      .slice(0, 12),
  )
  for (const k of relevant) {
    const a = ops.find((o) => o[4] === k),
      l = ref('operation-links').find((r) => r[0] === k)
    out([k, a[1], a[2], a[3], a[7], l[4], l[5]])
  }
  out(
    ref('traceability')
      .filter((r) => r[2].split(' ').includes(m))
      .map((r) => r[0] + ' ' + r[1]),
  )
}
const usageFile = '.agent/usage.ndjson'
const recent = fs.existsSync(usageFile)
  ? read(usageFile)
      .split('\n')
      .filter(Boolean)
      .slice(-150)
      .map((s) => JSON.parse(s))
      .filter((e) => e.at > (state.at || ''))
  : []
const total = recent.reduce((n, r) => n + r.approxTokens, 0)
if (command === 'usage') {
  out({
    lookupsSinceSave: recent.length,
    estimatedLookupTokens: total,
    measuredLastCheckpoint: state.tokens,
    source: 'Local output estimate only. Save measured provider usage individually when available.',
  })
} else if (command === 'resume') {
  out(state)
  const ledger = read(root + 'audit.ndjson')
    .split('\n')
    .filter(Boolean)
  if (ledger.length && JSON.parse(ledger.at(-1)).at !== state.at)
    out('STOP. Audit and checkpoint disagree. Reconcile the latest audit entry and git diff.')
  if (state.status !== tasks.find((t) => t[0] === state.task)?.[5])
    out('STOP. Task state and checkpoint disagree. Reconcile before editing.')
  out({ lookupsSinceSave: recent.length, estimatedLookupTokens: total })
  out(git('status', '--short', '--', '.').split('\n').slice(0, 8))
  out(
    tasks
      .filter((t) => !['tested', 'accepted'].includes(t[5]))
      .slice(0, 3)
      .map((t) => t.slice(0, 4)),
  )
} else if (command === 'task') {
  requireThat(task, 'Unknown task')
  outputTask(task)
} else if (command === 'op') {
  const o = ops.find((x) => x[4] === id)
  requireThat(o, 'Unknown operation')
  out(o)
  out(ref('operation-links').find((x) => x[0] === id))
  out(tasks.find((t) => t[4].split(' ').includes(id)))
} else if (command === 'schema') {
  const schema = JSON.parse(read('spec/contracts/openapi.json')).components.schemas[id]
  requireThat(schema, 'Unknown schema. Try operation_id_body or operation_id_result')
  out(schema)
} else if (command === 'table') {
  const r = ref('fields').filter((x) => x[1] === id)
  requireThat(r.length, 'Unknown table')
  out(ref('entity-index').find((x) => x[1] === id))
  for (const row of r) out(row.slice(2))
  out(ref('transitions').filter((x) => x[0] === id))
} else if (command === 'rule') {
  const r = ['traceability', 'deferred', 'acceptance']
    .flatMap(ref)
    .find((x) => x[0].split(' ')[0] === id)
  requireThat(r, 'Unknown rule')
  out(r)
} else if (command === 'find') {
  requireThat(process.argv.length > 3 && id.trim().length >= 2, 'Use a specific search')
  const terms = [id, ...args].map((s) => s.toLowerCase())
  const hits = [
    ...ops.map((x) => [x[4], x[1], x[2], x[7]]),
    ...ref('entity-index').map((x) => x.slice(0, 3)),
    ...ref('traceability').map((x) => x.slice(0, 2)),
    ...tasks.map((x) => x.slice(0, 4)),
    ...files('src').map((x) => [x]),
  ].filter((x) => terms.every((q) => x.join(' ').toLowerCase().includes(q)))
  out(hits.length + ' matches, showing up to 12')
  hits.slice(0, 12).forEach(out)
} else if (command === 'save') {
  requireThat(task, 'Unknown task')
  const [status, done, next, paths = '', tokens = 'unknown', error = ''] = args
  requireThat(
    ['active', 'blocked', 'review', 'tested', 'accepted'].includes(status) && done && next,
    'save ID status done next files tokens error',
  )
  ;[done, next, paths, error].forEach(safety)
  requireThat(tokens === 'unknown' || /^\d+$/.test(tokens), 'Use measured count or unknown')
  const changed = paths.split(',').filter(Boolean)
  requireThat(
    changed.every(
      (p) => !p.includes('..') && !p.startsWith('/') && !p.includes('.env') && fs.existsSync(p),
    ),
    'List existing safe paths',
  )
  const past = state.task === id ? state.errors : []
  const entry = {
    task: id,
    status,
    done: trim(done),
    next: trim(next),
    files: changed,
    tokens: tokens === 'unknown' ? null : Number(tokens),
    errors: (error ? [...past, trim(error)] : past).slice(-3),
    at: new Date().toISOString(),
    base: git('rev-parse', '--short', 'HEAD'),
  }
  if (status === 'tested' || status === 'accepted') {
    const evidence = changed.find((p) => p.startsWith('tests/') || p.startsWith('docs/evidence/'))
    requireThat(evidence, 'Provide a test or evidence file')
    const gate = id.endsWith('.99')
    requireThat(
      gate === (status === 'accepted'),
      'Use accepted only for gates and tested for implementation',
    )
    if (gate)
      requireThat(
        evidence.startsWith('docs/evidence/') &&
          tasks.filter((t) => t[0] < id).every((t) => ['tested', 'accepted'].includes(t[5])),
        'Gate needs prior tasks and signed evidence',
      )
    task[5] = status
    task[6] = evidence
  } else {
    task[5] = status
    task[6] = '-'
  }
  write(plan, [read(plan).split('\n')[0], ...tasks.map((t) => t.join('\t'))].join('\n') + '\n')
  fs.appendFileSync(root + 'audit.ndjson', JSON.stringify(entry) + '\n')
  write(path, JSON.stringify(entry, null, 2) + '\n')
  out(entry)
} else throw Error('Use resume, find, task, op, schema, table, rule or save')
const cap = command === 'task' ? 5600 : 3200
if (text.length > cap)
  text = text.slice(0, cap) + '\n[Limited output. Use op, table or schema for the exact item.]\n'
fs.mkdirSync('.agent', { recursive: true })
const count = Buffer.byteLength(text)
if (!['save', 'usage'].includes(command) && (recent.length >= 7 || total + Math.ceil(count / 4) > 5500))
  console.error('Lookup budget reached. Save a checkpoint before widening scope.')
fs.appendFileSync(
  '.agent/usage.ndjson',
  JSON.stringify({
    at: new Date().toISOString(),
    task: state.task,
    command,
    bytes: count,
    approxTokens: Math.ceil(count / 4),
  }) + '\n',
)
process.stdout.write(text)
