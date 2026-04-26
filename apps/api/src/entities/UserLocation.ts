import { Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm'
import { Location } from './Location'
import { User } from './User'

@Entity('user_location')
export class UserLocation {
  @PrimaryColumn({ type: 'int', name: 'user_id' })
  userId!: number

  @PrimaryColumn({ type: 'int', name: 'location_id' })
  locationId!: number

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user!: User

  @ManyToOne(() => Location, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'location_id' })
  location!: Location
}
