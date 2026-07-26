import { Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm'
import { Equipment } from './Equipment'
import { Location } from './Location'

@Entity('equipment_location')
export class EquipmentLocation {
  @PrimaryColumn({ type: 'int', name: 'equipment_id' })
  equipmentId!: number

  @PrimaryColumn({ type: 'int', name: 'location_id' })
  locationId!: number

  @ManyToOne(() => Equipment, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'equipment_id' })
  equipment!: Equipment

  @ManyToOne(() => Location, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'location_id' })
  location!: Location
}
