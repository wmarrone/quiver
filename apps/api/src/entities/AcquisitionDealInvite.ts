import {
  BeforeInsert,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm'
import { generateSlug } from '@quiver/types'
import { AcquisitionDeal } from './AcquisitionDeal'

@Entity('acquisition_deal_invite')
@Index('IX_acquisition_deal_invite_slug', ['slug'], { unique: true })
@Index('IX_acquisition_deal_invite_token_hash', ['tokenHash'], { unique: true })
@Index('IX_acquisition_deal_invite_deal', ['dealId', 'revokedAt'])
export class AcquisitionDealInvite {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'int', name: 'deal_id' })
  dealId!: number

  @Column({ type: 'char', length: 64, name: 'token_hash', unique: true })
  tokenHash!: string

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'revoked_at' })
  revokedAt!: Date | null

  @Column({ type: 'int', nullable: true, name: 'revoked_by_user_id' })
  revokedByUserId!: number | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'claimed_at' })
  claimedAt!: Date | null

  @Column({ type: 'int', name: 'created_by_user_id' })
  createdByUserId!: number

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date

  @ManyToOne(() => AcquisitionDeal, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'deal_id' })
  deal!: AcquisitionDeal

  @BeforeInsert()
  setSlugIfEmpty(): void {
    if (!this.slug) {
      this.slug = generateSlug()
    }
  }
}
