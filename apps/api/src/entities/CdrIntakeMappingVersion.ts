import {
  BeforeInsert,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm'
import {
  generateSlug,
  type IntakeConceptMappingRule,
  type IntakeConsentMappingRule,
  type IntakeDssi11Mapping,
  type IntakeHeaderRoles,
  type IntakeSectionVerification,
  type SunoFormDetails,
} from '@quiver/types'
import { CdrIntakeFormAssignment } from './CdrIntakeFormAssignment'
import { Org } from './Org'
import { User } from './User'

/**
 * Append-only, immutable Suno-to-Arrow-Care intake mapping revision (QVR-221).
 */
@Entity('cdr_intake_mapping_version')
@Index('UQ_cdr_intake_mapping_version_slug', ['slug'], { unique: true })
@Index('UQ_cdr_intake_mapping_version_assign_ver', ['assignmentId', 'versionNumber'], {
  unique: true,
})
@Index('IX_cdr_intake_mapping_version_org', ['orgId'])
export class CdrIntakeMappingVersion {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'bigint', name: 'assignment_id' })
  assignmentId!: string

  @Column({ type: 'int', name: 'org_id' })
  orgId!: number

  @Column({ type: 'int', unsigned: true, name: 'version_number' })
  versionNumber!: number

  @Column({ type: 'varchar', length: 120, name: 'definition_slug' })
  definitionSlug!: string

  @Column({ type: 'int', unsigned: true, name: 'definition_version' })
  definitionVersion!: number

  @Column({ type: 'char', length: 64, name: 'source_schema_fingerprint' })
  sourceSchemaFingerprint!: string

  @Column({ type: 'json', name: 'source_schema_json' })
  sourceSchemaJson!: SunoFormDetails

  @Column({ type: 'json', name: 'header_roles_json' })
  headerRolesJson!: IntakeHeaderRoles

  @Column({ type: 'json', name: 'concept_mappings_json' })
  conceptMappingsJson!: IntakeConceptMappingRule[]

  @Column({ type: 'json', name: 'consent_mappings_json' })
  consentMappingsJson!: IntakeConsentMappingRule[]

  @Column({ type: 'json', name: 'section_verification_json' })
  sectionVerificationJson!: IntakeSectionVerification

  @Column({ type: 'json', nullable: true, name: 'dssi11_mapping_json' })
  dssi11MappingJson!: IntakeDssi11Mapping | null

  @Column({ type: 'int', nullable: true, name: 'created_by_user_id' })
  createdByUserId!: number | null

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @ManyToOne(() => CdrIntakeFormAssignment, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'assignment_id' })
  assignment!: CdrIntakeFormAssignment

  @ManyToOne(() => Org, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'org_id' })
  org!: Org

  @ManyToOne(() => User, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'created_by_user_id' })
  createdByUser!: User | null

  @BeforeInsert()
  setSlugIfEmpty(): void {
    if (!this.slug) {
      this.slug = generateSlug()
    }
  }
}
