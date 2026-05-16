import { Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm'
import { AuthDomain } from './AuthDomain'
import { Org } from './Org'

@Entity('auth_domain_org_membership')
export class AuthDomainOrgMembership {
  @PrimaryColumn({ type: 'int', name: 'auth_domain_id' })
  authDomainId!: number

  @PrimaryColumn({ type: 'int', name: 'org_id' })
  orgId!: number

  @Column({ type: 'boolean', default: false, name: 'is_owner' })
  isOwner!: boolean

  @Column({ type: 'boolean', default: false, name: 'jit_enabled' })
  jitEnabled!: boolean

  @Column({ type: 'boolean', default: false, name: 'is_primary_for_jit' })
  isPrimaryForJit!: boolean

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @ManyToOne(() => AuthDomain, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'auth_domain_id' })
  authDomain!: AuthDomain

  @ManyToOne(() => Org, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'org_id' })
  org!: Org
}
