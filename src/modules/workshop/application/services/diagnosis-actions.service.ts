import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import {
  CREATE_DIAGNOSIS_REFUSALS,
  DECIDE_DIAGNOSIS_REFUSALS,
  REVISE_DIAGNOSIS_REFUSALS,
  SUBMIT_DIAGNOSIS_REFUSALS,
  refusalOf,
} from '../../domain/errors/workshop.errors'
import type {
  DiagnosisDecision,
  DiagnosisRevision,
  NewDiagnosis,
} from '../../domain/rules/diagnosis.rules'
import type { DiagnosisWritePort } from '../ports/diagnosis-write.port'
import type { WorkshopReach } from '../ports/diagnosis-read.port'

const sha = (...parts: string[]) => createHash('sha256').update(parts.join('\n')).digest('hex')
type Ctx = { key: string; correlation: string }

/** The technical side writes, submits and revises findings; a supervisor decides on them. */
export class DiagnosisActionsService {
  constructor(
    private readonly store: DiagnosisWritePort,
    private readonly auth: Authorizer,
  ) {}
  private async reach(actor: Actor, operation: string): Promise<WorkshopReach> {
    if (actor.kind === 'customer') throw new RoleDenied()
    const scopes: Scope[] = await this.auth.scopes(actor.principal, operation)
    const r = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    if (!r.all && !r.department && !r.assigned) throw new RoleDenied()
    return r
  }
  private common(actor: Actor, reach: WorkshopReach, ctx: Ctx, hash: string) {
    return {
      principal: actor.principal,
      reach,
      key: ctx.key,
      requestHash: hash,
      correlation: ctx.correlation,
    }
  }
  async create(actor: Actor, v: NewDiagnosis, ctx: Ctx) {
    const reach = await this.reach(actor, 'post_diagnoses')
    const out = await this.store.create({
      ...this.common(actor, reach, ctx, sha('post_diagnoses', actor.principal, JSON.stringify(v))),
      value: v,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw refusalOf(CREATE_DIAGNOSIS_REFUSALS, out.outcome)
  }
  async submit(actor: Actor, id: string, version: number, ctx: Ctx) {
    const reach = await this.reach(actor, 'post_diagnoses_id_submit')
    const out = await this.store.submit({
      ...this.common(
        actor,
        reach,
        ctx,
        sha('post_diagnoses_id_submit', actor.principal, id, String(version)),
      ),
      id,
      version,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw refusalOf(SUBMIT_DIAGNOSIS_REFUSALS, out.outcome)
  }
  async decide(actor: Actor, id: string, version: number, v: DiagnosisDecision, ctx: Ctx) {
    const reach = await this.reach(actor, 'post_diagnoses_id_decide')
    const out = await this.store.decide({
      ...this.common(
        actor,
        reach,
        ctx,
        sha('post_diagnoses_id_decide', actor.principal, id, String(version), JSON.stringify(v)),
      ),
      id,
      version,
      value: v,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw refusalOf(DECIDE_DIAGNOSIS_REFUSALS, out.outcome)
  }
  async revise(actor: Actor, id: string, version: number, v: DiagnosisRevision, ctx: Ctx) {
    const reach = await this.reach(actor, 'post_diagnoses_id_revise')
    const out = await this.store.revise({
      ...this.common(
        actor,
        reach,
        ctx,
        sha('post_diagnoses_id_revise', actor.principal, id, String(version), JSON.stringify(v)),
      ),
      id,
      version,
      value: v,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw refusalOf(REVISE_DIAGNOSIS_REFUSALS, out.outcome)
  }
}
