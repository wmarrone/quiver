import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm'
import type { ConsentType } from '@quiver/types'

@Entity('consent_document_version')
export class ConsentDocumentVersion {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'int', name: 'consent_document_id' })
  consentDocumentId!: number

  @Column({ type: 'int', name: 'version_number' })
  versionNumber!: number

  @Column({ type: 'varchar', length: 64, name: 'document_key' })
  documentKey!: string

  @Column({ type: 'varchar', length: 32, name: 'consent_type' })
  consentType!: ConsentType

  @Column({ type: 'varchar', length: 200 })
  title!: string

  @Column({ type: 'varchar', length: 2000 })
  summary!: string

  @Column({ type: 'mediumtext' })
  body!: string

  @Column({ type: 'char', length: 64, name: 'content_hash' })
  contentHash!: string

  @Column({ type: 'int', name: 'approval_id', nullable: true })
  approvalId!: number | null

  @Column({ type: 'int', name: 'author_user_id' })
  authorUserId!: number

  @Column({ type: 'datetime', precision: 3, name: 'published_at' })
  publishedAt!: Date
}
