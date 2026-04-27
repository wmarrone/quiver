import { Column, Entity, Index, PrimaryColumn } from 'typeorm'

/**
 * Backing table for `express-session` (server-side store), cookie name `quiver.sid`.
 * @see docs/identity-and-auth-architecture.md §5.6
 */
@Entity('express_session')
@Index('IX_express_session_expires', ['expiresAt'])
export class ExpressSession {
  @PrimaryColumn({ type: 'varchar', length: 128 })
  sid!: string

  @Column({ type: 'longtext', name: 'data' })
  data!: string

  @Column({ type: 'datetime', precision: 3, name: 'expires_at' })
  expiresAt!: Date
}
