import { type Page } from '../../../../shared/paging'
import { type MyVehicle } from '../../domain/rules/my-vehicle.rules'

export interface MyVehiclePort {
  list(p: Page & { limit: number }, principal: string): Promise<(MyVehicle & { mark: string })[]>
}
