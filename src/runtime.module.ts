import { Global, Module } from '@nestjs/common'
import { UnavailableSender } from './modules/identity/infrastructure/adapters/unavailable-sender.adapter'
import { type CodeSender, CODE_SENDER } from './modules/identity/application/ports/code-sender.port'
import {
  CAPABILITIES,
  CAPABILITY_ISSUER,
  type Capabilities,
} from './modules/identity/application/ports/capability.port'
import { SignedCapabilities } from './modules/identity/infrastructure/adapters/signed-capabilities.adapter'
import {
  INVITATION_SENDER,
  type InvitationSender,
} from './modules/identity/application/ports/invitation-sender.port'
import { UnavailableInvitations } from './modules/identity/infrastructure/adapters/unavailable-invitations.adapter'
import { STORAGE, type ObjectStorage } from './modules/evidence/application/ports/storage.port'
import { UnavailableStorage } from './modules/evidence/infrastructure/adapters/unavailable-storage.adapter'

/** Values `createApp` may replace. Tests pass fakes. */
export interface RuntimeOptions {
  codeSender?: CodeSender
  invitationSender?: InvitationSender
  capabilities?: Capabilities
  storage?: ObjectStorage
}

// No SMS, email or storage provider is activated. Each fails closed until an adapter is supplied.
let codeSender: CodeSender = new UnavailableSender()
let invitationSender: InvitationSender = new UnavailableInvitations()
const signed = new SignedCapabilities()
let capabilities: Capabilities = signed
let storage: ObjectStorage = new UnavailableStorage()

/** Replaces the given values. Later apps keep them until replaced again (module-level state). */
export function applyRuntimeOptions(options: RuntimeOptions) {
  if (options.codeSender) codeSender = options.codeSender
  if (options.invitationSender) invitationSender = options.invitationSender
  if (options.capabilities) capabilities = options.capabilities
  if (options.storage) storage = options.storage
}

/** Global providers for the replaceable values, evaluated when the app is created. */
@Global()
@Module({
  providers: [
    { provide: STORAGE, useFactory: () => storage },
    { provide: CAPABILITIES, useFactory: () => capabilities },
    { provide: CODE_SENDER, useFactory: () => codeSender },
    { provide: INVITATION_SENDER, useFactory: () => invitationSender },
    { provide: CAPABILITY_ISSUER, useFactory: () => signed },
  ],
  exports: [STORAGE, CAPABILITIES, CODE_SENDER, CAPABILITY_ISSUER, INVITATION_SENDER],
})
export class RuntimeModule {}
