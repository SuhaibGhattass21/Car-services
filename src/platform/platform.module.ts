import { Global, Module } from '@nestjs/common'
import { Connections } from './connections'
import { AUTHORIZER } from '../shared/authorizer'
import { AuthorizerRepository } from '../modules/identity/infrastructure/persistence/authorizer.repository'

/** Opens the database and Redis connections once. Every module can inject `Connections`. */
@Global()
@Module({
  providers: [
    {
      provide: Connections,
      useFactory: async () => {
        const db = new Connections()
        await db.open()
        return db
      },
    },
    // Until identity is restructured (R1.07) the Postgres implementation is still imported from its old place.
    {
      provide: AUTHORIZER,
      inject: [Connections],
      useFactory: (c: Connections) => new AuthorizerRepository(c.db),
    },
  ],
  exports: [Connections, AUTHORIZER],
})
export class PlatformModule {}
