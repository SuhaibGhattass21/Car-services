import type { Page } from '../../../../shared/paging'
import type { Receipt } from '../../../../shared/receipt'
import type {
  NewReservation,
  Reservation,
  ReservationFilters,
} from '../../domain/rules/reservation.rules'
import type { WorkshopReach } from './diagnosis-read.port'

type Done = { outcome: 'done' | 'replay'; receipt: Receipt }
type Common = {
  principal: string
  reach: WorkshopReach
  key: string
  requestHash: string
  correlation: string
}
export type CreateReservationRefusal =
  'conflict' | 'not_found' | 'work_closed' | 'invalid_resource' | 'invalid_window' | 'resource_busy'
export type EndReservationRefusal = 'conflict' | 'not_found' | 'stale' | 'not_booked'
export type CancelReservationRefusal = EndReservationRefusal | 'already_started'
export type ReleaseReservationRefusal = EndReservationRefusal | 'not_started'
export interface ReservationPort {
  list(
    p: Page & { limit: number },
    f: ReservationFilters,
    self: string,
    r: WorkshopReach,
  ): Promise<(Reservation & { mark: string })[]>
  find(id: string, self: string, r: WorkshopReach): Promise<Reservation | null>
  create(i: Common & { value: NewReservation }): Promise<Done | { outcome: CreateReservationRefusal }>
  end(
    i: Common & { id: string; version: number; reason: string; how: 'cancel' | 'release' },
  ): Promise<Done | { outcome: CancelReservationRefusal | ReleaseReservationRefusal }>
}
