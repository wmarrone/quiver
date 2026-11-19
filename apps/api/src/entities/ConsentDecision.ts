import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm'

@Entity('consent_decision')
export class ConsentDecision {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'int', name: 'workflow_response_id' })
  workflowResponseId!: number

  @Column({ type: 'varchar', length: 64, name: 'question_id' })
  questionId!: string

  @Column({ type: 'int', name: 'consent_document_version_id' })
  consentDocumentVersionId!: number

  @Column({ type: 'char', length: 64, name: 'content_hash' })
  contentHash!: string

  @Column({ type: 'varchar', length: 16 })
  decision!: 'agree' | 'decline'

  @Column({ type: 'boolean' })
  withdrawable!: boolean

  @Column({ type: 'varchar', length: 64, nullable: true })
  ip!: string | null

  @Column({ type: 'varchar', length: 512, name: 'user_agent', nullable: true })
  userAgent!: string | null

  @Column({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date
}
