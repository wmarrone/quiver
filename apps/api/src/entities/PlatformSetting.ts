import { Column, CreateDateColumn, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm'

@Entity('platform_setting')
export class PlatformSetting {
  @PrimaryColumn({ type: 'varchar', length: 64, name: 'setting_key' })
  settingKey!: string

  /**
   * Driver JSON. Scalar keys stay string | number | boolean. Json keys are
   * `unknown` until `safeParse`. Do not treat this column as already validated.
   */
  @Column({ type: 'json', name: 'value_json' })
  valueJson!: unknown

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date
}
