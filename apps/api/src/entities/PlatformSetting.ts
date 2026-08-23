import { Column, CreateDateColumn, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm'

@Entity('platform_setting')
export class PlatformSetting {
  @PrimaryColumn({ type: 'varchar', length: 64, name: 'setting_key' })
  settingKey!: string

  /** Plaintext JSON value; typed per key by the Zod schema at the API edge. */
  @Column({ type: 'json', name: 'value_json' })
  valueJson!: string | number | boolean

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date
}
