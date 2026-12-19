import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
const dir = 'src/database/migrations'
export const files = readdirSync(dir)
  .filter((n) => /^\d{4}_[a-z_0-9]+\.sql$/.test(n))
  .sort()
  .map((name) => {
    const sql = readFileSync(dir + '/' + name, 'utf8').replace(/\r\n/g, '\n')
    return { name, sql, digest: createHash('sha256').update(sql).digest('hex') }
  })
export function matched(history: { name: string; digest: string }[]) {
  return (
    files.length > 0 &&
    history.length === files.length &&
    files.every((f, i) => f.name === history[i].name && f.digest === history[i].digest)
  )
}
