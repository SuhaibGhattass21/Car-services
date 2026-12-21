import { Module } from '@nestjs/common'
import { Connections } from '../../platform/connections'
import { AUTHORIZER, type Authorizer } from '../../shared/authorizer'
import { VehiclesController } from './presentation/controllers/vehicles.controller'
import { CustomersController } from './presentation/controllers/customers.controller'
import { InteractionsController } from './presentation/controllers/interactions.controller'
import { DeletionController } from './presentation/controllers/deletion.controller'
import { PhoneController } from './presentation/controllers/phone.controller'
import { ProfileController } from './presentation/controllers/profile.controller'
import { RepresentationsController } from './presentation/controllers/representations.controller'
import { MyVehiclesController } from './presentation/controllers/my-vehicles.controller'
import { OwnershipsController } from './presentation/controllers/ownerships.controller'
import { ReferencesController } from './presentation/controllers/references.controller'
import { DelegationController } from './presentation/controllers/delegation.controller'
import { RequestDelegationController } from './presentation/controllers/request-delegation.controller'
import { AddressesController } from './presentation/controllers/addresses.controller'
import { VehicleService } from './application/services/vehicle.service'
import { CustomerService } from './application/services/customer.service'
import { InteractionService } from './application/services/interaction.service'
import { DeletionService } from './application/services/deletion.service'
import { ChangePhone } from './application/services/change-phone.service'
import { ProfileService } from './application/services/profile.service'
import { RepresentationService } from './application/services/representation.service'
import { MyVehicleService } from './application/services/my-vehicle.service'
import { OwnershipService } from './application/services/ownership.service'
import { ReferenceMergeService } from './application/services/reference-merge.service'
import { RepresentativeService } from './application/services/representative.service'
import { RequestDelegationService } from './application/services/request-delegation.service'
import { AddressService } from './application/services/address.service'
import { VehicleRepository } from './infrastructure/persistence/vehicle.repository'
import { CustomerRepository } from './infrastructure/persistence/customer.repository'
import { InteractionRepository } from './infrastructure/persistence/interaction.repository'
import { DeletionRepository } from './infrastructure/persistence/deletion.repository'
import { PhoneChangeRepository } from './infrastructure/persistence/phone-change.repository'
import { ProfileRepository } from './infrastructure/persistence/profile.repository'
import { RepresentationRepository } from './infrastructure/persistence/representation.repository'
import { MyVehicleRepository } from './infrastructure/persistence/my-vehicle.repository'
import { OwnershipRepository } from './infrastructure/persistence/ownership.repository'
import { ReferenceMergeRepository } from './infrastructure/persistence/reference-merge.repository'
import { RepresentativeRepository } from './infrastructure/persistence/representative.repository'
import { RequestDelegationRepository } from './infrastructure/persistence/request-delegation.repository'
import { AddressRepository } from './infrastructure/persistence/address.repository'

/** Customer profiles, vehicles, ownership, addresses and delegation. Entities: see domain/entities. */
@Module({
  controllers: [
    VehiclesController,
    CustomersController,
    InteractionsController,
    DeletionController,
    PhoneController,
    ProfileController,
    RepresentationsController,
    MyVehiclesController,
    OwnershipsController,
    ReferencesController,
    DelegationController,
    RequestDelegationController,
    AddressesController,
  ],
  providers: [
    {
      provide: VehicleService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) => new VehicleService(new VehicleRepository(c.db), a),
    },
    {
      provide: CustomerService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new CustomerService(new CustomerRepository(c.db), a),
    },
    {
      provide: InteractionService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new InteractionService(new InteractionRepository(c.db), a),
    },
    {
      provide: DeletionService,
      inject: [Connections],
      useFactory: (c: Connections) => new DeletionService(new DeletionRepository(c.db)),
    },
    {
      provide: ChangePhone,
      inject: [Connections],
      useFactory: (c: Connections) => new ChangePhone(new PhoneChangeRepository(c.db)),
    },
    {
      provide: ProfileService,
      inject: [Connections],
      useFactory: (c: Connections) => new ProfileService(new ProfileRepository(c.db)),
    },
    {
      provide: RepresentationService,
      inject: [Connections],
      useFactory: (c: Connections) => new RepresentationService(new RepresentationRepository(c.db)),
    },
    {
      provide: MyVehicleService,
      inject: [Connections],
      useFactory: (c: Connections) => new MyVehicleService(new MyVehicleRepository(c.db)),
    },
    {
      provide: OwnershipService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new OwnershipService(new OwnershipRepository(c.db), a),
    },
    {
      provide: ReferenceMergeService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new ReferenceMergeService(new ReferenceMergeRepository(c.db), a),
    },
    {
      provide: RepresentativeService,
      inject: [Connections],
      useFactory: (c: Connections) => new RepresentativeService(new RepresentativeRepository(c.db)),
    },
    {
      provide: RequestDelegationService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new RequestDelegationService(new RequestDelegationRepository(c.db)),
    },
    {
      provide: AddressService,
      inject: [Connections],
      useFactory: (c: Connections) => new AddressService(new AddressRepository(c.db)),
    },
  ],
})
export class CustomersModule {}
