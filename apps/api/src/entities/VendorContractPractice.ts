import { Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm'
import { Org } from './Org'
import { VendorContract } from './VendorContract'

@Entity('vendor_contract_practice')
export class VendorContractPractice {
  @PrimaryColumn({ type: 'int', name: 'vendor_contract_id' })
  vendorContractId!: number

  @PrimaryColumn({ type: 'int', name: 'practice_org_id' })
  practiceOrgId!: number

  @ManyToOne(() => VendorContract, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'vendor_contract_id' })
  vendorContract!: VendorContract

  @ManyToOne(() => Org, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'practice_org_id' })
  practiceOrg!: Org
}
