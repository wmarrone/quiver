import { Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm'
import { Location } from './Location'
import { VendorContract } from './VendorContract'

@Entity('vendor_contract_location')
export class VendorContractLocation {
  @PrimaryColumn({ type: 'int', name: 'vendor_contract_id' })
  vendorContractId!: number

  @PrimaryColumn({ type: 'int', name: 'location_id' })
  locationId!: number

  @ManyToOne(() => VendorContract, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'vendor_contract_id' })
  vendorContract!: VendorContract

  @ManyToOne(() => Location, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'location_id' })
  location!: Location
}
