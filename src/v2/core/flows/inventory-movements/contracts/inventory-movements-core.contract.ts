import type { EntityTarget } from 'typeorm';
import type { TransitionRule } from '@/v2/core/engines/approval/approval.engine';
import type { BaseItemEntity } from '@/v2/core/data/items';
import type { BaseStockBalanceEntity } from '../entities/ledger/base-stock-balance.entity';
import type { BaseStockCostLayerEntity } from '../entities/ledger/base-stock-cost-layer.entity';
import type { BaseStockTransactionEntity } from '../entities/ledger/base-stock-transaction.entity';

/** Hợp đồng lõi họ inventory-movements-core: các trường mà mọi module con phải có. */
export interface BaseStockVoucherContract {
  id: string;
  isDeleted: boolean;
  status: string;
}

/** Hành động vòng đời của chứng từ kho: ghi sổ (cộng/trừ tồn) hoặc hủy (đảo lại tồn đã ghi). */
export type StockVoucherAction = 'post' | 'cancel';

export const STOCK_VOUCHER_TRANSITIONS: Record<
  StockVoucherAction,
  TransitionRule
> = {
  post: { from: ['DRAFT'], to: 'POSTED' },
  cancel: { from: ['POSTED'], to: 'CANCELLED' },
};

/** Chiều di chuyển của một dòng: IN làm tăng tồn, OUT làm giảm tồn. */
export type StockDirection = 'IN' | 'OUT';

/**
 * Phương pháp tính giá vốn khi xuất. Khai báo ở cấu hình của từng ledger (module),
 * không đổi theo từng request: đổi phương pháp giữa chừng làm sai số tồn cũ.
 */
export type CostingMethod = 'WEIGHTED_AVG' | 'FIFO';

/** Loại chứng từ kho ghi vào sổ giao dịch. Bút toán đảo thêm hậu tố _CANCEL do core tự ghi. */
export type StockTransactionType = 'RECEIPT' | 'ISSUE' | 'ADJUSTMENT';

/** Ngăn tồn theo hóa đơn: 1 hàng có hóa đơn mua, 0 hàng không có hóa đơn. */
export type StockInvoiceFlag = 0 | 1;

/** Một dòng di chuyển kho đã chuẩn hóa, do module chuyển từ dòng chứng từ của nó. */
export interface StockMoveLine {
  itemCode: string;
  itemName: string;
  unit: string;
  qty: number;
  direction: StockDirection;
  transactionType: StockTransactionType;
  /** IN: giá nhập. OUT: bỏ trống, core tính giá xuất theo costingMethod. */
  unitCost?: number | null;
  /**
   * IN: ngăn nhận hàng, bỏ trống thì vào ngăn đầu của sổ. OUT: chỉ lấy ở ngăn này,
   * bỏ trống thì lấy lần lượt theo `invoiceBuckets` của sổ.
   */
  invoiceFlag?: StockInvoiceFlag;
  /**
   * OUT không khai `invoiceFlag`: thứ tự ngăn lấy hàng riêng của dòng này, thay cho `invoiceBuckets` của sổ.
   * Vẫn kiểm thiếu tồn trên tổng các ngăn trong danh sách.
   */
  bucketOrder?: readonly StockInvoiceFlag[];
}

/** Bảng của một ledger do module sở hữu. Lõi chỉ đọc/ghi qua các entity này, không biết tên bảng. */
export interface StockLedgerTables {
  balance: EntityTarget<BaseStockBalanceEntity>;
  transaction: EntityTarget<BaseStockTransactionEntity>;
  costLayer: EntityTarget<BaseStockCostLayerEntity>;
}

/**
 * Danh mục mã hàng làm nguồn dòng cho bảng tồn kho. Khi khai báo, bảng tồn chỉ liệt kê mã
 * đang dùng trong danh mục (chưa xóa mềm, `isActive`), số dư nối theo mã (mã chưa có phiếu tồn 0).
 */
export interface StockLedgerItemCatalog {
  entity: EntityTarget<BaseItemEntity>;
  /** Thuộc tính nhóm sản phẩm của entity danh mục (nếu có), trả về ở cột `itemGroup`. */
  groupField?: string;
  /** Điều kiện thêm trên danh mục (alias `i`), ví dụ loại các mã không thuộc sổ này. Không nhận input từ client. */
  where?: string;
}

/** Cấu hình một ledger tồn kho: phạm vi tách số liệu, phương pháp giá vốn và bảng của ledger. */
export interface StockLedgerConfig {
  /** Mã phạm vi, ví dụ GARAGE. Tồn của các phạm vi khác nhau không lẫn vào nhau. */
  ledgerScope: string;
  costingMethod: CostingMethod;
  tables: StockLedgerTables;
  /** Các ngăn của sổ theo thứ tự xuất. Không khai báo: một ngăn 0. */
  invoiceBuckets?: readonly StockInvoiceFlag[];
  /** Không khai báo: bảng tồn liệt kê theo bảng số dư như trước. */
  itemCatalog?: StockLedgerItemCatalog;
}
