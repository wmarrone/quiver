import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  OneToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm'
import { User } from './User'

/**
 * Thin 1:1 person profile extending `user` for operational staff data.
 * Carries `npi_number` (no unique index — sanitize length gate & no cross-org enumeration).
 */
@Entity('staff_profile')
export class StaffProfile {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'int', name: 'user_id', unique: true })
  userId!: number

  @Column({ type: 'varchar', length: 10, nullable: true, name: 'npi_number' })
  npiNumber!: string | null

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date

  @OneToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'user_id' })
  user!: User
}
