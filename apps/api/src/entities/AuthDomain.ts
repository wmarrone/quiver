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

@Entity('auth_domain')
@Index('IX_auth_domain_org_deactivated', ['orgId', 'deactivatedAt'])
export class AuthDomain {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'int', name: 'org_id' })
  orgId!: number

  @Column({ type: 'varchar', length: 255, unique: true })
  domain!: string

  @Column({ type: 'varchar', length: 30, name: 'provider_type' })
  providerType!: string

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'cognito_idp_name' })
  cognitoIdpName!: string | null

  @Column({ type: 'json', name: 'provider_config' })
  providerConfig!: Record<string, unknown>

  /**
   * `v1:` KMS ciphertext of the IdP OIDC client secret (ADR-0005). A column
   * rather than a `provider_config` key so it cannot reach the operator UI
   * through that allow-by-default bag, and so it dies with the row.
   */
  @Column({ type: 'text', nullable: true, name: 'oidc_client_secret_ciphertext' })
  oidcClientSecretCiphertext!: string | null

  /** Expected `quiver-verify=...` TXT value at `_quiver-verify.<domain>`; cleared after success when desired (optional). */
  @Column({ type: 'varchar', length: 128, nullable: true, name: 'verification_token' })
  verificationToken!: string | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'verified_at' })
  verifiedAt!: Date | null

  @Column({ type: 'varchar', length: 32, name: 'sync_status', default: 'unverified' })
  syncStatus!: string

  @Column({ type: 'boolean', default: false, name: 'allow_jit_provisioning' })
  allowJitProvisioning!: boolean

  /** Cognito-native only: allow email OTP custom-auth sign-in for this domain. */
  @Column({ type: 'boolean', default: false, name: 'email_otp_login_enabled' })
  emailOtpLoginEnabled!: boolean

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'deactivated_at' })
  deactivatedAt!: Date | null

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date

  @ManyToOne(() => Org, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'org_id' })
  org!: Org

  @BeforeInsert()
  setSlugIfEmpty(): void {
    if (!this.slug) {
      this.slug = generateSlug()
    }
  }
}
