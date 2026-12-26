import { Column, CreateDateColumn, Entity } from 'typeorm';
import { CoreBaseEntity } from '@/v2/core/platform/base/entities/core-base.entity';
import type { AssetEventType } from '../fixed-assets.constants';

/** Lịch sử của thẻ, chỉ thêm. */
@Entity('fixed_asset_events_finance')
export class FixedAssetEvent extends CoreBaseEntity {
  @Column({ name: 'asset_id', type: 'uuid' })
  assetId: string;

  @Column({ name: 'event_type', type: 'varchar', length: 32 })
  eventType: AssetEventType;

  @Column({ name: 'event_date', type: 'date' })
  eventDate: string;

  @Column({ name: 'note', type: 'text', nullable: true })
  note: string | null;

  @Column({ name: 'actor_id', type: 'uuid', nullable: true })
  actorId: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
