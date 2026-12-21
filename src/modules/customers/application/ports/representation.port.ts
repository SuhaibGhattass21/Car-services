import { type Page } from '../../../../shared/paging'
import { type Representation } from '../../domain/rules/representation.rules'

export interface RepresentationPort {
  list(p: Page & { limit: number }, delegate: string): Promise<(Representation & { mark: string })[]>
}
