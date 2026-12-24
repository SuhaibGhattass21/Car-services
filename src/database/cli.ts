import { Client, escapeLiteral } from 'pg'
import { dbConfig, required } from '../platform/config'
import { files } from './migrations'
import { Connections } from '../platform/connections'
import { OutboxRepository } from '../modules/evidence/infrastructure/persistence/outbox.repository'
import { seedAdmin } from './seed-admin'
async function seed() {
  const db = new Client({ ...dbConfig('migrator'), connectionTimeoutMillis: 7000 })
  await db.connect()
  try {
    await seedAdmin(db, {
      login: required('ADMIN_LOGIN').toLowerCase(),
      password: required('ADMIN_PASSWORD'),
      phone: required('ADMIN_PHONE'),
      name: required('ADMIN_NAME'),
    })
    console.log('Created the first Super Admin. Remove ADMIN_PASSWORD from the environment now.')
  } finally {
    await db.end()
  }
}
/** Controlled replay of notification events: a person lists what ran out of tries, then replays one at a time. */
async function outbox(cmd: string, id?: string) {
  const c = new Connections()
  await c.open()
  try {
    const repo = new OutboxRepository(c.db)
    if (cmd === 'outbox-backlog') {
      const b = await repo.backlog()
      console.log(
        `due=${b.due} waiting=${b.waiting} exhausted=${b.exhausted} oldest_due_seconds=${b.oldest_due_seconds}`,
      )
      return
    }
    if (cmd === 'outbox-exhausted') {
      const rows = await repo.exhausted()
      for (const r of rows) console.log(r.id, r.topic, r.aggregate, 'tries=' + r.attempts, r.error ?? '')
      console.log(rows.length + ' event(s) waiting for a decision')
      return
    }
    if (!id || !/^[0-9a-f-]{36}$/i.test(id)) throw Error('Give the id of the event to replay')
    console.log((await repo.replay(id.toLowerCase())) ? 'Replayed' : 'Nothing to replay for that id')
  } finally {
    await c.close()
  }
}
async function run(cmd: string) {
  if (cmd === 'outbox-backlog' || cmd === 'outbox-exhausted' || cmd === 'replay-outbox')
    return outbox(cmd, process.argv[3]).catch((e) => {
      console.error('Outbox command failed:', e instanceof Error ? e.message : 'unknown')
      process.exitCode = 1
    })
  if (cmd === 'seed-admin')
    return seed().catch((e) => {
      console.error('Seed failed:', e instanceof Error ? e.message : 'unknown')
      process.exitCode = 1
    })
  if (!['bootstrap', 'migrate', 'grants'].includes(cmd)) throw Error('Invalid database command')
  const cfg = dbConfig(cmd === 'bootstrap' ? 'admin' : 'migrator')
  const db = new Client({ ...cfg, connectionTimeoutMillis: 7000 })
  await db.connect()
  let step = cmd
  try {
    await db.query(
      "BEGIN; SET LOCAL lock_timeout='10s'; SET LOCAL statement_timeout='120s'; SELECT pg_advisory_xact_lock(2470381)",
    )
    if (cmd === 'bootstrap') {
      const app = required('DB_APP_PASSWORD'),
        migration = required('DB_MIGRATOR_PASSWORD')
      if (app === migration || app.length < 24 || migration.length < 24)
        throw Error('Distinct role passwords required')
      for (const [role, pwd] of [
        ['auto_app', app],
        ['auto_migrator', migration],
      ]) {
        if ((await db.query('select 1 from pg_roles where rolname=$1', [role])).rowCount === 0)
          await db.query(
            'CREATE ROLE ' +
              role +
              ' LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD ' +
              escapeLiteral(pwd),
          )
      }
      await db.query(
        'REVOKE ALL ON DATABASE "' +
          cfg.database +
          '" FROM PUBLIC; GRANT CONNECT ON DATABASE "' +
          cfg.database +
          '" TO auto_app, auto_migrator; REVOKE ALL ON SCHEMA public FROM PUBLIC; GRANT USAGE, CREATE ON SCHEMA public TO auto_migrator; GRANT USAGE ON SCHEMA public TO auto_app',
      )
    } else if (cmd === 'migrate') {
      await db.query(
        'CREATE TABLE IF NOT EXISTS schema_history(name text primary key,digest text not null,applied_at timestamptz default now())',
      )
      const history = (await db.query('SELECT * FROM schema_history ORDER BY name')).rows
      if (
        !files.length ||
        history.some((h, i) => h.name !== files[i]?.name || h.digest !== files[i]?.digest)
      )
        throw Error('Migration history drift')
      for (const f of files.slice(history.length)) {
        step = f.name
        await db.query(f.sql)
        await db.query('INSERT INTO schema_history(name,digest) VALUES($1,$2)', [f.name, f.digest])
        console.log('Applied', step)
      }
    } else {
      await db.query(
        'GRANT SELECT,INSERT,UPDATE ON ALL TABLES IN SCHEMA public TO auto_app; GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO auto_app; REVOKE INSERT, UPDATE ON schema_history FROM auto_app; REVOKE UPDATE ON audit_event, approval, quote_acceptance, signature, movement, transition FROM auto_app',
      )
    }
    await db.query('COMMIT')
    console.log('Committed', cmd)
  } catch (e) {
    await db.query('ROLLBACK').catch(() => {})
    console.error('Failed step', step)
    throw e
  } finally {
    await db.end()
  }
}
run(process.argv[2]).catch((e) => {
  console.error('DB command failed', e.code || 'CONFIG_OR_HISTORY', e.position || '')
  process.exitCode = 1
})
