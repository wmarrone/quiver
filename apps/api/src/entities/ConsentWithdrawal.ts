import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm'

@Entity('consent_withdrawal')
export class ConsentWithdrawal {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'int', name: 'consent_decision_id' })
  consentDecisionId!: number

  @Column({ type: 'int', name: 'actor_user_id' })
  actorUserId!: number

  @Column({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date
}
