import type { DataSource } from 'typeorm'
import type { RequestAppointmentPort } from '../../application/ports/request-appointment.port'

const T = (c: string) => `to_char(a.${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
export class RequestAppointmentRepository implements RequestAppointmentPort {
  constructor(private readonly db: DataSource) {}
  async current(request: string, principal: string) {
    const r = (
      await this.db.query(
        `select r.id from request r
 where r.id=$1 AND r.owner=(select c.id from customer c join principal p on p.id=c.actor where p.id=$2 AND p.state='active')`,
        [request, principal],
      )
    )[0]
    if (!r) return 'no_request' as const
    // The newest appointment that has not been cancelled.
    const a = (
      await this.db.query(
        `select a.id,${T('requested')} requested,${T('confirmed')} confirmed,a.method,a.location,a.state
 from appointment a where a.request=$1 AND a.state<>'cancelled' ORDER BY a.created_at DESC,a.id DESC LIMIT 1`,
        [r.id],
      )
    )[0]
    if (!a) return 'none' as const
    if (a.confirmed === null) delete a.confirmed
    return a
  }
}
