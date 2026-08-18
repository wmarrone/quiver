import { Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm'
import { OperatingUnit } from './OperatingUnit'

/** Group unit → leaf unit membership. A leaf unit belongs to at most one group unit. */
@Entity('operating_unit_member_unit')
export class OperatingUnitMemberUnit {
  @PrimaryColumn({ type: 'int', name: 'group_unit_id' })
  groupUnitId!: number

  @PrimaryColumn({ type: 'int', name: 'leaf_unit_id' })
  leafUnitId!: number

  @ManyToOne(() => OperatingUnit, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'group_unit_id' })
  groupUnit!: OperatingUnit

  @ManyToOne(() => OperatingUnit, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'leaf_unit_id' })
  leafUnit!: OperatingUnit
}
