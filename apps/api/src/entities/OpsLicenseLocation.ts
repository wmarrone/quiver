import { Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm'
import { Location } from './Location'
import { OpsLicense } from './OpsLicense'

@Entity('ops_license_location')
export class OpsLicenseLocation {
  @PrimaryColumn({ type: 'int', name: 'ops_license_id' })
  opsLicenseId!: number

  @PrimaryColumn({ type: 'int', name: 'location_id' })
  locationId!: number

  @ManyToOne(() => OpsLicense, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'ops_license_id' })
  opsLicense!: OpsLicense

  @ManyToOne(() => Location, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'location_id' })
  location!: Location
}
