import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type { FileCaller, FileOutcome, FilePort } from '../../application/ports/file.port'
import { GUEST_PURPOSES, MAX_PENDING_UPLOADS } from '../../domain/rules/file.rules'
import { args, FROM, VISIBLE } from './attachment.repository'

type Refusal = Exclude<FileOutcome<never>['outcome'], 'done' | 'replay'>
const stop = (outcome: Refusal) => new Stop<FileOutcome<never>>({ outcome } as FileOutcome<never>)
/** A replayed key carries the saved receipt. */
const replayed = <T>(r: unknown): FileOutcome<T> =>
  r && typeof r === 'object' && 'receipt' in r
    ? { outcome: 'replay', value: (r as { receipt: T }).receipt }
    : (r as FileOutcome<T>)
// The caller's own files: uploaded by them, or for a guest, attached to their one request with no owner.
const OWN = `(CASE WHEN $2::boolean THEN a.owner IS NULL AND exists(select 1 from attachment t where t.asset=a.id AND t.target_type='request' AND t.target=$1::uuid)
 ELSE a.owner=$1::uuid END)`
const who = (c: FileCaller) => (c.guest ? [c.request, true] : [c.principal, false])

export class FileRepository implements FilePort {
  constructor(private readonly db: DataSource) {}
  async start(i: Parameters<FilePort['start']>[0]) {
    const v = i.value,
      c = i.caller
    return replayed<{ id: string }>(
      await stopping<FileOutcome<{ id: string }>>(this.db, async (m) => {
        if (c.guest) {
          if (!GUEST_PURPOSES.includes(v.purpose) || v.previous) throw stop('restricted')
          if (!(await m.query(`select 1 from request where id=$1`, [c.request]))[0])
            throw stop('not_found')
        }
        await claimKey<{ id: string }>(m, 'post_files_start', i.key, i.requestHash, { id: i.id })
        const owner = c.guest ? null : c.principal
        await m.query(`select pg_advisory_xact_lock(hashtext($1))`, [
          'files_start:' + (c.guest ? c.request : c.principal),
        ])
        const open = c.guest
          ? await m.query(
              `select count(*)::int n from asset a join attachment t on t.asset=a.id
 where a.owner IS NULL AND a.state='pending' AND t.target_type='request' AND t.target=$1`,
              [c.request],
            )
          : await m.query(`select count(*)::int n from asset where owner=$1 AND state='pending'`, [
              owner,
            ])
        if (open[0].n >= MAX_PENDING_UPLOADS) throw stop('too_many')
        if (v.previous) {
          const prev = await m.query(
            `select 1 from asset where id=$1 AND owner=$2 AND state NOT IN ('pending','rejected')`,
            [v.previous, owner],
          )
          if (!prev[0]) throw stop('bad_previous')
        }
        await m.query(
          `insert into asset(id,owner,object_key,media_type,bytes,checksum,previous,state) values($1,$2,$3,$4,$5,$6,$7,'pending')`,
          [i.id, owner, i.objectKey, v.media_type, v.bytes, v.checksum, v.previous ?? null],
        )
        if (c.guest)
          await m.query(
            `insert into attachment(id,asset,target_type,target,purpose,visibility) values($1,$2,'request',$3,$4,'operations')`,
            [randomUUID(), i.id, c.request, v.purpose],
          )
        await m.query(
          `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'file_start','asset',$3,$4,$5,now())`,
          [
            randomUUID(),
            owner,
            i.id,
            JSON.stringify({ media_type: v.media_type, bytes: v.bytes, purpose: v.purpose }),
            i.correlation,
          ],
        )
        return { outcome: 'done', value: { id: i.id } }
      }),
    )
  }
  async meta(id: string, c: FileCaller) {
    const [a, g] = who(c)
    return (
      (
        await this.db.query(
          `select a.id,a.version,a.state,a.object_key,a.media_type,a.bytes::float8 bytes,a.checksum from asset a where a.id=$3 AND ${OWN}`,
          [a, g, id],
        )
      )[0] ?? null
    )
  }
  async complete(i: Parameters<FilePort['complete']>[0]) {
    const scope = 'post_files_id_complete'
    const [a, g] = who(i.caller)
    return replayed<Receipt>(
      await stopping<FileOutcome<Receipt>>(this.db, async (m) => {
        const row = (
          await m.query(
            `select a.version,a.state from asset a where a.id=$3 AND ${OWN} for update of a`,
            [a, g, i.id],
          )
        )[0]
        if (!row) throw stop('not_found')
        await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
        if (row.state !== 'pending') throw stop('invalid_state')
        // Verified bytes are held back until a scan clears them.
        const [upd] = (await m.query(
          `update asset set state='quarantined',updated_at=now(),version=version+1 where id=$1 returning version`,
          [i.id],
        )) as [{ version: number }[], number]
        await m.query(
          `insert into audit_event(id,actor,action,target_type,target,before_data,after_data,correlation,occurred)
 values($1,$2,'file_complete','asset',$3,'{"state":"pending"}','{"state":"quarantined"}',$4,now())`,
          [randomUUID(), i.caller.guest ? null : i.caller.principal, i.id, i.correlation],
        )
        const receipt: Receipt = {
          id: i.id,
          version: upd[0].version,
          state: 'quarantined',
          correlation: i.correlation,
        }
        await saveReceipt(m, scope, i.key, receipt)
        return { outcome: 'done', value: receipt }
      }),
    )
  }
  async status(id: string, c: FileCaller) {
    const [a, g] = who(c)
    return (
      (
        await this.db.query(`select a.id,a.state from asset a where a.id=$3 AND ${OWN}`, [a, g, id])
      )[0] ?? null
    )
  }
  async exportOf(id: string) {
    const row = (
      await this.db.query(
        `select s.actor requester,e.report,e.state,
 to_char(e.expires at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') expires
 from export_job e join staff s on s.id=e.staff where e.asset=$1`,
        [id],
      )
    )[0]
    if (!row) return null
    if (row.expires === null) delete row.expires
    return row as { requester: string; report: string; state: string; expires?: string }
  }
  async access(
    id: string,
    c: Extract<FileCaller, { guest: false }>,
  ): Promise<FileOutcome<{ object_key: string }>> {
    const asset = (await this.db.query(`select owner,object_key,state from asset where id=$1`, [id]))[0]
    if (!asset) return { outcome: 'not_found' }
    // The uploader and organization scope may read their file. Others need an attachment they can see right now.
    const allowed =
      c.all ||
      asset.owner === c.principal ||
      !!(
        await this.db.query(`select 1 from ${FROM} where a.asset=$6 AND ${VISIBLE} limit 1`, [
          ...args(c, c.principal),
          id,
        ])
      )[0]
    if (!allowed) return { outcome: 'not_found' }
    if (asset.state !== 'clean') return { outcome: 'not_clean' }
    return { outcome: 'done', value: { object_key: asset.object_key } }
  }
}
