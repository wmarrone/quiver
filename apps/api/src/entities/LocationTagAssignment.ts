import { Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm'
import { Location } from './Location'
import { LocationTag } from './LocationTag'

@Entity('location_tag_assignment')
export class LocationTagAssignment {
  @PrimaryColumn({ type: 'int', name: 'location_tag_id' })
  locationTagId!: number

  @PrimaryColumn({ type: 'int', name: 'location_id' })
  locationId!: number

  @ManyToOne(() => LocationTag, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'location_tag_id' })
  locationTag!: LocationTag

  @ManyToOne(() => Location, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'location_id' })
  location!: Location
}
