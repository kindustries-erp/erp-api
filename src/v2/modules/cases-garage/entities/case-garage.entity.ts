import { Column, Entity, Index, OneToMany, type Relation } from 'typeorm';
import { BaseCaseEntity } from '@/v2/core/data/cases';
import {
  CaseOrigin,
  CaseStatus,
  DEFAULT_CASE_ACCOUNT_KEY,
} from './case-garage.enums';
import type { CaseQuoteDetail } from './case-quote-detail.type';
import type { CaseLineGarage } from './case-line-garage.entity';

/**
 * Vụ việc (phiếu dịch vụ) garage v2: một dòng cho mỗi xe vào xưởng. Kế thừa `BaseCaseEntity` (cases-core).
 * Tên property là camelCase tiếng Anh; cột DB là snake_case tương ứng (từ điển trong `kgara-case.field-map`).
 * Xe `KGARA_SYNC` dùng cùng `id` với `kgara_cases.id`. Mọi field (trừ định danh/nguồn và tiền suy ra từ công nợ)
 * sửa được ở v2: giá trị sửa nằm ở cột hiệu lực + `overrides`, giá trị KGara nằm ở `sourceSnapshot`.
 */
@Entity('cases_garage')
@Index('UQ_cases_garage_external_id', ['externalId'], {
  unique: true,
  where: '"external_id" IS NOT NULL',
})
@Index('UQ_cases_garage_case_code_active', ['accountKey', 'caseCode'], {
  unique: true,
  where: '"is_deleted" = false AND "external_deleted_at" IS NULL',
})
@Index('IDX_cases_garage_branch_tracked', ['branchId', 'workshopTrackedAt'], {
  where: '"workshop_tracked_at" IS NOT NULL',
})
export class CaseGarage extends BaseCaseEntity<CaseStatus> {
  // ── Định danh và nguồn ────────────────────────────────────────────────────
  @Index()
  @Column({ type: 'varchar', length: 20, default: CaseOrigin.NATIVE })
  origin: CaseOrigin;

  /** HdPhieuDichVuID của KGara; null với xe nhập tay. */
  @Column({ type: 'varchar', length: 100, name: 'external_id', nullable: true })
  externalId: string | null;

  // ── Nguồn KGara (chỉ dùng khi đồng bộ; lọc chi nhánh dùng `branchId` ERP) ──
  /** Đơn vị KGara (DonViID) của phiếu sync; null với xe nhập tay. GR/GN dùng chung UUID nên không dùng để lọc. */
  @Index()
  @Column({
    type: 'varchar',
    length: 100,
    name: 'branch_external_id',
    nullable: true,
  })
  branchExternalId: string | null;

  @Column({
    type: 'varchar',
    length: 50,
    name: 'account_key',
    default: DEFAULT_CASE_ACCOUNT_KEY,
  })
  accountKey: string;

  // ── Xe ────────────────────────────────────────────────────────────────────
  @Column({
    type: 'varchar',
    length: 50,
    name: 'license_plate',
    nullable: true,
  })
  licensePlate: string | null;

  /** Số khung (VIN). */
  @Index()
  @Column({
    type: 'varchar',
    length: 100,
    name: 'chassis_number',
    nullable: true,
  })
  chassisNumber: string | null;

  @Index()
  @Column({
    type: 'varchar',
    length: 100,
    name: 'vehicle_brand_code',
    nullable: true,
  })
  vehicleBrandCode: string | null;

  @Column({
    type: 'varchar',
    length: 255,
    name: 'vehicle_brand_name',
    nullable: true,
  })
  vehicleBrandName: string | null;

  @Column({
    type: 'varchar',
    length: 100,
    name: 'vehicle_model_code',
    nullable: true,
  })
  vehicleModelCode: string | null;

  @Column({
    type: 'varchar',
    length: 255,
    name: 'vehicle_model_name',
    nullable: true,
  })
  vehicleModelName: string | null;

  @Column({ type: 'smallint', name: 'manufacture_year', nullable: true })
  manufactureYear: number | null;

  /** Khách garage (`garage_customers`). Phiếu KGara và phiếu cũ để trống. */
  @Column({ type: 'uuid', name: 'customer_id', nullable: true })
  customerId: string | null;

  /** SĐT khách dạng `84` + 9 số; bắt buộc với phiếu tạo trên ERP. */
  @Column({
    type: 'varchar',
    length: 30,
    name: 'customer_phone',
    nullable: true,
  })
  customerPhone: string | null;

  /** Tên khách in trên phiếu KGara (V1 `ten_khach_hang`), có thể khác `customerName` (danh mục). */
  @Column({
    type: 'varchar',
    length: 255,
    name: 'voucher_customer_name',
    nullable: true,
  })
  voucherCustomerName: string | null;

  /** CCCD khách hàng (xuất hóa đơn). */
  @Column({
    type: 'varchar',
    length: 30,
    name: 'customer_identity_number',
    nullable: true,
  })
  customerIdentityNumber: string | null;

  /** MST công ty bảo hiểm (xuất hóa đơn). */
  @Column({
    type: 'varchar',
    length: 50,
    name: 'insurer_tax_code',
    nullable: true,
  })
  insurerTaxCode: string | null;

  /** Địa chỉ công ty bảo hiểm (xuất hóa đơn). */
  @Column({
    type: 'text',
    name: 'insurer_address',
    nullable: true,
  })
  insurerAddress: string | null;

  /** Nguồn khách theo KGara (V1 `kgara_classification`), chỉ đọc. */
  @Column({
    type: 'varchar',
    length: 100,
    name: 'customer_source_name',
    nullable: true,
  })
  customerSourceName: string | null;

  @Column({
    type: 'varchar',
    length: 50,
    name: 'customer_source_code',
    nullable: true,
  })
  customerSourceCode: string | null;

  /** Mã số gốc của KGara (0 tiếp nhận, 1 báo giá, 2 đang làm, 3 hoàn thành, 9 hủy). */
  @Column({ type: 'int', name: 'kgara_status_code', nullable: true })
  kgaraStatusCode: number | null;

  @Column({ type: 'varchar', length: 100, name: 'status_name', nullable: true })
  statusName: string | null;

  // ── Tiền và đầu phiếu báo giá (chiếu từ KGara) ────────────────────────────
  /** Thuế GTGT của phiếu. */
  @Column({
    type: 'numeric',
    precision: 18,
    scale: 2,
    name: 'vat_amount',
    nullable: true,
  })
  vatAmount: string | null;

  /** Phần khách hàng phải trả. */
  @Column({
    type: 'numeric',
    precision: 18,
    scale: 2,
    name: 'customer_receivable_amount',
    nullable: true,
  })
  customerReceivableAmount: string | null;

  /** Phần bảo hiểm phải trả. */
  @Column({
    type: 'numeric',
    precision: 18,
    scale: 2,
    name: 'insurer_receivable_amount',
    nullable: true,
  })
  insurerReceivableAmount: string | null;

  /** Hoa hồng chung (KGara `TienFeedback`), đã cộng vào chi phí và trừ khỏi lãi. */
  @Column({
    type: 'numeric',
    precision: 18,
    scale: 2,
    name: 'kgara_commission_amount',
    default: 0,
  })
  kgaraCommissionAmount: string;

  @Column({ type: 'jsonb', name: 'quote_detail', nullable: true })
  quoteDetail: CaseQuoteDetail | null;

  /**
   * Ghi chú sửa chữa khi hoàn thành: in ở báo giá sửa chữa (PDF, Excel) và nhắc lại khi tạo phiếu mới
   * cùng biển. Trường V2 sở hữu, KGara không có nên sync không ghi đè.
   */
  @Column({ type: 'text', name: 'completion_note', nullable: true })
  completionNote: string | null;

  /**
   * Chế độ "Xuất hóa đơn theo hạng mục riêng": phiếu có thêm bộ dòng hóa đơn
   * (`case_invoice_lines_garage`) khác dòng thực làm, tổng có thuế phải bằng tổng phiếu. Trường V2 sở hữu.
   */
  @Column({ type: 'boolean', name: 'separate_invoice_lines', default: false })
  separateInvoiceLines: boolean;

  /** Mã cảnh báo dữ liệu do quy tắc tính của V2 ghi. */
  @Column({ type: 'jsonb', name: 'data_warnings', default: () => "'[]'" })
  dataWarnings: string[];

  // ── Quy tắc báo cáo ───────────────────────────────────────────────────────
  /** User chủ động chọn "Chưa phân loại": sync không tự gán lại. */
  @Column({
    type: 'boolean',
    name: 'classification_manually_cleared',
    default: false,
  })
  classificationManuallyCleared: boolean;

  @Column({ type: 'boolean', name: 'exclude_from_reports', default: false })
  excludeFromReports: boolean;

  @Column({ type: 'boolean', name: 'exclude_from_debt', default: false })
  excludeFromDebt: boolean;

  // ── Xóa phía KGara (chỉ xe sync) ──────────────────────────────────────────
  @Index()
  @Column({ type: 'timestamptz', name: 'external_deleted_at', nullable: true })
  externalDeletedAt: Date | null;

  // ── Nhóm tiến độ riêng garage ─────────────────────────────────────────────
  @Column({
    type: 'varchar',
    length: 100,
    name: 'advisor_code',
    nullable: true,
  })
  advisorCode: string | null;

  @Column({
    type: 'varchar',
    length: 255,
    name: 'advisor_name',
    nullable: true,
  })
  advisorName: string | null;

  // ── Bảng tiến độ xưởng ────────────────────────────────────────────────────
  /** Thời điểm nhân viên xưởng đưa xe vào bảng tiến độ; NULL là không có trên bảng. */
  @Column({ type: 'timestamptz', name: 'workshop_tracked_at', nullable: true })
  workshopTrackedAt: Date | null;

  /** Người đưa xe vào bảng (`users.id`, trỏ mềm, không FK). */
  @Column({ type: 'uuid', name: 'workshop_tracked_by', nullable: true })
  workshopTrackedBy: string | null;

  // ── Override v2 trên dữ liệu sync ─────────────────────────────────────────
  /** Giá trị mới nhất sync từ v1 (khóa camelCase). */
  @Column({ type: 'jsonb', name: 'source_snapshot', default: () => "'{}'" })
  sourceSnapshot: Record<string, unknown>;

  /** Tập field đã sửa ở v2 (khóa camelCase → true). */
  @Column({ type: 'jsonb', name: 'overrides', default: () => "'{}'" })
  overrides: Record<string, true>;

  @OneToMany('CaseLineGarage', (line: any) => line.case)
  services?: Relation<CaseLineGarage[]>;
}
