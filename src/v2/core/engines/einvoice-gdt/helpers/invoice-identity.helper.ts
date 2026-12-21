import { Between, FindOptionsWhere, IsNull } from 'typeorm';

export interface InvoiceIdentityInput {
  direction: 'IN' | 'OUT';
  invoiceNo: string;
  /**
   * Số hóa đơn đã chuẩn hóa (bỏ số 0 đầu, ký tự lạ). Khi có thì so theo cột `invoiceNoNormalized`
   * thay cho `invoiceNo`, dùng cho nguồn có thể ghi số khác định dạng (file XML).
   */
  invoiceNoNormalized?: string | null;
  serialNo: string | null;
  /**
   * MST đối tác: người bán với hóa đơn mua vào (IN), người mua với hóa đơn bán ra (OUT).
   */
  counterpartyTaxCode: string | null;
  /** Ngày lập dạng `YYYY-MM-DD`. Thiếu thì không lọc theo năm. */
  invoiceDate: string | null;
  /**
   * Tổng tiền thanh toán. Khi truyền vào, chỉ khớp bản ghi có cùng số tiền.
   * Cùng khóa nhưng khác số tiền được coi là hóa đơn khác.
   */
  totalAmount?: string;
}

/**
 * Điều kiện tìm hóa đơn đã có trong DB.
 *
 * Cùng một hóa đơn khi trùng: số hóa đơn, ký hiệu, năm lập, và đối tác (MST người bán với IN, MST người mua với OUT).
 * - Khác năm → hóa đơn khác, lưu riêng (số có thể reset theo năm).
 * - Cùng năm, khác đối tác → hóa đơn khác, lưu riêng.
 * - Cùng năm, cùng đối tác, khác ngày → cùng hóa đơn, không chèn thêm.
 * - Ký hiệu hoặc MST null được khớp bằng IS NULL (không để TypeORM bỏ qua điều kiện null).
 */
/**
 * Chọn hóa đơn gốc khi nhiều bản ghi cùng số/ký hiệu/đối tác (khác năm).
 * - Một ứng viên: trả về chính nó (hành vi cũ).
 * - Nhiều ứng viên: lấy bản ghi có ngày lập gần nhất nhưng không muộn hơn hóa đơn điều chỉnh/thay thế.
 * - Không ứng viên nào thỏa: trả về `null`, không cập nhật nhầm.
 */
export function pickOriginalInvoiceCandidate<
  T extends { invoiceDate: string | Date },
>(candidates: T[], replacingInvoiceDate: string | Date): T | null {
  if (candidates.length <= 1) return candidates[0] ?? null;

  const replacingDay = String(replacingInvoiceDate).slice(0, 10);
  const sorted = [...candidates].sort((a, b) =>
    String(b.invoiceDate)
      .slice(0, 10)
      .localeCompare(String(a.invoiceDate).slice(0, 10)),
  );
  return (
    sorted.find((c) => String(c.invoiceDate).slice(0, 10) <= replacingDay) ??
    null
  );
}

/** Dùng chung cho bảng hóa đơn V1 và V2 (cùng tên thuộc tính entity): truyền kiểu entity qua `T`. */
export function buildInvoiceIdentityWhere<T = Record<string, unknown>>(
  input: InvoiceIdentityInput,
): FindOptionsWhere<T> {
  const year = input.invoiceDate ? input.invoiceDate.slice(0, 4) : null;
  const counterparty = input.counterpartyTaxCode ?? IsNull();

  return {
    direction: input.direction,
    ...(input.invoiceNoNormalized
      ? { invoiceNoNormalized: input.invoiceNoNormalized }
      : { invoiceNo: input.invoiceNo }),
    serialNo: input.serialNo ?? IsNull(),
    ...(input.direction === 'IN'
      ? { sellerTaxCode: counterparty }
      : { buyerTaxCode: counterparty }),
    ...(year ? { invoiceDate: Between(`${year}-01-01`, `${year}-12-31`) } : {}),
    ...(input.totalAmount !== undefined
      ? { totalAmount: input.totalAmount }
      : {}),
    isDeleted: false,
  } as unknown as FindOptionsWhere<T>;
}

/**
 * Chuỗi khóa của một hóa đơn theo khóa định danh, dùng cho `pg_advisory_xact_lock`.
 * Số hóa đơn bỏ số 0 đầu ở cụm số cuối để luồng Cổng (số thô) và XML (số chuẩn hóa) khóa cùng một hóa đơn.
 */
export function invoiceIdentityLockKey(input: InvoiceIdentityInput): string {
  const rawNo = input.invoiceNoNormalized || input.invoiceNo || '';
  const no = rawNo.trim().replace(/(^|[^0-9])0+([0-9]+)([^0-9]*)$/, '$1$2$3');
  return [
    'invoice-identity',
    input.direction,
    no,
    input.serialNo ?? '',
    input.counterpartyTaxCode ?? '',
    input.invoiceDate ? input.invoiceDate.slice(0, 4) : '',
  ].join(':');
}

/**
 * Khóa advisory theo hóa đơn trong transaction hiện tại (nhả khi commit/rollback).
 * Gọi trước bước tìm rồi chèn để hai lượt chạy song song không tạo trùng.
 */
export async function lockInvoiceIdentity(
  manager: { query: (sql: string, params?: unknown[]) => Promise<unknown> },
  input: InvoiceIdentityInput,
): Promise<void> {
  await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
    invoiceIdentityLockKey(input),
  ]);
}
