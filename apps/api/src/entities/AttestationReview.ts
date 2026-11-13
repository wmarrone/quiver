import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm'

@Entity('attestation_review')
export class AttestationReview {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'varchar', length: 24 })
  slug!: string

  @Column({ type: 'int', name: 'workflow_response_id' })
  workflowResponseId!: number

  @Column({ type: 'varchar', length: 64, name: 'question_id' })
  questionId!: string

  @Column({ type: 'varchar', length: 64, name: 'document_key', nullable: true })
  documentKey!: string | null

  @Column({
    type: 'varchar',
    length: 64,
    name: 'document_key_scope',
    generatedType: 'STORED',
    asExpression: "IFNULL(`document_key`, '')",
    insert: false,
    update: false,
  })
  documentKeyScope!: string

  @Column({ type: 'varchar', length: 32 })
  reason!: 'verify_authority' | 'obtain_at_visit' | 'age_unknown'

  @Column({ type: 'varchar', length: 16 })
  status!: 'open' | 'verified' | 'not_verified'

  @Column({ type: 'int', name: 'resolved_by_user_id', nullable: true })
  resolvedByUserId!: number | null

  @Column({ type: 'datetime', precision: 3, name: 'resolved_at', nullable: true })
  resolvedAt!: Date | null

  @Column({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date
}
