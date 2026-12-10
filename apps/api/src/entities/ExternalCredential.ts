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
import { Org } from './Org'
import { VendorContract } from './VendorContract'

@Entity('external_credential')
@Index('IX_external_credential_org_deactivated', ['orgId', 'deactivatedAt'])
@Index('IX_external_credential_host', ['orgId', 'hostType', 'hostId', 'deactivatedAt'])
@Index('IX_external_credential_linked_contract', ['linkedVendorContractId', 'deactivatedAt'])
export class ExternalCredential {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'int', name: 'org_id' })
  orgId!: number

  /** Code from `EXTERNAL_CREDENTIAL_HOST_TYPES` in `@quiver/types`. */
  @Column({ type: 'tinyint', unsigned: true, name: 'host_type' })
  hostType!: number

  /** Internal id of the host row. */
  @Column({ type: 'int', name: 'host_id' })
  hostId!: number

  /** Code from `CREDENTIAL_TYPES` in `@quiver/types`; null for pre-QVR-201 legacy rows. */
  @Column({ type: 'tinyint', unsigned: true, nullable: true, name: 'credential_type' })
  credentialType!: number | null

  /** Optional FK to `vendor_contract.id` for practice/location-hosted credentials (QVR-201). */
  @Column({ type: 'int', nullable: true, name: 'linked_vendor_contract_id' })
  linkedVendorContractId!: number | null

  @Column({ type: 'varchar', length: 255 })
  label!: string

  @Column({ type: 'varchar', length: 2048, nullable: true, name: 'portal_url' })
  portalUrl!: string | null

  /** Non-secret username for list/display; the row is the source of truth. */
  @Column({ type: 'varchar', length: 255, nullable: true })
  username!: string | null

  /**
   * `v1:` KMS ciphertext of the portal password (ADR-0005). Null once the
   * credential is deactivated. Never selected into a response DTO.
   */
  @Column({ type: 'text', nullable: true, name: 'password_ciphertext' })
  passwordCiphertext!: string | null

  /** Masked preview of the current password. */
  @Column({ type: 'varchar', length: 32, name: 'password_preview' })
  passwordPreview!: string

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'password_rotated_at' })
  passwordRotatedAt!: Date | null

  @Column({ type: 'text', nullable: true })
  notes!: string | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'deactivated_at' })
  deactivatedAt!: Date | null

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date

  @ManyToOne(() => Org, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'org_id' })
  org!: Org

  @ManyToOne(() => VendorContract, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'linked_vendor_contract_id' })
  linkedVendorContract?: VendorContract | null

  @BeforeInsert()
  setSlugIfEmpty(): void {
    if (!this.slug) {
      this.slug = generateSlug()
    }
  }
}
