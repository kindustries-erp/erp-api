/**
 * Đối chiếu field báo giá đang lưu với dữ liệu gốc KGara, và so mốc trước/sau backfill.
 * Cố ý KHÔNG dùng mapper (`kgara-case-quote.mapper`, `kgara-case-line-quote.mapper`): script kiểm đọc
 * cùng một đường với code chính thì lỗi đọc nguồn (vd. số km `103,942`) lọt qua cả hai.
 */
type Raw = Record<string, unknown>;
export type SourceKind = 'text' | 'number' | 'flag' | 'optionalFlag';
export type SourceField = readonly [
  stored: string,
  raw: string | readonly string[],
  kind: SourceKind,
];

/** Khóa trong `quote_detail`. `hasVatInvoice` suy từ quy tắc tiền nên không so ở đây. */
export const CASE_SOURCE_FIELDS: readonly SourceField[] = [
  ['customerAddress', 'DiaChiKhachHang', 'text'],
  ['customerPhone', 'DienThoaiKhachHang', 'text'],
  ['taxCode', 'MaSoThue', 'text'],
  ['driverName', 'TenLaiXe', 'text'],
  ['engineNumber', 'SoMay', 'text'],
  ['odometerKm', 'SoKM', 'number'],
  ['previousOdometerKm', 'SoKMTruoc', 'number'],
  ['isInsuranceVehicle', 'XeLamBaoHiem', 'flag'],
  ['goodsTotalAmount', 'TongTienHang', 'number'],
  ['preTaxAmount', 'TienChuaThue', 'number'],
  ['totalPayableAmount', 'TongTienThanhToan', 'number'],
  ['discountRate', 'TyLeChietKhau', 'number'],
  ['discountAmount', 'TienChietKhau', 'number'],
  ['deductibleAmount', 'TienKhauTruBaoHiem', 'number'],
  ['penaltyAmount', 'TienChiPhiCheTai', 'number'],
  ['afterPenaltyAmount', 'TienSauCheTai', 'number'],
  ['generalCommissionAmount', 'TienFeedback', 'number'],
  ['insurerCommissionAmount', 'TienHoaHongBaoHiem', 'number'],
  ['assessorName', 'GiamDinhVienName', 'text'],
  ['brokerCommissionAmount', 'TienHoaHongMoiGioi', 'number'],
  ['brokerName', 'NguoiMoiGioiName', 'text'],
  ['externalPartsCost', 'ChiPhiPhuTungNgoaiPhieu', 'number'],
  ['outsourceLaborCost', 'ChiPhiGiaCongThueNgoai', 'number'],
];

/** Cột của `case_lines_garage`. */
export const LINE_SOURCE_FIELDS: readonly SourceField[] = [
  ['print_group_name', 'NhomInName', 'text'],
  ['is_insurance', 'CoBaoHiemChiTiet', 'optionalFlag'],
  ['insurance_approved_amount', 'TienBaoHiemDuyet', 'number'],
  ['total_cost', ['TongVon', 'tongVon'], 'number'],
  [
    'cost_allocation_type',
    ['CostAllocationType', 'costAllocationType'],
    'text',
  ],
];

const THOUSANDS = /^-?\d{1,3}(,\d{3})+(\.\d+)?$/;

export function normalizeSource(kind: SourceKind, value: unknown): unknown {
  if (kind === 'flag') return value === true;
  if (kind === 'optionalFlag') return typeof value === 'boolean' ? value : null;
  if (value === null || value === undefined) return null;
  if (kind === 'text') {
    const s = typeof value === 'string' ? value.trim() : '';
    return s === '' ? null : s;
  }
  if (typeof value === 'string' && value.trim() === '') return null;
  const s = typeof value === 'string' ? value.trim() : value;
  const n = Number(
    typeof s === 'string' && THOUSANDS.test(s) ? s.replace(/,/g, '') : s,
  );
  return Number.isFinite(n) ? n : null;
}

const sameValue = (kind: SourceKind, a: unknown, b: unknown): boolean =>
  kind === 'number' && a !== null && b !== null
    ? Math.abs((a as number) - (b as number)) < 0.005
    : a === b;

const pick = (raw: Raw | undefined, key: string | readonly string[]) =>
  (typeof key === 'string' ? [key] : key)
    .map((k) => raw?.[k])
    .find((v) => v !== undefined && v !== null);

/** Field có giá trị lưu khác giá trị đọc từ nguồn. `stored` null nghĩa là mọi field trống. */
export function sourceDifferences(
  fields: readonly SourceField[],
  stored: Raw | null | undefined,
  raw: Raw | undefined,
): string[] {
  return fields
    .filter(([storedKey, rawKey, kind]) => {
      const actual = normalizeSource(kind, stored?.[storedKey]);
      const expected = normalizeSource(kind, pick(raw, rawKey));
      return !sameValue(kind, actual, expected);
    })
    .map(([storedKey]) => storedKey);
}

/** Một dòng của mốc: id và mã băm từng cột. */
export interface BaselineRow {
  id: string;
  cols: Record<string, string>;
}

export interface BaselineDiff {
  added: string[];
  removed: string[];
  /** cột → id các dòng đổi. */
  changed: Record<string, string[]>;
  /** Cột chỉ có ở một bên (do migration); không tính là lệch. */
  newColumns: string[];
  missingColumns: string[];
}

export function diffBaseline(
  before: readonly BaselineRow[],
  after: readonly BaselineRow[],
): BaselineDiff {
  const current = new Map(after.map((r) => [r.id, r.cols]));
  const known = new Set(before.map((r) => r.id));
  const changed: Record<string, string[]> = {};
  const removed: string[] = [];
  const newColumns = new Set<string>();
  const missingColumns = new Set<string>();
  for (const { id, cols } of before) {
    const next = current.get(id);
    if (!next) {
      removed.push(id);
      continue;
    }
    for (const column of Object.keys(next)) {
      if (!(column in cols)) newColumns.add(column);
    }
    for (const [column, hash] of Object.entries(cols)) {
      if (!(column in next)) missingColumns.add(column);
      else if (next[column] !== hash) (changed[column] ??= []).push(id);
    }
  }
  return {
    added: after.filter((r) => !known.has(r.id)).map((r) => r.id),
    removed,
    changed,
    newColumns: [...newColumns].sort(),
    missingColumns: [...missingColumns].sort(),
  };
}

/** Số chỗ lệch của một bảng: dòng thêm, dòng mất, ô đổi, cột biến mất. */
export const countBaselineDiff = (d: BaselineDiff): number =>
  d.added.length +
  d.removed.length +
  d.missingColumns.length +
  Object.values(d.changed).reduce((n, ids) => n + ids.length, 0);
