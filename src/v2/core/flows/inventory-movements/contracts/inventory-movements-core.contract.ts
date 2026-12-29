import type { EntityManager, EntityTarget } from 'typeorm';
import type { TransitionRule } from '@/v2/core/engines/approval/approval.engine';
import type { BaseItemEntity } from '@/v2/core/data/items';
import type { BaseStockBalanceEntity } from '../entities/ledger/base-stock-balance.entity';
import type { BaseStockCostLayerEntity } from '../entities/ledger/base-stock-cost-layer.entity';
import type { BaseStockTransactionEntity } from '../entities/ledger/base-stock-transaction.entity';
import type { BaseStockWarehouseBalanceEntity } from '../entities/ledger/base-stock-warehouse-balance.entity';

/** Hợp đồng lõi họ inventory-movements-core: các trường mà mọi module con phải có. */
export interface BaseStockVoucherContract {
  id: string;
  isDeleted: boolean;
  status: string;
}

/**
 * Hành động vòng đời của chứng từ kho: ghi sổ (cộng/trừ tồn), hủy (đảo lại tồn đã ghi),
 * gửi hàng đi (chỉ phiếu điều chuyển khác chi nhánh, sau đó `post` là xác nhận đã nhận).
 */
export type StockVoucherAction = 'post' | 'cancel' | 'send';

export type StockVoucherTransitions = Partial<
  Record<StockVoucherAction, TransitionRule>
>;

export const STOCK_VOUCHER_TRANSITIONS: StockVoucherTransitions = {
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

/**
 * Loại chứng từ kho ghi vào sổ giao dịch. Bút toán đảo thêm hậu tố _CANCEL do core tự ghi.
 * `TRANSFER`: chuyển giữa hai kho cùng chi nhánh, chỉ đổi số lượng theo kho. `TRANSFER_BRANCH`: chuyển
 * giữa hai chi nhánh, giá trị tồn rời chi nhánh gửi sang chi nhánh nhận.
 */
export type StockTransactionType =
  | 'RECEIPT'
  | 'ISSUE'
  | 'ADJUSTMENT'
  | 'TRANSFER'
  | 'TRANSFER_BRANCH';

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
  /** Kho nhận (IN) hoặc kho duy nhất được lấy (OUT). Bỏ trống thì theo kho mặc định của sổ. */
  warehouseId?: string | null;
  /** OUT không khai `warehouseId`: thứ tự kho lấy hàng riêng của dòng này, thay cho `picking` của sổ. */
  warehouseOrder?: readonly string[];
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

/**
 * Sổ theo dõi tồn theo từng kho trong chi nhánh. Module sở hữu danh mục kho nên tự trả kho mặc định;
 * lõi chỉ biết id kho. Sổ không khai báo thì chỉ có tồn theo chi nhánh.
 */
export interface StockLedgerWarehouses {
  balance: EntityTarget<BaseStockWarehouseBalanceEntity>;
  /** Danh mục kho: bảng có cột `id` và `branch_id`, để lấy giá vốn chi nhánh khi xem tồn một kho. */
  catalog: EntityTarget<{ id: string; branchId: string }>;
  /** Kho nhận hàng khi dòng nhập không khai kho. */
  receiving(manager: EntityManager, branchId: string | null): Promise<string>;
  /** Các kho được lấy hàng khi dòng xuất không khai kho, theo thứ tự lấy. */
  picking(
    manager: EntityManager,
    branchId: string | null,
  ): Promise<readonly string[]>;
  /** Kho nhận lại hàng khi đảo phiếu xuất: kho gốc nếu còn dùng, không thì kho nhận mặc định của chi nhánh. */
  returning(
    manager: EntityManager,
    branchId: string | null,
    warehouseId: string,
  ): Promise<string>;
}

/** Cấu hình một ledger tồn kho: phạm vi tách số liệu, phương pháp giá vốn và bảng của ledger. */
export interface StockLedgerConfig {
  /** Mã phạm vi, ví dụ GARAGE. Tồn của các phạm vi khác nhau không lẫn vào nhau. */
  ledgerScope: string;
  costingMethod: CostingMethod;
  tables: StockLedgerTables;
  warehouses?: StockLedgerWarehouses;
  /** Các ngăn của sổ theo thứ tự xuất. Không khai báo: một ngăn 0. */
  invoiceBuckets?: readonly StockInvoiceFlag[];
  /** Không khai báo: bảng tồn liệt kê theo bảng số dư như trước. */
  itemCatalog?: StockLedgerItemCatalog;
}
