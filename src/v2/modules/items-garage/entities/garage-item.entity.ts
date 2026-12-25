import { Column, Entity, Index } from 'typeorm';
import { BaseItemEntity } from '@/v2/core/data/items';

/** Dữ liệu gốc lưu kèm khi nạp danh mục từ file (chỉ chứa trường có giá trị). */
export interface GarageItemRawData {
  /** Mã của các dòng trùng hoàn toàn đã gộp vào mã này (nguồn: ExtendData.mergedMaSo). */
  mergedCodes?: string[];
  /** Giá nhập (nguồn: GiaNhap). */
  purchasePrice?: number;
  /** Giá bán 1 (nguồn: GiaBan1). */
  salePrice?: number;
  /** Hãng xe (nguồn: TenHangXe). */
  vehicleBrand?: string;
  /** Ghi chú (nguồn: GhiChu). */
  note?: string;
}

/**
 * Danh mục mã hàng của garage. Mã duy nhất trong các dòng chưa xóa mềm.
 * Loại hàng (`itemType`) theo tiền tố mã: VF, PT, VT, DV, CK, CCDC, HC.
 * Nhóm sản phẩm (`itemGroup`) là mã nhóm nghiệp vụ, vd DV-SCC, DV-S, GCN-TN, VT-PT, VTTH-SCC.
 */
@Entity('items_garage')
@Index('UQ_items_garage_item_code', ['itemCode'], {
  unique: true,
  where: '"is_deleted" = false',
})
@Index('IDX_items_garage_name_normalized', ['nameNormalized'])
@Index('IDX_items_garage_item_group', ['itemGroup'])
export class GarageItem extends BaseItemEntity {
  @Column({
    type: 'varchar',
    length: 32,
    name: 'item_group',
    nullable: true,
  })
  itemGroup?: string | null;

  /** Đơn giá bán; điền sẵn vào đơn giá dòng báo giá khi chọn mã. Null là chưa có giá. */
  @Column({
    type: 'numeric',
    precision: 18,
    scale: 2,
    name: 'unit_price',
    nullable: true,
  })
  unitPrice?: string | null;

  /** Giá mua (giá nhập); điền sẵn giá vốn dòng báo giá khi chọn mã. Null là chưa có giá. */
  @Column({
    type: 'numeric',
    precision: 18,
    scale: 2,
    name: 'purchase_price',
    nullable: true,
  })
  purchasePrice?: string | null;

  /** Dịch vụ gia công ngoài (GCN); chọn mã vào phiếu thì dòng tự đánh dấu GCN. Chỉ loại `DV`. */
  @Column({ type: 'boolean', name: 'is_outsourced', default: false })
  isOutsourced: boolean;

  /** Món chỉ có trên hóa đơn (hóa đơn ghi thay cho hàng khác): theo dõi ở kho hóa đơn, không vào kho thật. */
  @Column({ type: 'boolean', name: 'is_invoice_only', default: false })
  isInvoiceOnly: boolean;

  @Column({ type: 'jsonb', name: 'raw_data', nullable: true })
  rawData?: GarageItemRawData | null;

  /** Ghi đè tài khoản hàng tồn kho của nhóm. Null là theo nhóm hàng. */
  @Column({ type: 'uuid', name: 'inventory_account_id', nullable: true })
  inventoryAccountId?: string | null;

  /** Ghi đè tài khoản doanh thu của nhóm. Null là theo nhóm hàng. */
  @Column({ type: 'uuid', name: 'revenue_account_id', nullable: true })
  revenueAccountId?: string | null;

  /** Ghi đè tài khoản giá vốn của nhóm. Null là theo nhóm hàng. */
  @Column({ type: 'uuid', name: 'cogs_account_id', nullable: true })
  cogsAccountId?: string | null;
}
