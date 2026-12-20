import { createHash } from 'node:crypto'
import { attendanceListing, type Attendance, type AttendanceFilters } from '../domain/attendance'
import { encodeCursor, type Page } from '../../../shared/paging'
import type { Authorizer, Scope } from '../../../shared/authorizer'
import { requireScope } from '../../../shared/authorizer'
import type { Receipt } from '../../../shared/receipt'
import type { Actor } from '../../../shared/actor'
import { Denied } from '../../../shared/errors'

/** Which attendance a caller may read: all, their department's, their direct reports', or their own. */
export type Reach = { all: boolean; department: boolean; reports: boolean; own: boolean }
export type AttendanceOutcome =
  | { outcome: 'done' | 'replay'; receipt: Receipt }
  | { outcome: 'conflict' | 'not_found' | 'stale' | 'invalid_state' | 'self_review' }
export interface AttendanceBook {
  list(
    p: Page & { limit: number },
    f: AttendanceFilters,
    self: string,
    r: Reach,
  ): Promise<(Attendance & { mark: string })[]>
  find(id: string, self: string, r: Reach): Promise<Attendance | null>
  own(p: Page & { limit: number }, self: string): Promise<(OwnAttendance & { mark: string })[]>
  checkOut(i: Write): Promise<AttendanceOutcome>
  correct(i: Write & { check_in: string; check_out: string; reason: string }): Promise<AttendanceOutcome>
  review(i: Write & { decision: 'approve' | 'return'; reason?: string }): Promise<AttendanceOutcome>
}
/** What an employee sees of their own intervals. It carries no version: read the record to close it. */
export type OwnAttendance = Pick<Attendance, 'id' | 'shift' | 'check_in' | 'check_out' | 'state'>
type Write = {
  id: string
  version: number
  key: string
  requestHash: string
  actor: string
  correlation: string
}
const REFUSALS: Record<string, [404 | 409 | 412 | 422, string, string]> = {
  conflict: [409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used with different content'],
  not_found: [404, 'NOT_FOUND', 'Attendance not found'],
  stale: [412, 'STALE_VERSION', 'The attendance changed. Reload it and try again'],
  invalid_state: [409, 'INVALID_STATE', 'The attendance is not in a state that allows this'],
  self_review: [422, 'SELF_REVIEW', 'You cannot review your own attendance'],
}
const sha = (parts: unknown[]) => createHash('sha256').update(parts.join('\n')).digest('hex')
const refuse = (o: AttendanceOutcome): never => {
  const [status, code, message] = REFUSALS[o.outcome]
  throw new Denied(status, code, message)
}
const finish = (o: AttendanceOutcome) =>
  o.outcome === 'done' || o.outcome === 'replay' ? o.receipt : refuse(o)

/** Work intervals. Employees close and correct their own; direct managers review. */
export class AttendanceService {
  constructor(
    private readonly store: AttendanceBook,
    private readonly auth: Authorizer,
    private readonly now: () => number = Date.now,
  ) {}
  private async reach(actor: Actor, operation: string): Promise<Reach> {
    const scopes: Scope[] =
      actor.kind === 'customer' ? [] : await this.auth.scopes(actor.principal, operation)
    const r = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      reports: scopes.includes('related') || scopes.includes('assigned'),
      own: scopes.includes('own'),
    }
    if (!r.all && !r.department && !r.reports && !r.own)
      throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
    return r
  }
  async list(actor: Actor, page: Page, filters: AttendanceFilters) {
    const r = await this.reach(actor, 'get_attendance')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...a }) => a),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(attendanceListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async mine(actor: Actor, page: Page) {
    await requireScope(this.auth, actor, 'get_me_attendance', 'own')
    const rows = await this.store.own({ ...page, limit: page.limit + 1 }, actor.principal)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...a }) => a),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor('me-attendance', page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.reach(actor, 'get_attendance_id')
    // Out of reach looks the same as missing.
    const a = await this.store.find(id, actor.principal, r)
    if (!a) throw new Denied(404, 'NOT_FOUND', 'Attendance not found')
    return a
  }
  private write(
    actor: Actor,
    id: string,
    version: number,
    ctx: { key: string; correlation: string },
    op: string,
    parts: unknown[],
  ) {
    return {
      id,
      version,
      key: ctx.key,
      requestHash: sha([op, id, version, ...parts]),
      actor: actor.principal,
      correlation: ctx.correlation,
    }
  }
  async checkOut(actor: Actor, id: string, version: number, ctx: { key: string; correlation: string }) {
    await requireScope(this.auth, actor, 'post_attendance_id_check_out', 'own')
    return finish(
      await this.store.checkOut(this.write(actor, id, version, ctx, 'post_attendance_id_check_out', [])),
    )
  }
  async correct(
    actor: Actor,
    id: string,
    version: number,
    v: { check_in: string; check_out: string; reason: string },
    ctx: { key: string; correlation: string },
  ) {
    await requireScope(this.auth, actor, 'post_attendance_id_correct', 'own')
    // Work cannot be recorded in the future.
    if (Date.parse(v.check_out) > this.now() + 60000)
      throw new Denied(422, 'FUTURE_TIME', 'Times cannot be in the future')
    return finish(
      await this.store.correct({
        ...this.write(actor, id, version, ctx, 'post_attendance_id_correct', [
          v.check_in,
          v.check_out,
          v.reason,
        ]),
        ...v,
      }),
    )
  }
  async review(
    actor: Actor,
    id: string,
    version: number,
    v: { decision: 'approve' | 'return'; reason?: string },
    ctx: { key: string; correlation: string },
  ) {
    // Any grant lets a manager try. The store then insists on a direct management relationship.
    await this.reach(actor, 'post_attendance_id_review')
    return finish(
      await this.store.review({
        ...this.write(actor, id, version, ctx, 'post_attendance_id_review', [
          v.decision,
          v.reason ?? '',
        ]),
        ...v,
      }),
    )
  }
}
