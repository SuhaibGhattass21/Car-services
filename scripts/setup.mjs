import { randomBytes } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
writeFileSync(
  '.env',
  readFileSync('.env.example', 'utf8').replace(
    /_PASSWORD=$/gm,
    () => '_PASSWORD=' + randomBytes(24).toString('hex'),
  ),
  { mode: 0o600, flag: 'wx' },
)
console.log('Created local .env. Keep it private.')
