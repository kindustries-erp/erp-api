import { Column, Entity } from 'typeorm';
import { BaseCompanyProfileEntity } from '@/v2/core/data/company-profile';
import type { AccountingRegime } from '../constants/accounting-regime.constants';

/**
 * Hồ sơ công ty (V2). Bảng `company_profile_management`, tách khỏi bảng legacy
 * `company_profile` (giữ các cột `gdt_portal_*` cho đồng bộ hóa đơn thuế).
 */
@Entity({ name: 'company_profile_management' })
export class CompanyProfileManagement extends BaseCompanyProfileEntity {
  /** Chế độ kế toán: `TT133` (mặc định) hoặc `TT200`. CHECK ở DB. */
  @Column({
    name: 'accounting_regime',
    type: 'varchar',
    length: 10,
    default: 'TT133',
  })
  accountingRegime: AccountingRegime;

  /** TK treo hàng mua đã nhập kho chờ hóa đơn; trống thì dùng 335. */
  @Column({ name: 'purchase_accrual_account_id', type: 'uuid', nullable: true })
  purchaseAccrualAccountId: string | null;

  /** TK treo doanh thu chờ xuất hóa đơn; trống thì dùng 3387. */
  @Column({ name: 'sale_accrual_account_id', type: 'uuid', nullable: true })
  saleAccrualAccountId: string | null;
}
