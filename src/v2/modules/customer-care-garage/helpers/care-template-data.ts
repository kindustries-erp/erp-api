import { formatVnDateTime, vnDateKey } from './care-time';

/** Nguồn dữ liệu ERP dùng được cho tham số template (giá trị của `template_param_map`). */
export const CARE_TEMPLATE_SOURCES = [
  'customerName',
  'licensePlate',
  'caseCode',
  'deliveredDate',
  'vehicleName',
  'receptionNo',
  'receivedAt',
  'advisorName',
  'branchName',
] as const;
export type CareTemplateSource = (typeof CARE_TEMPLATE_SOURCES)[number];

export interface CareTemplateContext {
  customerName: string | null;
  licensePlate: string | null;
  caseCode: string | null;
  deliveredAt: Date | null;
  vehicleName: string | null;
  /** Mã phiếu tiếp nhận (tin xác nhận nhận xe). */
  receptionNo?: string | null;
  receivedAt?: Date | null;
  /** Cố vấn: người xác nhận nhận xe. */
  advisorName?: string | null;
  branchName?: string | null;
}

const TEMPLATE_PARAM_KEY = /^[A-Za-z0-9_]{1,50}$/;

/** Lỗi của `template_param_map` (null nếu hợp lệ). */
export function validateTemplateParamMap(
  map: Record<string, unknown>,
): string | null {
  const entries = Object.entries(map);
  if (entries.length > 20) return 'Tối đa 20 tham số template.';
  for (const [key, source] of entries) {
    if (!TEMPLATE_PARAM_KEY.test(key)) {
      return `Tên tham số "${key}" không hợp lệ.`;
    }
    if (
      typeof source !== 'string' ||
      !(CARE_TEMPLATE_SOURCES as readonly string[]).includes(source)
    ) {
      return `Nguồn dữ liệu của "${key}" phải là một trong: ${CARE_TEMPLATE_SOURCES.join(', ')}.`;
    }
  }
  return null;
}

/** `DD/MM/YYYY` theo giờ VN. */
function formatVnDate(date: Date): string {
  const [y, m, d] = vnDateKey(date).split('-');
  return `${d}/${m}/${y}`;
}

function valueOf(source: CareTemplateSource, ctx: CareTemplateContext) {
  switch (source) {
    case 'customerName':
      return ctx.customerName;
    case 'licensePlate':
      return ctx.licensePlate;
    case 'caseCode':
      return ctx.caseCode;
    case 'deliveredDate':
      return ctx.deliveredAt ? formatVnDate(ctx.deliveredAt) : null;
    case 'vehicleName':
      return ctx.vehicleName;
    case 'receptionNo':
      return ctx.receptionNo ?? null;
    case 'receivedAt':
      return ctx.receivedAt ? formatVnDateTime(ctx.receivedAt) : null;
    case 'advisorName':
      return ctx.advisorName ?? null;
    case 'branchName':
      return ctx.branchName ?? null;
  }
}

/** Tham số gửi ZBS: mỗi khóa của map lấy giá trị từ nguồn tương ứng; thiếu thì chuỗi rỗng. */
export function buildTemplateData(
  map: Record<string, string>,
  ctx: CareTemplateContext,
): Record<string, string> {
  const data: Record<string, string> = {};
  for (const [key, source] of Object.entries(map)) {
    data[key] = (valueOf(source as CareTemplateSource, ctx) ?? '').trim();
  }
  return data;
}

/** Dữ liệu mẫu cho tin gửi thử. */
export function sampleTemplateContext(now: Date): CareTemplateContext {
  return {
    customerName: 'Khách thử nghiệm',
    licensePlate: '51A-000.00',
    caseCode: 'RO-TEST',
    deliveredAt: now,
    vehicleName: 'Xe thử nghiệm',
    receptionNo: 'TN-TEST',
    receivedAt: now,
    advisorName: 'Cố vấn thử nghiệm',
    branchName: 'Chi nhánh thử nghiệm',
  };
}

export function vehicleNameOf(
  brand: string | null,
  model: string | null,
): string | null {
  const name = [brand, model]
    .map((v) => v?.trim())
    .filter(Boolean)
    .join(' ');
  return name || null;
}
