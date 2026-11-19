import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm'
import { MarketingSupportListGuestDownload } from './MarketingSupportListGuestDownload'
import { MarketingSupportListRun } from './MarketingSupportListRun'

/** One included run on a guest download. Both foreign keys are RESTRICT. */
@Entity('marketing_support_list_guest_download_run')
@Index('UQ_mslgdr_download_run', ['downloadId', 'runId'], { unique: true })
@Index('IX_mslgdr_run', ['runId'])
export class MarketingSupportListGuestDownloadRun {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'int', name: 'download_id' })
  downloadId!: number

  @Column({ type: 'int', name: 'run_id' })
  runId!: number

  @ManyToOne(() => MarketingSupportListGuestDownload, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'download_id' })
  download!: MarketingSupportListGuestDownload

  @ManyToOne(() => MarketingSupportListRun, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'run_id' })
  run!: MarketingSupportListRun
}
