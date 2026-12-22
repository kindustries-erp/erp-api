import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  type Relation,
} from 'typeorm';
import { CoreAuditedEntity } from '@/v2/core/platform/base/entities/core-audited.entity';
import type { CaseGarage } from './case-garage.entity';

const MONEY = { type: 'numeric', precision: 18, scale: 2 } as const;

/**
 * Dòng xuất hóa đơn của phiếu dịch vụ garage, chỉ dùng khi phiếu bật `separateInvoiceLines`.
 * Khác dòng thực làm (`case_lines_garage`) nhưng tổng có thuế phải bằng tổng phiếu. Không tham gia tính
 * tiền, công nợ, giá vốn. Thay cả bộ bằng xóa mềm (`isDeleted`) rồi thêm mới.
 */
@Entity('case_invoice_lines_garage')
export class CaseInvoiceLineGarage extends CoreAuditedEntity {
  @Index()
  @Column({ type: 'uuid', name: 'case_id' })
  caseId: string;

  @ManyToOne('CaseGarage', { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'case_id' })
  case?: Relation<CaseGarage>;

  @Column({ type: 'int', name: 'line_number', default: 0 })
  lineNumber: number;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({
    type: 'varchar',
    length: 100,
    name: 'product_code',
    nullable: true,
  })
  productCode: string | null;

  @Column({
    type: 'varchar',
    length: 255,
    name: 'product_name',
    nullable: true,
  })
  productName: string | null;

  /** `DV` dịch vụ, `PT` phụ tùng (nhóm khi in báo giá). */
  @Column({
    type: 'varchar',
    length: 50,
    name: 'product_type_code',
    nullable: true,
  })
  productTypeCode: string | null;

  @Column({ type: 'varchar', length: 50, name: 'unit_name', nullable: true })
  unitName: string | null;

  @Column({ type: 'numeric', precision: 18, scale: 4, nullable: true })
  quantity: string | null;

  @Column({ ...MONEY, name: 'unit_price', nullable: true })
  unitPrice: string | null;

  @Column({ ...MONEY, name: 'line_discount_amount', nullable: true })
  lineDiscountAmount: string | null;

  @Column({
    type: 'numeric',
    precision: 5,
    scale: 2,
    name: 'tax_rate',
    nullable: true,
  })
  taxRate: string | null;

  /** Do server tính: SL × đơn giá − chiết khấu. */
  @Column({ ...MONEY, name: 'amount_before_tax', default: 0 })
  amountBeforeTax: string;

  /** Do server tính: trước thuế × (1 + VAT). */
  @Column({ ...MONEY, name: 'amount_with_tax', default: 0 })
  amountWithTax: string;

  /** Dòng thực làm được sao chép sang (trỏ mềm), null khi nhập tay. */
  @Column({ type: 'uuid', name: 'source_line_id', nullable: true })
  sourceLineId: string | null;

  @Column({ type: 'boolean', name: 'is_deleted', default: false })
  isDeleted: boolean;

  @Column({ type: 'uuid', name: 'created_by', nullable: true })
  createdBy: string | null;

  @Column({ type: 'uuid', name: 'updated_by', nullable: true })
  updatedBy: string | null;
}
