import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm'

@Entity('consent_approval')
export class ConsentApproval {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'int', name: 'consent_document_id' })
  consentDocumentId!: number

  @Column({ type: 'char', length: 64, name: 'content_hash' })
  contentHash!: string

  @Column({ type: 'int', name: 'approver_user_id' })
  approverUserId!: number

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date
}
