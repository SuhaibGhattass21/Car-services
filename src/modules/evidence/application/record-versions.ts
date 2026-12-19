import type { Authorizer, Scope } from '../../identity/application/authorize'
import type { Actor } from '../../identity/application/session'
import { Denied } from '../../identity/application/staff-login'
import type { VersionedType } from '../domain/record-version'

export type VersionReach = {
  customer: boolean
  all: boolean
  department: boolean
  own: boolean
  related: boolean
}
export interface RecordVersions {
  version(type: VersionedType, id: string, self: string, r: VersionReach): Promise<number | null>
}
/** The grants that already let a person read or change each kind of record. Nothing new is granted here. */
const GRANTS: Record<VersionedType, string[]> = {
  department: ['get_departments_id', 'patch_records_id_metadata', 'post_records_id_archive'],
  role: ['get_roles_id', 'patch_records_id_metadata', 'post_records_id_archive'],
  lookup: ['get_lookups_id', 'patch_records_id_metadata', 'post_records_id_archive'],
  service: ['get_services_id'],
  template: ['get_templates_id'],
  policy: ['get_policies_id'],
  staff: ['get_staff_id', 'patch_records_id_metadata'],
  task: ['get_tasks_id'],
  exception_record: ['get_exception_records_id', 'post_exception_records_id_apply'],
  attachment: ['get_attachments_id'],
}
/** Version lookup for If-Match. It answers only where the caller could already read or change the record. */
export class RecordVersionService {
  constructor(
    private readonly store: RecordVersions,
    private readonly auth: Authorizer,
  ) {}
  async read(actor: Actor, type: VersionedType, id: string) {
    let r: VersionReach
    if (actor.kind === 'customer') {
      // Customers hold no grants. They may see versions only of files shared with them.
      if (type !== 'attachment') throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
      r = { customer: true, all: false, department: false, own: false, related: false }
    } else {
      const scopes = new Set<Scope>()
      for (const op of GRANTS[type])
        for (const s of await this.auth.scopes(actor.principal, op)) scopes.add(s)
      r = {
        customer: false,
        all: scopes.has('organization'),
        department: scopes.has('department'),
        own: scopes.has('own') || scopes.has('assigned'),
        related: scopes.has('related'),
      }
      if (!r.all && !r.department && !r.own && !r.related)
        throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
    }
    const v = await this.store.version(type, id, actor.principal, r)
    if (v === null) throw new Denied(404, 'NOT_FOUND', 'Record not found')
    return { version: v }
  }
}
