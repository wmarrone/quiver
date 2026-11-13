import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm'

@Entity('questionnaire_attestation')
export class QuestionnaireAttestation {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'varchar', length: 24 })
  slug!: string

  @Column({ type: 'int', name: 'workflow_response_id' })
  workflowResponseId!: number

  @Column({ type: 'varchar', length: 64, name: 'question_id' })
  questionId!: string

  @Column({ type: 'varchar', length: 16 })
  kind!: 'signature' | 'ack'

  @Column({ type: 'varchar', length: 200, name: 'typed_name', nullable: true })
  typedName!: string | null

  @Column({ type: 'boolean', name: 'name_edited' })
  nameEdited!: boolean

  @Column({ type: 'boolean', name: 'is_proxy' })
  isProxy!: boolean

  @Column({ type: 'varchar', length: 40, name: 'proxy_relationship', nullable: true })
  proxyRelationship!: string | null

  @Column({ type: 'varchar', length: 40, name: 'proxy_authority', nullable: true })
  proxyAuthority!: string | null

  @Column({ type: 'varchar', length: 4000, name: 'proxy_authority_description', nullable: true })
  proxyAuthorityDescription!: string | null

  @Column({ type: 'datetime', precision: 3, name: 'attested_at' })
  attestedAt!: Date

  // `utc` keeps the calendar date. Local formatting shifts it back one day.
  @Column({ type: 'date', name: 'age_reference_date', nullable: true, utc: true })
  ageReferenceDate!: string | null

  @Column({ type: 'int', name: 'definition_version' })
  definitionVersion!: number

  @Column({ type: 'json', name: 'consent_versions' })
  consentVersions!: { documentKey: string; versionId: number; contentHash: string }[]

  @Column({ type: 'char', length: 64, name: 'answers_hash' })
  answersHash!: string

  @Column({ type: 'char', length: 64, name: 'signer_hash' })
  signerHash!: string

  @Column({ type: 'varchar', length: 16, name: 'statement_version' })
  statementVersion!: string

  @Column({ type: 'varchar', length: 16, name: 'delivery_app', nullable: true })
  deliveryApp!: string | null

  @Column({ type: 'boolean', name: 'is_kiosk' })
  isKiosk!: boolean

  @Column({ type: 'varchar', length: 64, nullable: true })
  ip!: string | null

  @Column({ type: 'varchar', length: 32, name: 'device_class' })
  deviceClass!: string

  @Column({ type: 'varchar', length: 512, name: 'user_agent', nullable: true })
  userAgent!: string | null

  @Column({ type: 'int', name: 'guest_grant_id' })
  guestGrantId!: number

  @Column({ type: 'varchar', length: 32, name: 'verification_method' })
  verificationMethod!: string

  @Column({ type: 'datetime', precision: 3, name: 'verified_at', nullable: true })
  verifiedAt!: Date | null
}
