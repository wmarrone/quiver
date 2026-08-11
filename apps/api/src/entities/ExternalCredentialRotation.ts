import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm'
import { ExternalCredential } from './ExternalCredential'
import { User } from './User'

@Entity('external_credential_rotation')
@Index('IX_external_credential_rotation_cred_at', ['externalCredentialId', 'rotatedAt'])
export class ExternalCredentialRotation {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'int', name: 'external_credential_id' })
  externalCredentialId!: number

  @Column({ type: 'datetime', precision: 3, name: 'rotated_at' })
  rotatedAt!: Date

  @Column({ type: 'int', nullable: true, name: 'rotated_by_user_id' })
  rotatedByUserId!: number | null

  /** Preview after this rotation — never the secret. */
  @Column({ type: 'varchar', length: 32, name: 'password_preview' })
  passwordPreview!: string

  @Column({ type: 'varchar', length: 2000, nullable: true })
  note!: string | null

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @ManyToOne(() => ExternalCredential, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'external_credential_id' })
  externalCredential!: ExternalCredential

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'rotated_by_user_id' })
  rotatedByUser!: User | null
}
