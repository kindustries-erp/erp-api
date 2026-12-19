import { Entity, JoinColumn, ManyToOne } from 'typeorm';
import { BaseChartOfAccountEntity } from '@/v2/core/data/chart-of-accounts';

/** Danh mục tài khoản V2. Cùng `id` với bản soi `erp_chart_of_accounts` mà V1 đang đọc. */
@Entity('chart_of_accounts_management')
export class ChartOfAccount extends BaseChartOfAccountEntity {
  @ManyToOne(() => ChartOfAccount, { nullable: true })
  @JoinColumn({ name: 'parent_id' })
  parent?: ChartOfAccount | null;
}
