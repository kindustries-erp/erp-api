import { CaseOrigin } from '../entities/case-garage.enums';
import type { CaseServiceResponse } from '../dto/case-response.types';
import { lineCost } from '../rules/case-export.rules';

/** Loại dòng dịch vụ; chỉ dòng dịch vụ mới đánh dấu gia công ngoài (GCN) trên ERP. */
export const SERVICE_LINE_TYPE = 'DV';
/** TK chi phí mua ngoài, gia công ngoài trong bút toán lãi gộp KGara. */
const OUTSOURCE_ACCOUNT = '1542';

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const key = (v: unknown) =>
  typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().toLowerCase() : '';

export interface LedgerOutsource {
  /** Tiền gia công theo id dòng. */
  byLine: Map<string, number>;
  /** Tiền gia công không tìm được dòng tương ứng. */
  unallocated: number;
}

type LedgerLine = Pick<
  CaseServiceResponse,
  'id' | 'description' | 'productName' | 'sourceValues'
>;

/** Nội dung gốc KGara của dòng (dòng đã sửa ở ERP thì lấy bản sync), dùng để khớp bút toán. */
const ledgerTextOf = (line: LedgerLine) =>
  key(line.sourceValues.description ?? line.description) ||
  key(line.productName);

/**
 * Nối bút toán gia công ngoài của KGara (TK 1542) với dòng phiếu. KGara không lưu id dòng, chỉ ghi tên ở
 * cuối `NoiDung`: "Thuê gia công <đối tác> [<biển số>] <nội dung dòng>". Nhiều dòng trùng nội dung thì bút
 * toán sau vào dòng chưa có tiền.
 */
export function matchLedgerOutsource(
  lines: ReadonlyArray<LedgerLine>,
  journalItems: unknown,
): LedgerOutsource {
  const byLine = new Map<string, number>();
  let unallocated = 0;
  if (!Array.isArray(journalItems)) return { byLine, unallocated };
  for (const item of journalItems as Record<string, unknown>[]) {
    if (key(item?.TaiKhoanNoCode) !== OUTSOURCE_ACCOUNT) continue;
    const amount = Math.max(
      0,
      Number(item.ChiPhi ?? item.GiaTriTien ?? 0) || 0,
    );
    if (!amount) continue;
    const text = key(item.NoiDung).replace(/^.*?\]\s*/, '');
    const matches = text ? lines.filter((l) => ledgerTextOf(l) === text) : [];
    const line = matches.find((l) => !byLine.has(l.id)) ?? matches[0];
    if (line) byLine.set(line.id, r2((byLine.get(line.id) ?? 0) + amount));
    else unallocated = r2(unallocated + amount);
  }
  return { byLine, unallocated };
}

/**
 * Điền GCN cho các dòng của phiếu: dòng có bút toán KGara lấy theo bút toán; dòng đánh dấu GCN trên ERP
 * lấy giá vốn của dòng (`null` khi chưa nhập giá vốn).
 */
export function applyLineOutsource(
  lines: CaseServiceResponse[],
  origin: CaseOrigin,
  journalItems: unknown,
): { services: CaseServiceResponse[]; unallocatedOutsourceCost: number } {
  const ledger = matchLedgerOutsource(lines, journalItems);
  return {
    services: lines.map((line) => {
      const booked = ledger.byLine.get(line.id);
      const isOutsourced = line.isOutsourced || booked !== undefined;
      return {
        ...line,
        isOutsourced,
        outsourceCost: isOutsourced
          ? (booked ?? (lineCost(line, origin).total || null))
          : null,
      };
    }),
    unallocatedOutsourceCost: ledger.unallocated,
  };
}
