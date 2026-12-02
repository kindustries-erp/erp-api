type Raw = Record<string, unknown>;

export interface KgaraLineQuoteFields {
  printGroupName: string | null;
  isInsurance: boolean | null;
  insuranceApprovedAmount: string | null;
  totalCost: string | null;
  costAllocationType: string | null;
}

const text = (v: unknown): string | null =>
  typeof v === 'string' && v.trim() !== '' ? v.trim() : null;

const money = (v: unknown): string | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n.toFixed(2) : null;
};

const lineKey = (v: unknown): string | null => text(v)?.toLowerCase() ?? null;

/**
 * Dòng trong `kgara_cases.raw_data.ListPhieuDichVuChiTiet`, đánh chỉ mục theo
 * `HdPhieuDichVuChiTietID` (không phân biệt hoa thường). ERP bổ sung giá vốn vào chính các dòng này.
 */
export function indexKgaraRawLines(rawData: unknown): Map<string, Raw> {
  const list = (rawData as Raw | null | undefined)?.ListPhieuDichVuChiTiet;
  const byId = new Map<string, Raw>();
  if (!Array.isArray(list)) return byId;
  for (const line of list as Raw[]) {
    const id = lineKey(line?.HdPhieuDichVuChiTietID);
    if (id) byId.set(id, line);
  }
  return byId;
}

/**
 * Field báo giá của một dòng. Không khớp được dòng thô thì trả đủ khóa với null,
 * để lần chiếu sau xóa giá trị cũ.
 */
export function kgaraRawLineToQuoteFields(
  rawLines: Map<string, Raw>,
  externalId: unknown,
): KgaraLineQuoteFields {
  const line = rawLines.get(lineKey(externalId) ?? '');
  return {
    printGroupName: text(line?.NhomInName),
    isInsurance:
      typeof line?.CoBaoHiemChiTiet === 'boolean'
        ? line.CoBaoHiemChiTiet
        : null,
    insuranceApprovedAmount: money(line?.TienBaoHiemDuyet),
    totalCost: money(line?.TongVon ?? line?.tongVon),
    costAllocationType: text(
      line?.CostAllocationType ?? line?.costAllocationType,
    ),
  };
}
