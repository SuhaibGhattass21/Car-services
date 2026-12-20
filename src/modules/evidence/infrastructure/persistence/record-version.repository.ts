import type { DataSource } from 'typeorm'
import type { RecordVersionPort, VersionReach } from '../../application/ports/record-version.port'
import type { VersionedType } from '../../domain/rules/record-version.rules'
import {
  args as attachmentArgs,
  FROM as ATTACHMENT_FROM,
  VISIBLE as ATTACHMENT_VISIBLE,
} from './attachment.repository'

// $1 all, $2 department, $3 own, $4 related, $5 caller's principal, $6 the record id.
const ME = `(select id from staff where actor=$5)`
const ORG_ONLY: string[] = ['department', 'role', 'lookup', 'service', 'template', 'policy']
const SQL: Record<Exclude<VersionedType, 'attachment'>, string> = {
  // Shared master data is organization-wide.
  department: `select version from department where id=$2 AND $1::boolean`,
  role: `select version from role where id=$2 AND $1::boolean`,
  lookup: `select version from lookup where id=$2 AND $1::boolean`,
  service: `select version from service where id=$2 AND $1::boolean`,
  template: `select version from template where id=$2 AND $1::boolean`,
  policy: `select version from policy where id=$2 AND $1::boolean`,
  staff: `select r.version from staff r where r.id=$6 AND ($1::boolean
 OR ($2::boolean AND r.department=(select department from staff where actor=$5))
 OR ($3::boolean AND r.actor=$5)
 OR ($4::boolean AND r.manager=${ME}))`,
  task: `select t.version from task t where t.id=$6 AND ($1::boolean
 OR ($2::boolean AND t.department=(select department from staff where actor=$5))
 OR ($3::boolean AND t.owner=${ME})
 OR ($4::boolean AND t.owner IN (select id from staff where manager=${ME})))`,
  exception_record: `select e.version from exception_record e join staff r on r.id=e.requester where e.id=$6 AND ($1::boolean
 OR ($2::boolean AND r.department=(select department from staff where actor=$5))
 OR ($3::boolean AND r.actor=$5)
 OR ($4::boolean AND r.manager=${ME}))`,
}

export class RecordVersionRepository implements RecordVersionPort {
  constructor(private readonly db: DataSource) {}
  async version(type: VersionedType, id: string, self: string, r: VersionReach) {
    const row =
      type === 'attachment'
        ? (
            await this.db.query(
              `select a.version from ${ATTACHMENT_FROM} where a.id=$6 AND ${ATTACHMENT_VISIBLE}`,
              [
                ...attachmentArgs(
                  { customer: r.customer, all: r.all, department: r.department, assigned: r.own },
                  self,
                ),
                id,
              ],
            )
          )[0]
        : (
            await this.db.query(
              SQL[type],
              ORG_ONLY.includes(type) ? [r.all, id] : [r.all, r.department, r.own, r.related, self, id],
            )
          )[0]
    return row ? (row.version as number) : null
  }
}
