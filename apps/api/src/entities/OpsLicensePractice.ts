import { Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm'
import { OpsLicense } from './OpsLicense'
import { Org } from './Org'

@Entity('ops_license_practice')
export class OpsLicensePractice {
  @PrimaryColumn({ type: 'int', name: 'ops_license_id' })
  opsLicenseId!: number

  @PrimaryColumn({ type: 'int', name: 'practice_org_id' })
  practiceOrgId!: number

  @ManyToOne(() => OpsLicense, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'ops_license_id' })
  opsLicense!: OpsLicense

  @ManyToOne(() => Org, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'practice_org_id' })
  practiceOrg!: Org
}
