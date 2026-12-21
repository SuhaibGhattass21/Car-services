import { randomUUID } from 'node:crypto'
import type { DataSource, EntityManager } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type {
  FeeOfferOutcome,
  FeeOfferReach,
  FeeOfferRefusal,
  FeeOfferPort,
  Party,
} from '../../application/ports/fee-offer.port'

const stop = (outcome: FeeOfferRefusal) => new Stop<FeeOfferOutcome>({ outcome } as FeeOfferOutcome)
const T = (c: string) => `to_char(f.${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `f.id,f.version,f.request,f.revision,f.purpose,f.distance_km::float8 distance_km,f.fees,f.deposit,f.reason,f.policy,f.proposed_by,f.approved_by,f.accepted_by,f.challenge,f.state,${T('accepted_at')} accepted_at,${T('created_at')} created_at,${T('updated_at')} updated_at`
// $1 all, $2 department, $3 assigned, $4 caller's principal. Staff reach an offer through tasks on its request, jobs or work.
const REACH = `($1::boolean OR exists(select 1 from task t
 left join job j on j.id=t.job left join work_order w on w.id=t.work left join job jw on jw.id=w.job
 where f.request IN (t.request,j.request,jw.request)
 AND (($2::boolean AND t.department=(select department from staff where actor=$4))
  OR ($3::boolean AND t.owner=(select id from staff where actor=$4)))))`
const args = (r: FeeOfferReach, self: string) => [r.all, r.department, r.assigned, self]
const OPEN = ['submitted', 'review', 'fees', 'held', 'confirmed']
const shape = (r: Record<string, unknown>) => {
  for (const k of ['distance_km', 'reason', 'approved_by', 'accepted_by', 'accepted_at', 'challenge'])
    if (r[k] === null) delete r[k]
  r.fees = Number(r.fees)
  r.deposit = Number(r.deposit)
  return r as never
}
type Row = {
  id: string
  version: number
  request: string
  revision: number
  purpose: string
  fees: string
  deposit: string
  state: string
  policy: string
  proposed_by: string
  distance_km: string | null
  owner: string | null
  guest_phone: string
  req_state: string
  customer_phone: string | null
}
/** Locks an offer for a customer or guest. Anyone else's offer looks missing. */
async function lockFor(m: EntityManager, id: string, who: Party): Promise<Row> {
  const mine =
    'principal' in who
      ? `r.owner=(select c.id from customer c join principal p on p.id=c.actor where p.id=$2 AND p.state='active')`
      : `(r.id=$2::uuid AND r.owner IS NULL)`
  const row = (
    await m.query(
      `select f.id,f.version,f.request,f.revision,f.purpose,f.fees,f.deposit,f.state,f.policy,f.proposed_by,f.distance_km,
 r.owner,r.guest_phone,r.state req_state,(select p.phone from customer c join principal p on p.id=c.actor where c.id=r.owner) customer_phone
 from fee_offer f join request r on r.id=f.request where f.id=$1 AND ${mine} for update of f`,
      ['principal' in who ? [id, who.principal] : [id, who.guest]].flat(),
    )
  )[0] as Row | undefined
  if (!row) throw stop('not_found')
  return row
}
async function audit(
  m: EntityManager,
  actor: string | null,
  action: string,
  id: string,
  correlation: string,
  after: unknown,
) {
  await m.query(
    `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,$3,'fee_offer',$4,$5,$6,now())`,
    [randomUUID(), actor, action, id, JSON.stringify(after), correlation],
  )
}
async function peek(m: EntityManager, scope: string, i: { key: string; requestHash: string }) {
  const prior = (
    await m.query(`select request_hash,result from dedup where scope=$1 AND key=$2`, [scope, i.key])
  )[0]
  if (!prior) return null
  if (prior.request_hash === i.requestHash && prior.result)
    return { outcome: 'replay', receipt: prior.result as Receipt } as FeeOfferOutcome
  return { outcome: 'conflict' } as FeeOfferOutcome
}

export class FeeOfferRepository implements FeeOfferPort {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<FeeOfferPort['list']>[0],
    f: Parameters<FeeOfferPort['list']>[1],
    self: string,
    x: FeeOfferReach,
  ) {
    const rows = await this.db.query(
      `select ${COLS},${T('updated_at')} mark from fee_offer f where ${REACH}
 AND ($5::uuid IS NULL OR f.request=$5) AND ($6::uuid IS NULL OR f.policy=$6) AND ($7::uuid IS NULL OR f.proposed_by=$7)
 AND ($8::uuid IS NULL OR f.approved_by=$8) AND ($9::uuid IS NULL OR f.accepted_by=$9) AND ($10::uuid IS NULL OR f.challenge=$10)
 AND ($11::text IS NULL OR f.state=$11) AND ($12::timestamptz IS NULL OR f.updated_at>$12)
 AND ($13::timestamptz IS NULL OR (f.updated_at,f.id)>($13,$14::uuid))
 ORDER BY f.updated_at,f.id LIMIT $15`,
      [
        ...args(x, self),
        f.request ?? null,
        f.policy ?? null,
        f.proposed_by ?? null,
        f.approved_by ?? null,
        f.accepted_by ?? null,
        f.challenge ?? null,
        f.state ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map(shape)
  }
  async find(id: string, self: string, x: FeeOfferReach) {
    const row = (
      await this.db.query(`select ${COLS} from fee_offer f where f.id=$5 AND ${REACH}`, [
        ...args(x, self),
        id,
      ])
    )[0]
    return row ? shape(row) : null
  }
  async summary(id: string, who: Party) {
    const mine =
      'principal' in who
        ? `r.owner=(select c.id from customer c join principal p on p.id=c.actor where p.id=$2 AND p.state='active')`
        : `(r.id=$2::uuid AND r.owner IS NULL AND f.purpose='initial')`
    const o = (
      await this.db.query(
        `select f.id,f.revision,f.purpose,f.fees,f.deposit,f.state,f.version from fee_offer f join request r on r.id=f.request
 where f.id=$1 AND ${mine} AND f.state IN ('published','accepted','rejected','superseded')`,
        [id, 'principal' in who ? who.principal : who.guest],
      )
    )[0]
    if (!o) return null
    const comps = await this.db.query(
      `select service,description,amount from fee_component where offer=$1 order by created_at,id`,
      [id],
    )
    return {
      ...o,
      fees: Number(o.fees),
      deposit: Number(o.deposit),
      components: comps.map((c: Record<string, unknown>) => {
        if (c.service === null) delete c.service
        c.amount = Number(c.amount)
        return c
      }),
    }
  }
  /** Locks an offer the staff member reaches. */
  private async lockStaff(
    m: EntityManager,
    id: string,
    who: { principal: string; reach: FeeOfferReach },
  ) {
    const row = (
      await m.query(
        `select f.id,f.version,f.request,f.revision,f.purpose,f.fees,f.deposit,f.state,f.policy,f.proposed_by,f.distance_km,
 r.owner,r.guest_phone,r.state req_state,NULL customer_phone
 from fee_offer f join request r on r.id=f.request where f.id=$5 AND ${REACH} for update of f`,
        [...args(who.reach, who.principal), id],
      )
    )[0] as Row | undefined
    if (!row) throw stop('not_found')
    return row
  }
  review(i: Parameters<FeeOfferPort['review']>[0]) {
    const scope = 'post_fee_offers_id_review',
      v = i.value
    return stopping<FeeOfferOutcome>(this.db, async (m) => {
      const o = await this.lockStaff(m, i.id, i)
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (o.version !== i.version) throw stop('stale')
      if (o.state !== 'draft') throw stop('invalid_state')
      if (!OPEN.includes(o.req_state)) throw stop('request_closed')
      const me = (await m.query(`select id from staff where actor=$1`, [i.principal]))[0]?.id as string
      if (v.decision === 'return') {
        await m.query(
          `update fee_offer set state='rejected',reason=$2,updated_at=now(),version=version+1 where id=$1`,
          [o.id, v.reason],
        )
        await audit(m, i.principal, 'fee_offer_return', o.id, i.correlation, {})
        return this.finish(m, scope, i, o.id, o.version + 1, 'rejected', [])
      }
      // Finance cannot approve its own proposal.
      if (me && o.proposed_by === me) throw stop('self_approval')
      const edited = v.charges !== undefined || v.deposit !== undefined
      if (!edited) {
        await m.query(
          `update fee_offer set state='approved',approved_by=$2,reason=coalesce($3,reason),updated_at=now(),version=version+1 where id=$1`,
          [o.id, me, v.reason ?? null],
        )
        await audit(m, i.principal, 'fee_offer_approve', o.id, i.correlation, { revised: false })
        return this.finish(m, scope, i, o.id, o.version + 1, 'approved', [])
      }
      // An edit keeps the proposal as it was and approves a new revision.
      const charges =
        v.charges ??
        (
          (await m.query(
            `select service,description,amount from fee_component where offer=$1 order by created_at,id`,
            [o.id],
          )) as {
            service: string | null
            description: string
            amount: string
          }[]
        ).map((c) => ({
          service: c.service ?? undefined,
          description: c.description,
          amount: Number(c.amount),
        }))
      const fees = v.charges ? v.charges.reduce((n, c) => n + c.amount, 0) : Number(o.fees)
      const deposit = v.deposit ?? Number(o.deposit)
      const ids = [...new Set(charges.flatMap((c) => (c.service ? [c.service] : [])))]
      if (ids.length > 0) {
        const n = (
          await m.query(`select count(*)::int n from service where id=any($1) AND active`, [ids])
        )[0].n
        if (n !== ids.length) throw stop('invalid_charges')
      }
      if (deposit > fees) throw stop('invalid_deposit')
      const next = (
        await m.query(
          `select coalesce(max(revision),0)+1 n from fee_offer where request=$1 AND purpose=$2`,
          [o.request, o.purpose],
        )
      )[0].n as number
      await m.query(
        `update fee_offer set state='superseded',updated_at=now(),version=version+1 where id=$1`,
        [o.id],
      )
      const id = randomUUID()
      await m.query(
        `insert into fee_offer(id,request,revision,purpose,distance_km,fees,deposit,reason,policy,proposed_by,approved_by,state)
 values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'approved')`,
        [
          id,
          o.request,
          next,
          o.purpose,
          o.distance_km,
          fees,
          deposit,
          v.reason ?? null,
          o.policy,
          o.proposed_by,
          me,
        ],
      )
      for (const c of charges)
        await m.query(
          `insert into fee_component(id,offer,service,description,amount) values($1,$2,$3,$4,$5)`,
          [randomUUID(), id, c.service ?? null, c.description, c.amount],
        )
      await audit(m, i.principal, 'fee_offer_approve', id, i.correlation, {
        revised: true,
        from: o.id,
        revision: next,
      })
      return this.finish(m, scope, i, id, 1, 'approved', [o.id])
    })
  }
  publish(i: Parameters<FeeOfferPort['publish']>[0]) {
    const scope = 'post_fee_offers_id_publish'
    return stopping<FeeOfferOutcome>(this.db, async (m) => {
      const o = await this.lockStaff(m, i.id, i)
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (o.version !== i.version) throw stop('stale')
      if (o.state !== 'approved') throw stop('invalid_state')
      if (!OPEN.includes(o.req_state)) throw stop('request_closed')
      // Only the newest revision can be published. It replaces earlier unaccepted terms for the same purpose.
      const newer = await m.query(
        `select 1 from fee_offer where request=$1 AND purpose=$2 AND revision>$3 AND state IN ('approved','published')`,
        [o.request, o.purpose, o.revision],
      )
      if (newer.length > 0) throw stop('stale_revision')
      await m.query(
        `update fee_offer set state='superseded',updated_at=now(),version=version+1
 where request=$1 AND purpose=$2 AND id<>$3 AND revision<$4 AND state IN ('approved','published')`,
        [o.request, o.purpose, o.id, o.revision],
      )
      await m.query(
        `update fee_offer set state='published',updated_at=now(),version=version+1 where id=$1`,
        [o.id],
      )
      await audit(m, i.principal, 'fee_offer_publish', o.id, i.correlation, { revision: o.revision })
      return this.finish(m, scope, i, o.id, o.version + 1, 'published', [o.request])
    })
  }
  async accept(i: Parameters<FeeOfferPort['accept']>[0]) {
    const scope = 'post_fee_offers_id_accept',
      who = i.who
    return stopping<FeeOfferOutcome>(this.db, async (m) => {
      const o = await lockFor(m, i.id, who)
      const prior = await peek(m, scope, i)
      if (prior) throw new Stop<FeeOfferOutcome>(prior)
      if (o.revision !== i.revision) throw stop('stale_revision')
      if (o.state !== 'published') throw stop('invalid_state')
      if (!OPEN.includes(o.req_state)) throw stop('request_closed')
      const guest = 'guest' in who
      if (guest && o.purpose !== 'initial') throw stop('account_required')
      // A guest confirms with the dispatch code. A registered customer's session is enough, and a code, if sent, must still be right.
      if (guest && !i.challenge) throw stop('code_required')
      if (i.challenge) {
        const phone = guest ? o.guest_phone : o.customer_phone
        const ch = (
          await m.query(
            `select id,code_hash from challenge where id=$1 AND purpose='dispatch' AND target=$2 AND revision=$3 AND phone=$4
 AND consumed_at IS NULL AND expires_at>now() AND attempts<5 AND (actor IS NOT DISTINCT FROM $5::uuid) for update`,
            [i.challenge, o.id, o.revision, phone, 'principal' in who ? who.principal : null],
          )
        )[0]
        if (!ch) throw stop('invalid_code')
        if (!i.matches(ch.id, ch.code_hash)) {
          // The burned attempt must survive, so this path commits.
          await m.query(
            `update challenge set attempts=attempts+1,updated_at=now(),version=version+1 where id=$1`,
            [ch.id],
          )
          return { outcome: 'invalid_code' } as FeeOfferOutcome
        }
        await m.query(
          `update challenge set consumed_at=now(),updated_at=now(),version=version+1 where id=$1`,
          [ch.id],
        )
      }
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      const principal = 'principal' in who ? who.principal : null
      await m.query(
        `update fee_offer set state='accepted',accepted_by=$2,accepted_at=now(),challenge=$3,updated_at=now(),version=version+1 where id=$1`,
        [o.id, principal, i.challenge ?? null],
      )
      await audit(m, principal, 'fee_offer_accept', o.id, i.correlation, {
        revision: o.revision,
        by: guest ? 'guest' : 'customer',
      })
      return this.finish(m, scope, i, o.id, o.version + 1, 'accepted', [o.request])
    })
  }
  decline(i: Parameters<FeeOfferPort['decline']>[0]) {
    const scope = 'post_fee_offers_id_decline',
      who = i.who
    return stopping<FeeOfferOutcome>(this.db, async (m) => {
      const o = await lockFor(m, i.id, who)
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (o.revision !== i.revision) throw stop('stale_revision')
      if (o.state !== 'published') throw stop('invalid_state')
      if ('guest' in who && o.purpose !== 'initial') throw stop('account_required')
      const principal = 'principal' in who ? who.principal : null
      await m.query(
        `update fee_offer set state='rejected',reason=coalesce($2,reason),updated_at=now(),version=version+1 where id=$1`,
        [o.id, i.reason ?? null],
      )
      await audit(m, principal, 'fee_offer_decline', o.id, i.correlation, { revision: o.revision })
      return this.finish(m, scope, i, o.id, o.version + 1, 'rejected', [o.request])
    })
  }
  private async finish(
    m: EntityManager,
    scope: string,
    i: { key: string; correlation: string },
    id: string,
    version: number,
    state: string,
    related: string[],
  ): Promise<FeeOfferOutcome> {
    const receipt: Receipt = { id, version, state, correlation: i.correlation }
    if (related.length) receipt.related = related
    await saveReceipt(m, scope, i.key, receipt)
    return { outcome: 'done', receipt }
  }
}
