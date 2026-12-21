import type { Receipt } from '../../../../shared/receipt'
import type {
  DiagnosisDecision,
  DiagnosisRevision,
  NewDiagnosis,
} from '../../domain/rules/diagnosis.rules'
import type { WorkshopReach } from './diagnosis-read.port'

type Done = { outcome: 'done' | 'replay'; receipt: Receipt }
type Common = {
  principal: string
  reach: WorkshopReach
  key: string
  requestHash: string
  correlation: string
}
type Versioned = Common & { id: string; version: number }

export type CreateDiagnosisRefusal =
  | 'conflict'
  | 'not_found'
  | 'not_staff'
  | 'work_closed'
  | 'invalid_form'
  | 'form_in_use'
  | 'invalid_workshop'
  | 'diagnosis_open'
  | 'invalid_eta'
export type SubmitDiagnosisRefusal = 'conflict' | 'not_found' | 'stale' | 'not_author' | 'not_draft'
export type DecideDiagnosisRefusal =
  'conflict' | 'not_found' | 'stale' | 'author_cannot_decide' | 'not_submitted'
export type ReviseDiagnosisRefusal =
  'conflict' | 'not_found' | 'stale' | 'not_author' | 'not_returned' | 'invalid_form' | 'form_in_use'
export interface DiagnosisWritePort {
  create(i: Common & { value: NewDiagnosis }): Promise<Done | { outcome: CreateDiagnosisRefusal }>
  submit(i: Versioned): Promise<Done | { outcome: SubmitDiagnosisRefusal }>
  decide(
    i: Versioned & { value: DiagnosisDecision },
  ): Promise<Done | { outcome: DecideDiagnosisRefusal }>
  revise(
    i: Versioned & { value: DiagnosisRevision },
  ): Promise<Done | { outcome: ReviseDiagnosisRefusal }>
}
