import { Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm'
import { Location } from './Location'
import { OperatingUnit } from './OperatingUnit'

/** Group unit → unassigned location membership. A location is in at most one group unit. */
@Entity('operating_unit_member_location')
export class OperatingUnitMemberLocation {
  @PrimaryColumn({ type: 'int', name: 'group_unit_id' })
  groupUnitId!: number

  @PrimaryColumn({ type: 'int', name: 'location_id' })
  locationId!: number

  @ManyToOne(() => OperatingUnit, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'group_unit_id' })
  groupUnit!: OperatingUnit

  @ManyToOne(() => Location, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'location_id' })
  location!: Location
}
