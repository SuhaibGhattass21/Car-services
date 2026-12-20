import { Global, Module } from '@nestjs/common'
import { Connections } from './connections'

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
  ],
  exports: [Connections],
})
export class PlatformModule {}
