import { randomUUID } from 'node:crypto'
import type { DataSource, EntityManager } from 'typeorm'

/** Thrown inside a transaction to stop it with a result. Everything written so far, including the key, rolls back. */
export class Stop<T> extends Error {
  constructor(readonly result: T) {
    super('stop')
  }
}
export type Replayed<R> = { outcome: 'replay'; receipt: R } | { outcome: 'conflict' }
/** Runs the work in one transaction. A `Stop` becomes the return value and rolls the transaction back. */
export async function stopping<T>(db: DataSource, work: (m: EntityManager) => Promise<T>): Promise<T> {
  try {
    return await db.transaction(work)
  } catch (e) {
    if (e instanceof Stop) return e.result as T
    throw e
  }
}
/**
 * Claims an idempotency key. If it was used before with the same content, stops with the saved receipt.
 * With different content, or no saved receipt yet, stops with a conflict.
 */
export async function claimKey<R>(
  m: EntityManager,
  scope: string,
  key: string,
  hash: string,
  saved: R | null,
): Promise<void> {
  const claimed = await m.query(
    `insert into dedup(id,scope,key,request_hash,result,expires)
 values($1,$2,$3,$4,$5::jsonb,now()+interval '24 hours') on conflict (scope,key) do nothing returning id`,
    [randomUUID(), scope, key, hash, saved ? JSON.stringify(saved) : null],
  )
  if (claimed.length > 0) return
  const prior = (
    await m.query(`select request_hash,result from dedup where scope=$1 AND key=$2`, [scope, key])
  )[0]
  if (prior?.request_hash === hash && prior.result)
    throw new Stop<Replayed<R>>({ outcome: 'replay', receipt: prior.result as R })
  throw new Stop<Replayed<R>>({ outcome: 'conflict' })
}
/** Fills in the saved outcome of a key claimed without one. */
export async function saveReceipt(m: EntityManager, scope: string, key: string, receipt: unknown) {
  await m.query(`update dedup set result=$3::jsonb,updated_at=now() where scope=$1 AND key=$2`, [
    scope,
    key,
    JSON.stringify(receipt),
  ])
}
