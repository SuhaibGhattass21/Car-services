import { Lookup, Query } from '../../domain/rules/lookup.rules'
export interface DirectoryPort {
  read(q: Query): Promise<(Lookup & { mark: string })[]>
}
