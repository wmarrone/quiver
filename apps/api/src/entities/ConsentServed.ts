import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm'

@Entity('consent_served')
export class ConsentServed {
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

  @Column({ type: 'datetime', precision: 3, name: 'served_at' })
  servedAt!: Date
}
