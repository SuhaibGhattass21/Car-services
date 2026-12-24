// Prepares the review record of each gate: docs/evidence/NN-review.md, in the form docs/implementation/gates.md asks
// for. It gathers what the repository can show (commit, operations, scenarios, test names, the last verification).
// It never records a reviewer or a decision: those belong to a person, and a gate stays unaccepted until one signs.
//   node scripts/gate-evidence.mjs            write the records
//   node scripts/gate-evidence.mjs --check    fail if a record is out of date
import fs from 'node:fs'

const read = (p) => fs.readFileSync(p, 'utf8')
const rows = (p) =>
  read(p)
    .trim()
    .split(/\r?\n/)
    .slice(1)
    .map((l) => l.split('\t'))

const tasks = rows('docs/implementation/tasks.tsv')
const stages = Object.fromEntries(rows('docs/implementation/stages.tsv').map((r) => [r[0], r]))
const scenarios = Object.fromEntries(
  rows('spec/reference/acceptance.tsv').map((r) => [r[0].split(' ')[0], r]),
)
const gates = Object.fromEntries(
  read('docs/implementation/gates.md')
    .split(/\r?\n/)
    .filter((l) => /^\| (\d\d|R\d)\.99 /.test(l))
    .map((l) => {
      const c = l.split('|').map((s) => s.trim())
      return [c[1].split('.')[0], { name: c[1], work: c[2], exit: c[3] }]
    }),
)
const verification = JSON.parse(read('docs/evidence/verification.json'))
const commit = verification.commit

/** Scenario ids named in a gate's exit evidence, such as "BA-08 to 10" or "BA-13, 17, 20 to 22". */
function scenarioIds(text) {
  const start = text.indexOf('BA-')
  if (start < 0) return []
  const sentence = text.slice(start).split(/\.\s/)[0]
  const ids = new Set()
  for (const m of sentence.matchAll(/(?:BA-)?(\d{2})(?:\s+(?:to|through)\s+(?:BA-)?(\d{2}))?/g)) {
    const a = Number(m[1]),
      b = m[2] ? Number(m[2]) : a
    for (let n = a; n <= b; n++) ids.add('BA-' + String(n).padStart(2, '0'))
  }
  return [...ids].filter((id) => scenarios[id])
}
const testNames = (file) =>
  [...read(file).matchAll(/\btest\(\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/g)].map((m) =>
    m[2].replace(/\\(['"`])/g, '$1'),
  )

const residual = {
  10: [
    'The approved category family for expenses is not named in the specifications. `expense_category` is used (`EXPENSE_CATEGORY_FAMILY`).',
    'Exportable reports and management report keys are chosen from the sources the specifications name; confirm the two lists.',
    'The closing outcome of a support case, its assessment notes and the dispute and void reasons of expenses are kept in audit events because their tables have no column.',
    'Provider references of delivered notifications are kept in audit events for the same reason.',
    'No storage provider is activated: exports fail with `storage_unavailable` until one is. No push provider is activated: only in-app messages are made.',
    'The PDF writer shows Latin text only; other scripts print as `?`. The spreadsheet keeps every character.',
    'SMS and WhatsApp delivery are not built: the specifications do not say which customers receive them.',
    'Settlement reversal uses the exception action `reverse_settlement`; confirm the name.',
    'Export rows are capped at 50,000 and the download window is 24 hours: both are proposed values.',
  ],
}
const release = [
  'Run `bash scripts/db-secrets.sh` after `terraform apply`: it now also creates the `mfa` secret. Without it the API and worker cannot start in production.',
  'Set `allowed_origins` for the web app, and the protected variables `RELEASE_ROLE`, `DEPLOY_CONFIG` and `ROLLBACK_DIGEST`.',
  'Terraform was changed (MFA secret, PORT, TRUST_PROXY, ALLOWED_ORIGINS) and could not be validated where it was written: CI runs `terraform fmt -check` and `validate`, and a plan must be reviewed before apply.',
  'Four infrastructure scan findings are accepted in `.trivyignore.yaml`. The unencrypted alarm topic (AWS-0095) is to be fixed and tested during the first deployment.',
  'Set the repository variable `ENABLE_ADVANCED_SECURITY` to `true` where CodeQL and dependency review are available; enable branch protection with the required checks and private vulnerability reporting.',
  'Activate and test a storage provider and a push provider before exports and push messages can work.',
]

function record(id) {
  const g = gates[id]
  const stage = stages[id]
  const mine = tasks.filter((t) => t[0].startsWith(id + '.') && !t[0].endsWith('.99'))
  const ops = mine.flatMap((t) => (t[4] === '-' ? [] : t[4].split(' ')))
  const open = mine.filter((t) => t[5] !== 'tested')
  const ids = scenarioIds(g?.exit ?? '')
  const out = []
  const w = (...l) => out.push(...l)
  w(`# Gate ${id}.99 ${g?.name.replace(/^\S+ /, '') ?? stage?.[1] ?? ''} — review record`, '')
  w(
    '> **Status: prepared for review. Not accepted.** The reviewer and the decision below are left empty on purpose:',
  )
  w('> only a person can record them, and the task ledger keeps this gate unaccepted until they do.', '')
  w('## Commit and build', '')
  w(
    `- Checks run on: \`${commit}\` (${verification.date})`,
    `- Tasks of this stage: ${mine.length}, of which tested: ${mine.length - open.length}`,
  )
  w('- Reproduce: `npm run verify`, or run the e2e files two at a time if memory is short', '')
  w('## What the gate asks for', '')
  w(g ? `- Work: ${g.work}` : '- No gate row in docs/implementation/gates.md for this stage.')
  w(g ? `- Exit evidence: ${g.exit}` : '', stage ? `- Proof in stages.tsv: ${stage[4]}` : '', '')
  w('## Operations and scenarios', '')
  w(
    `- Operation ids (${ops.length}): ${ops.length ? ops.map((o) => '`' + o + '`').join(', ') : 'none: this stage has no HTTP operations'}`,
  )
  if (ids.length) {
    w('- Scenarios named by the gate:')
    for (const s of ids) w(`  - **${scenarios[s][0]}** — ${scenarios[s][1]}`)
  } else w('- Scenarios named by the gate: none')
  w('')
  w('## Tests', '')
  for (const t of mine) {
    const file = t[6]
    const names = file !== '-' && fs.existsSync(file) ? testNames(file) : []
    w(`- \`${t[0]}\` ${t[3]} (${t[5]}) — \`${file}\``)
    for (const n of names) w(`  - ${n}`)
  }
  if (!mine.length) w('- No implementation tasks in this stage.')
  w('')
  w('## Observed results', '')
  w(`Run on \`${commit}\` (${verification.date}), ${verification.environment}:`, '')
  w('| Step | Result |', '|---|---|')
  for (const s of verification.steps) w(`| ${s.name} | ${s.result} |`)
  w(
    '',
    `The last complete end-to-end run, on \`${verification.e2e.commit}\`, covers the whole suite and not only this stage: ${verification.e2e.pass} of ${verification.e2e.tests} passing, ${verification.e2e.fail} failing. The reviewer should require a complete run on the commit being accepted.`,
    '',
  )
  w(
    '## Environment',
    '',
    `- ${verification.environment}`,
    '- Local, not a clean staging environment: this record does not stand in for the release candidate or live gates.',
    '',
  )
  w('## Residual issues', '')
  const items = residual[id] ?? (id === '11' ? release : [])
  if (items.length) for (const r of items) w(`- ${r}`)
  else w('- None recorded by the preparer. The reviewer adds any found.')
  w('')
  w(
    '## Rollback action',
    '',
    "- Application: redeploy the previous image by digest (`rollback` mode of the release workflow), or `git revert` the stage's commits.",
    '- Database: migrations are additive and never edited once applied; restore from backup (`scripts/restore.sh`) if a rollback must undo data.',
    '',
  )
  w(
    '## Protected logs',
    '',
    '- Run id: ______ (CI run of the commit above; add the id, never the log)',
    '',
  )
  w(
    '## Sign-off',
    '',
    '- Reviewer: ______',
    '- Date: ______',
    '- Decision: ______ (accepted / not accepted)',
    '- Notes: ______',
    '',
  )
  return out.join('\n')
}
function manual(id, title, needs) {
  return [
    `# Gate ${id}.99 ${title} — review record`,
    '',
    '> **Status: not prepared. Not accepted.** This gate cannot be evidenced from the repository: it needs a real',
    '> environment and people. The list below is what the reviewer must obtain. Nothing here is a result.',
    '',
    '## Needs',
    '',
    ...needs.map((n) => `- [ ] ${n}`),
    '',
    '## Inputs the repository provides',
    '',
    `- Checks run locally on: \`${commit}\` (${verification.date})`,
    '- Release validator: `node scripts/check.mjs --release` (it refuses while any earlier gate is unaccepted)',
    '- Release manifest example: `docs/evidence/release.example.json`',
    '- First deployment runbook: `docs/deploy/FIRST-DEPLOY.md`',
    '',
    ...(id === '11'
      ? ['## Findings to settle before this gate', '', ...release.map((r) => `- ${r}`), '']
      : []),
    '## Sign-off',
    '',
    '- Reviewer: ______',
    '- Date: ______',
    '- Decision: ______ (accepted / not accepted)',
    '',
  ].join('\n')
}

const made = {}
for (const id of Object.keys(gates)) {
  if (id === '11')
    made[id] = manual('11', 'Release candidate', [
      'A clean staging environment running the candidate image by digest',
      'All scenarios BA-01 to BA-22 executed there, with observed results',
      'Load, restore and rollback exercised, and previous-digest compatibility shown',
      'Signed-off settings and secrets, each category pointed to its evidence',
      'The release validator run and the manifest reviewed separately',
      ...release,
    ])
  else if (id === '12')
    made[id] = manual('12', 'Live acceptance', [
      'The beginner runbook executed by named operators, with timestamps',
      'Deployed digests, both service counts and actual readiness shown',
      'Telemetry, provider delivery and alert reception proven live',
      'A release record, the incident contact and the previous compatible release',
    ])
  else made[id] = record(id)
}
// The preparing agent's own review (docs/evidence/reviews.json) is advice for the reviewer, never a decision:
// the sign-off below it stays empty and the ledger keeps the gate unaccepted.
const reviews = fs.existsSync('docs/evidence/reviews.json')
  ? JSON.parse(read('docs/evidence/reviews.json'))
  : null
function agentReview(id) {
  const r = reviews?.gates?.[id]
  if (!r) return ''
  const list = (rows) => rows.map(([what, how]) => `- ${what}: ${how}`)
  return [
    '## Agent review (a recommendation, not a decision)',
    '',
    `- Reviewer: ${reviews.reviewer}`,
    `- Recommended verdict: ${r.verdict}`,
    '',
    ...(r.met.length ? ['### Exit evidence found', '', ...list(r.met), ''] : []),
    ...(r.findings.length ? ['### Findings', '', ...list(r.findings), ''] : []),
    ...(r.conditions.length
      ? ['### Conditions to settle', '', ...r.conditions.map((c) => `- ${c}`), '']
      : []),
  ].join('\n')
}
for (const id of Object.keys(made)) {
  const block = agentReview(id)
  if (block) made[id] = made[id].replace('## Sign-off', block + '\n## Sign-off')
}
if (!process.argv.includes('--check')) fs.mkdirSync('docs/evidence', { recursive: true })
let stale = 0
for (const [id, text] of Object.entries(made)) {
  const file = `docs/evidence/${id}-review.md`
  if (process.argv.includes('--check')) {
    if (!fs.existsSync(file) || read(file) !== text) (stale++, console.error('Out of date: ' + file))
  } else fs.writeFileSync(file, text)
}
if (stale) process.exit(1)
console.log(
  (process.argv.includes('--check') ? 'Up to date: ' : 'Wrote ') +
    Object.keys(made).length +
    ' gate records',
)
