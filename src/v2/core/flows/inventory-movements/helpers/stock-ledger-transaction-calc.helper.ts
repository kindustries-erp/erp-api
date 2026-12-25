import type { DataSource } from 'typeorm';
import type { StockTransactionItemDto } from '../dto/stock-ledger-response.dto';
import { roundTo, toNumber } from './decimal.helper';

export interface RawStockTransactionRow {
  id: string;
  transactionDate: Date;
  transactionType: string;
  documentType: string;
  documentId: string;
  warehouseId?: string | null;
  qtyIn: string | number;
  qtyOut: string | number;
  unitCost: string | number;
  createdAt?: Date;
}

interface FifoLayer {
  qty: number;
  unitCost: number;
}

/**
 * Tính toán số dư tồn lũy kế và giá vốn (Bình quân gia quyền hoặc FIFO)
 * trên chuỗi giao dịch được sắp xếp theo thời gian tăng dần (chronological ASC).
 */
export function calculateRunningStockTransactions(
  rows: RawStockTransactionRow[],
  costingMethod: 'WEIGHTED_AVG' | 'FIFO' = 'WEIGHTED_AVG',
): StockTransactionItemDto[] {
  if (costingMethod === 'FIFO') {
    return calculateFifo(rows);
  }
  return calculateWeightedAvg(rows);
}

function calculateWeightedAvg(
  rows: RawStockTransactionRow[],
): StockTransactionItemDto[] {
  let runningQty = 0;
  let runningValue = 0;

  return rows.map((r) => {
    const qtyIn = toNumber(r.qtyIn);
    const qtyOut = toNumber(r.qtyOut);
    const recordedCost = toNumber(r.unitCost);

    let unitCost = recordedCost;
    let totalAmount = 0;

    if (qtyIn > 0) {
      totalAmount = roundTo(qtyIn * recordedCost, 2);
      runningQty = roundTo(runningQty + qtyIn, 3);
      runningValue = roundTo(runningValue + totalAmount, 2);
      unitCost = recordedCost;
    } else if (qtyOut > 0) {
      unitCost = recordedCost;
      totalAmount = roundTo(qtyOut * unitCost, 2);
      runningQty = roundTo(runningQty - qtyOut, 3);
      runningValue = Math.max(0, roundTo(runningValue - totalAmount, 2));
    }

    return {
      id: r.id,
      transactionDate: r.transactionDate,
      transactionType: r.transactionType,
      documentType: r.documentType,
      documentId: r.documentId,
      warehouseId: r.warehouseId ?? null,
      qtyIn,
      qtyOut,
      unitCost,
      totalAmount,
      balanceQty: runningQty,
      balanceValue: runningValue,
      createdAt: r.createdAt,
    };
  });
}

function calculateFifo(
  rows: RawStockTransactionRow[],
): StockTransactionItemDto[] {
  const layers: FifoLayer[] = [];
  let runningQty = 0;

  return rows.map((r) => {
    const qtyIn = toNumber(r.qtyIn);
    const qtyOut = toNumber(r.qtyOut);
    const recordedCost = toNumber(r.unitCost);

    let unitCost = recordedCost;
    let totalAmount = 0;

    if (qtyIn > 0) {
      layers.push({ qty: qtyIn, unitCost: recordedCost });
      totalAmount = roundTo(qtyIn * recordedCost, 2);
      runningQty = roundTo(runningQty + qtyIn, 3);
      unitCost = recordedCost;
    } else if (qtyOut > 0) {
      let need = qtyOut;
      let consumedValue = 0;

      for (let i = 0; i < layers.length && need > 0; i++) {
        const layer = layers[i];
        if (layer.qty <= 0) continue;

        const take = Math.min(layer.qty, need);
        consumedValue += take * layer.unitCost;
        layer.qty = roundTo(layer.qty - take, 3);
        need = roundTo(need - take, 3);
      }

      totalAmount = roundTo(consumedValue, 2);
      unitCost = qtyOut > 0 ? roundTo(consumedValue / qtyOut, 2) : 0;
      runningQty = roundTo(runningQty - qtyOut, 3);
    }

    // Giá trị tồn sau dòng là tổng giá trị các lớp còn lại
    const balanceValue = roundTo(
      layers.reduce((sum, l) => sum + l.qty * l.unitCost, 0),
      2,
    );

    return {
      id: r.id,
      transactionDate: r.transactionDate,
      transactionType: r.transactionType,
      documentType: r.documentType,
      documentId: r.documentId,
      warehouseId: r.warehouseId ?? null,
      qtyIn,
      qtyOut,
      unitCost,
      totalAmount,
      balanceQty: runningQty,
      balanceValue,
      createdAt: r.createdAt,
    };
  });
}

/** Loại chứng từ ghi trong sổ kho → bảng và cột số phiếu. Tên bảng cố định, không lấy từ request. */
const DOCUMENT_NUMBER_SOURCES: Record<
  string,
  { table: string; no: string } | { sql: string }
> = {
  GOODS_RECEIPT_GARAGE: { table: 'goods_receipts_garage', no: 'receipt_no' },
  GARAGE_STOCK_RECEIPT: { table: 'garage_stock_receipts', no: 'voucher_no' },
  GARAGE_STOCK_ISSUE: { table: 'garage_stock_issues', no: 'voucher_no' },
  GARAGE_STOCK_ADJUSTMENT: {
    table: 'garage_stock_adjustments',
    no: 'voucher_no',
  },
  GARAGE_STOCK_TRANSFER: { table: 'garage_stock_transfers', no: 'voucher_no' },
  // Lần chốt không có hóa đơn không có số riêng: hiện số phiếu nhập.
  GARAGE_RECEIPT_NO_INVOICE: {
    sql: `SELECT n."id", r."receipt_no" AS "no" FROM "goods_receipt_no_invoice_garage" n
      JOIN "goods_receipt_lines_garage" rl ON rl."id" = n."receipt_line_id"
      JOIN "goods_receipts_garage" r ON r."id" = rl."garage_goods_receipt_id"
     WHERE n."id" = ANY($1::uuid[])`,
  },
};

/**
 * Tra số phiếu của các dòng thẻ kho Garage. Khóa trả về `<loại chứng từ>:<id>`. Loại không có bảng phiếu
 * (ví dụ bù hóa đơn) thì bỏ qua.
 */
export async function resolveDocumentNumbers(
  dataSource: DataSource,
  docRefs: { documentType: string; documentId: string }[],
): Promise<Map<string, string>> {
  const docMap = new Map<string, string>();
  if (typeof dataSource?.query !== 'function') return docMap;
  const byType = new Map<string, Set<string>>();
  for (const { documentType, documentId } of docRefs) {
    if (!DOCUMENT_NUMBER_SOURCES[documentType] || !documentId) continue;
    const ids = byType.get(documentType) ?? new Set<string>();
    byType.set(documentType, ids.add(documentId));
  }
  await Promise.all(
    [...byType].map(async ([type, ids]) => {
      const source = DOCUMENT_NUMBER_SOURCES[type];
      const rows: { id: string; no: string }[] = await dataSource.query(
        'sql' in source
          ? source.sql
          : `SELECT "id", "${source.no}" AS "no" FROM "${source.table}" WHERE "id" = ANY($1::uuid[])`,
        [[...ids]],
      );
      for (const row of rows) docMap.set(`${type}:${row.id}`, row.no);
    }),
  );
  return docMap;
}
