import fs from 'node:fs'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
const file = process.argv[2],
  ledger = 'ops/migrations.sha256'
const prefix = String(fs.readFileSync(ledger, 'utf8').trim().split('\n').length + 1).padStart(4, '0')
assert(
  /^\d{4}_[a-z0-9_]+\.sql$/.test(file) && file.startsWith(prefix + '_'),
  'Pass only the next migration filename',
)
const sql = fs
  .readFileSync('src/database/migrations/' + file, 'utf8')
  .trim()
  .replace(/\r\n/g, '\n')
assert(sql.length > 0)
fs.appendFileSync(ledger, file + ' ' + createHash('sha256').update(sql).digest('hex') + '\n')
