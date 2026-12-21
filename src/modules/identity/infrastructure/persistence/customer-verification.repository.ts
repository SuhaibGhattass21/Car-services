import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { CustomerVerificationPort, Verified } from '../../application/ports/verify-customer.port'

class Rollback extends Error {
  constructor(readonly result: Verified) {
    super('rollback')
  }
}

export class CustomerVerificationRepository implements CustomerVerificationPort {
  constructor(private readonly db: DataSource) {}
  async verify(i: Parameters<CustomerVerificationPort['verify']>[0]): Promise<Verified> {
    try {
      return await this.db.transaction(async (m) => {
        const open = await m.query(
          `select id,actor,phone,purpose,code_hash from challenge
 where id=$1 AND purpose IN ('login','register') AND consumed_at IS NULL AND expires_at>now() AND attempts<5
 for update`,
          [i.challenge],
        )
        const ch = open[0]
        if (!ch) return { status: 'invalid' } as const
        if (!i.matches(ch.id, ch.code_hash)) {
          // The burned attempt must survive, so this path commits.
          await m.query(
            `update challenge set attempts=attempts+1,updated_at=now(),version=version+1 where id=$1`,
            [ch.id],
          )
          return { status: 'invalid' } as const
        }
        let principal: string,
          customer: string,
          created = false
        const owner = await m.query(`select id,kind,state from principal where phone=$1`, [ch.phone])
        if (ch.purpose === 'login') {
          const p = owner[0]
          if (!p || p.kind !== 'customer' || p.state !== 'active' || p.id !== ch.actor)
            return { status: 'invalid' } as const
          principal = p.id
          customer = (await m.query(`select id from customer where actor=$1`, [p.id]))[0]?.id
          if (!customer) return { status: 'invalid' } as const
        } else {
          if (owner.length > 0) throw new Rollback({ status: 'taken' })
          if (!i.fullName) throw new Rollback({ status: 'name_required' })
          principal = randomUUID()
          customer = randomUUID()
          created = true
          await m.query(
            `insert into principal(id,kind,phone,state,verified_at) values($1,'customer',$2,'active',now())`,
            [principal, ch.phone],
          )
          await m.query(
            `insert into customer(id,actor,full_name,source,registered_at) values($1,$2,$3,'app',now())`,
            [customer, principal, i.fullName],
          )
          // Someone an owner named as a representative before this phone had an account is now bound to it.
          await m.query(
            `update representative set delegate=$1,updated_at=now(),version=version+1
 where phone=$2 AND delegate IS NULL AND revoked_at IS NULL`,
            [principal, ch.phone],
          )
        }
        // The key is claimed last so a wrong code or a rejected registration never spends it.
        const claimed = await m.query(
          `insert into dedup(id,scope,key,request_hash,result,expires)
 values($1,'post_auth_verify',$2,$3,'{"status":"issued"}',now()+interval '24 hours')
 on conflict (scope,key) do nothing returning id`,
          [randomUUID(), i.key, i.requestHash],
        )
        if (claimed.length === 0) throw new Rollback({ status: 'replay' })
        await m.query(
          `update challenge set consumed_at=now(),updated_at=now(),version=version+1 where id=$1`,
          [ch.id],
        )
        // Guest requests made on this verified phone become the customer's own.
        const [, bound] = (await m.query(
          `update request set owner=$1,updated_at=now(),version=version+1
 where owner IS NULL AND guest_phone=$2 AND verified_at IS NOT NULL
  AND state IN ('submitted','review','fees','held','confirmed')`,
          [customer, ch.phone],
        )) as [unknown, number]
        // Rotation: the session presented with this call is revoked when it is the same customer's.
        if (i.current && i.current.principal === principal)
          await m.query(
            `update session_record set revoked_at=now(),updated_at=now(),version=version+1
 where id=$1 AND actor=$2 AND revoked_at IS NULL`,
            [i.current.session, principal],
          )
        const session = randomUUID()
        await m.query(
          `insert into session_record(id,actor,device,token_hash,expires_at) values($1,$2,$3,$4,$5)`,
          [session, principal, i.session.device, i.session.hash, i.session.expires],
        )
        await m.query(
          `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,$3,'session_record',$4,$5,$6,now())`,
          [
            randomUUID(),
            principal,
            created ? 'customer_register' : 'customer_sign_in',
            session,
            JSON.stringify({ requests_bound: bound }),
            i.correlation,
          ],
        )
        return { status: 'issued', created, bound } as const
      })
    } catch (e) {
      if (e instanceof Rollback) return e.result
      throw e
    }
  }
}
