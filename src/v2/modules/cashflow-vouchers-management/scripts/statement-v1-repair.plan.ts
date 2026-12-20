import type { CashflowManagementSourceType } from '../entities/cashflow-voucher-management.entity';
import {
  dedupeKeyOf,
  statementKey,
  vnDateOf,
} from '../helpers/statement-import.helper';
import { managementCodePrefix } from '../services/management-voucher-code.service';

/**
 * Quy tắc sửa ngày giờ sao kê V2 theo dữ liệu gốc V1 (KINDU-5369). Hàm thuần, không đụng DB.
 *
 * V1 lưu `timestamp` không múi giờ, lẫn hai kiểu: dòng ngân hàng nhập trước bản sửa `efc8d72d` là giờ VN, sau đó
 * là UTC. Migration `20261210101000` coi tất cả là UTC nên các dòng cũ ở V2 dư 7 giờ.
 */

/** Dòng V1, thời gian dạng `YYYY-MM-DD HH:MM:SS.mmm` đúng như đang lưu. */
export interface V1StatementRow {
  id: string;
  sourceType: CashflowManagementSourceType;
  transDate: string;
  efdDate: string | null;
  createdAt: string;
  referenceNumber: string | null;
}

/** Phần dữ liệu V2 mà script được sửa. Thời điểm là ISO UTC. */
export interface StatementState {
  transactedAt: string;
  transDate: string;
  efdDate: string | null;
  voucherCode: string;
  dedupeKey: string | null;
}

export interface V2StatementRow extends StatementState {
  id: string;
  sourceType: CashflowManagementSourceType;
  referenceNumber: string | null;
  debitAmount: string;
  creditAmount: string;
  description: string | null;
}

export interface StatementChange {
  id: string;
  clock: StatementClock;
  before: StatementState;
  after: StatementState;
}

export type StatementClock = 'VN' | 'UTC' | 'DATE_ONLY';

/** Giữa lần nhập cuối còn giờ VN (06/08) và lần nhập đầu tiên đã là UTC (14/08/2026). */
const UTC_SINCE = '2026-08-10';

/**
 * Giao dịch cuối ngày 29/04 nhưng số dư nối tiếp sau khoản lãi ngày 30/04: ngân hàng ghi sổ 30/04.
 * V1 mất ngày ghi sổ của các dòng này (hai cột cùng một giá trị).
 */
const POSTED_DATE_BY_REF: Readonly<Record<string, string>> = {
  FT26124723706097: '2026-04-30',
  FT26124787701620: '2026-04-30',
};

const timeOf = (v: string) => v.slice(11, 19);
const iso = (local: string, offset: string) =>
  new Date(`${local.replace(' ', 'T')}${offset}`).toISOString();
const vnMidnight = (date: string) => iso(`${date} 00:00:00`, '+07:00');

/** Kiểu giờ của dòng V1. `efd_date` 17:00 là 0 giờ VN ghi theo UTC, kể cả dòng cũ đã bị import đè. */
export function clockOf(r: V1StatementRow): StatementClock {
  if (r.sourceType === 'CASH') return 'DATE_ONLY';
  if (r.createdAt >= UTC_SINCE) return 'UTC';
  if (
    r.efdDate &&
    timeOf(r.efdDate) === '17:00:00' &&
    r.efdDate !== r.transDate
  )
    return 'UTC';
  return 'VN';
}

type Times = Pick<StatementState, 'transactedAt' | 'transDate' | 'efdDate'>;

/** Giá trị V2 do migration cũ ghi: coi mọi dòng V1 là UTC. */
export function migratedTimes(r: V1StatementRow): Times {
  const transactedAt = iso(r.transDate, 'Z');
  return {
    transactedAt,
    transDate: vnDateOf(new Date(transactedAt)),
    efdDate: r.efdDate && iso(r.efdDate, 'Z'),
  };
}

/** Giá trị đúng, cùng quy ước với parser V2: sổ quỹ 0 giờ VN, ngày ghi sổ 0 giờ VN. */
export function correctTimes(r: V1StatementRow): Times {
  const clock = clockOf(r);
  if (clock === 'UTC') return migratedTimes(r);
  if (clock === 'DATE_ONLY' && timeOf(r.transDate) !== '00:00:00')
    throw new Error(`Dòng sổ quỹ ${r.id} có giờ, chưa có quy tắc sửa`);
  const transactedAt = iso(r.transDate, '+07:00');
  const posted =
    POSTED_DATE_BY_REF[r.referenceNumber ?? ''] ?? r.efdDate?.slice(0, 10);
  return {
    transactedAt,
    transDate: vnDateOf(new Date(transactedAt)),
    efdDate: r.efdDate && posted ? vnMidnight(posted) : null,
  };
}

const sameTimes = (a: Times, b: Times) =>
  a.transactedAt === b.transactedAt &&
  a.transDate === b.transDate &&
  a.efdDate === b.efdDate;

/** Khóa chống trùng theo thời điểm mới. Dòng có số tham chiếu thì khóa không phụ thuộc thời điểm. */
function dedupeKeyAfter(
  row: V2StatementRow,
  transactedAt: string,
): string | null {
  if (row.dedupeKey === null) return null;
  const occurrence = Number(/#(\d+)$/.exec(row.dedupeKey)?.[1] ?? 0);
  const candidates = [occurrence, 0];
  const n = candidates.find(
    (k) => dedupeKeyOf(statementKey(row), k) === row.dedupeKey,
  );
  if (n === undefined)
    throw new Error(`Khóa chống trùng của dòng ${row.id} không đúng quy tắc`);
  return dedupeKeyOf(statementKey({ ...row, transactedAt }), n);
}

/** Số tiếp theo trong ngày, cùng quy tắc `ManagementVoucherCodeService`. Mã cũ không dùng lại cho dòng khác. */
function codeAllocator(codes: Iterable<string>) {
  const taken = new Set(codes);
  const counts = new Map<string, number>();
  for (const code of taken) {
    const prefix = code.slice(0, code.lastIndexOf('-'));
    counts.set(prefix, (counts.get(prefix) ?? 0) + 1);
  }
  return (prefix: string): string => {
    let seq = (counts.get(prefix) ?? 0) + 1;
    const code = () => `${prefix}-${String(seq).padStart(4, '0')}`;
    while (taken.has(code())) seq += 1;
    taken.add(code());
    counts.set(prefix, seq);
    return code();
  };
}

/**
 * Các dòng V2 cần sửa. Chạy lại trên dữ liệu đã sửa thì trả rỗng. Ném lỗi khi V2 không còn giống bản đã chép từ V1
 * và cũng chưa đúng (đã có người sửa): phải xem tay, không ghi đè.
 */
export function planRepair(
  v1: V1StatementRow[],
  v2: V2StatementRow[],
): StatementChange[] {
  const source = new Map(v1.map((r) => [r.id, r]));
  const next = codeAllocator(v2.map((r) => r.voucherCode));
  const changes: StatementChange[] = [];
  const conflicts: string[] = [];
  const ordered = v2
    .flatMap((row) => {
      const origin = source.get(row.id);
      return origin ? [{ row, origin, times: correctTimes(origin) }] : [];
    })
    .sort(
      (a, b) =>
        a.times.transactedAt.localeCompare(b.times.transactedAt) ||
        a.row.id.localeCompare(b.row.id),
    );
  for (const { row, origin, times } of ordered) {
    if (sameTimes(row, times)) continue;
    if (!sameTimes(row, migratedTimes(origin))) {
      conflicts.push(row.voucherCode);
      continue;
    }
    const { transactedAt, transDate, efdDate, voucherCode, dedupeKey } = row;
    changes.push({
      id: row.id,
      clock: clockOf(origin),
      before: { transactedAt, transDate, efdDate, voucherCode, dedupeKey },
      after: {
        ...times,
        voucherCode:
          times.transDate === transDate
            ? voucherCode
            : next(managementCodePrefix(row.sourceType, times.transDate)),
        dedupeKey: dedupeKeyAfter(row, times.transactedAt),
      },
    });
  }
  if (conflicts.length)
    throw new Error(
      `${conflicts.length} dòng V2 đã bị sửa khác V1: ${conflicts.slice(0, 10).join(', ')}`,
    );
  return changes;
}
