import { readFileSync } from 'node:fs'
export function required(k: string) {
  const value = process.env[k]
  if (!value?.trim()) throw Error('Missing ' + k)
  return value
}
export function local() {
  const e = required('APP_ENV')
  if (!['development', 'test', 'staging', 'production'].includes(e)) throw Error('Invalid APP_ENV')
  return ['development', 'test'].includes(e)
}
export function dbConfig(role: 'admin' | 'migrator' | 'app') {
  const host = required('DB_HOST'),
    database = required('DB_NAME'),
    port = Number(required('DB_PORT'))
  const user = role === 'admin' ? required('DB_ADMIN_USER') : 'auto_' + role
  const password = required('DB_' + role.toUpperCase() + '_PASSWORD')
  const tls = required('DB_TLS')
  if (!Number.isInteger(port) || port < 1 || port > 65535 || !/^\w+$/.test(database))
    throw Error('Invalid database settings')
  if (
    tls !== 'true' &&
    !(tls === 'false' && local() && ['127.0.0.1', 'localhost', 'postgres'].includes(host))
  )
    throw Error('Verified TLS required')
  local()
  return {
    host,
    database,
    port,
    user,
    password,
    ssl:
      tls === 'true'
        ? { ca: readFileSync('certs/rds-global-bundle.pem', 'utf8'), rejectUnauthorized: true }
        : false,
  }
}
export function redisOptions() {
  const u = new URL(required('REDIS_URL'))
  if (
    u.protocol !== 'rediss:' &&
    !(local() && u.protocol === 'redis:' && ['127.0.0.1', 'localhost', 'redis'].includes(u.hostname))
  )
    throw Error('Use secure Redis')
  if (!local() && !u.password) throw Error('Redis authentication required')
  return {
    host: u.hostname,
    port: Number(u.port || 6379),
    username: u.username || undefined,
    password: decodeURIComponent(u.password) || undefined,
    ...(u.protocol === 'rediss:' ? { tls: { rejectUnauthorized: true } } : {}),
  }
}
