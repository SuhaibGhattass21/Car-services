import { join } from 'node:path'
import { DataSource } from 'typeorm'
import Redis from 'ioredis'
import { dbConfig, redisOptions } from './config'
import { files, matched } from '../database/migrations'
export class Connections {
  readonly db = new DataSource({
    type: 'postgres',
    ...dbConfig('app'),
    username: 'auto_app',
    entities: [join(__dirname, '..', 'modules', '**', '*.entity.{js,ts}')],
    synchronize: false,
    migrationsRun: false,
    logging: false,
    extra: { max: 8, connectionTimeoutMillis: 3500, statement_timeout: 4500 },
  })
  readonly redis = new Redis({
    ...redisOptions(),
    lazyConnect: true,
    connectTimeout: 3500,
    commandTimeout: 3500,
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
  })
  async open() {
    this.redis.on('error', () => console.error('Redis unavailable'))
    try {
      await this.db.initialize()
      await this.redis.connect()
    } catch (e) {
      await this.close()
      throw e
    }
  }
  async ready() {
    try {
      const [history, priv, pong] = await Promise.all([
        this.db.query('SELECT name,digest FROM schema_history ORDER BY name'),
        this.db.query(
          `SELECT current_user='auto_app' AND NOT has_schema_privilege('public','CREATE')
 AND NOT has_table_privilege('schema_history','INSERT')
 AND (select count(*) from pg_class where relnamespace='public'::regnamespace and relkind='r' and relname <> 'schema_history') >= $1
 AND NOT EXISTS (select from pg_class where relnamespace='public'::regnamespace and relkind='r' and relname <> 'schema_history' AND
 (NOT has_table_privilege(oid,'SELECT') OR NOT has_table_privilege(oid,'INSERT'))) ok`,
          [106],
        ),
        this.redis.ping(),
      ])
      return files.length > 0 && matched(history.slice(0, files.length)) && priv[0].ok && pong === 'PONG'
    } catch {
      return false
    }
  }
  async close() {
    this.redis.disconnect()
    if (this.db.isInitialized) await this.db.destroy()
  }
  async onApplicationShutdown() {
    await this.close()
  }
}
