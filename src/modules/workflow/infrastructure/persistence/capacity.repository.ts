import type { EntityManager } from 'typeorm'
import { CAPACITY_BY_ROLE_CODE } from '../../domain/rules/approval.rules'
import { type Capacity } from '../../domain/enums/capacity.enum'

/**
 * The one voting capacity a staff member carries now, from active roles and any active acting delegation.
 * Returns null when there is none, and 'many' when there is more than one.
 */
export async function capacityOf(
  m: EntityManager,
  staff: { id: string; department: string },
): Promise<{ capacity: Capacity; department: string } | null | 'many'> {
  const codes = (
    await m.query(
      `select lower(ro.code) code from staff_role r join role ro on ro.id=r.role
 where r.staff=$1 AND ro.active AND r.starts<=now() AND (r.ends IS NULL OR r.ends>now())`,
      [staff.id],
    )
  ).map((r: { code: string }) => r.code)
  const caps = new Set<Capacity>()
  // A department's own variant keeps the capacity: manager-workshop votes as a manager.
  for (const c of codes) {
    const cap = CAPACITY_BY_ROLE_CODE[c.split('-')[0]]
    if (cap) caps.add(cap)
  }
  let department = staff.department
  const acting = (
    await m.query(
      `select department from delegation where delegate=$1 AND starts<=now() AND ends>now() limit 1`,
      [staff.id],
    )
  )[0]
  if (acting) {
    caps.add('acting')
    if (caps.size === 1) department = acting.department
  }
  if (caps.size === 0) return null
  if (caps.size > 1) return 'many'
  return { capacity: [...caps][0], department }
}
