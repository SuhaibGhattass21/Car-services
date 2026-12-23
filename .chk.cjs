const { Client } = require('pg')
const { dbConfig } = require('./dist/platform/config')
;(async () => {
  const q = new Client(dbConfig('migrator'))
  await q.connect()
  const tabs = (await q.query(`select table_name from information_schema.tables where table_schema='public' and table_type='BASE TABLE'`)).rows.map(r=>r.table_name)
  const out = {}
  for (const t of tabs) { const n=(await q.query(`select count(*)::int n from "${t}"`)).rows[0].n; if (n) out[t]=n }
  console.log(JSON.stringify(out))
  await q.end()
})()
