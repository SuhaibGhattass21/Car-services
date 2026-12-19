import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
const base = process.argv[2]
if (!base || /^0+$/.test(base)) process.exit(0)
if (!/^[0-9a-f]{40}$/.test(base)) throw Error('Invalid comparison commit')
const file = 'spec/contracts/openapi.json'
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
if (!git('ls-tree', base, '--', file)) process.exit(0)
const old = JSON.parse(git('show', base + ':' + file)),
  next = JSON.parse(fs.readFileSync(file, 'utf8'))
const changes = []
for (const [p, verbs] of Object.entries(old.paths))
  for (const [m, o] of Object.entries(verbs)) {
    const after = next.paths[p]?.[m]
    if (!after || JSON.stringify(o) !== JSON.stringify(after)) changes.push(o.operationId)
  }
for (const [k, s] of Object.entries(old.components.schemas))
  if (JSON.stringify(s) !== JSON.stringify(next.components.schemas[k])) changes.push(k)
if (changes.length) {
  console.log(changes.length + ' changed or removed contracts', changes.slice(0, 15))
  const notes = git('diff', '--name-only', base, 'HEAD', '--', 'docs/contracts/')
  if (!notes.trim())
    throw Error('Record compatibility, rollout and caller migration notes under docs/contracts/')
}
