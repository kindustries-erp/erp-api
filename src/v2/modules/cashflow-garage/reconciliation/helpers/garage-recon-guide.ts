import {
  GARAGE_PAYMENT_METHODS,
  GARAGE_RECEIPT_CONTENTS,
} from '../../rules/cashflow-catalog';
import type {
  GarageReconColumnKey,
  GarageReconSheetRow,
} from './garage-recon-columns';
import {
  GARAGE_RECON_PAYER_LABELS,
  GARAGE_RECON_STATUS_LABELS,
  GARAGE_RECON_TYPE_LABELS,
} from './garage-recon-labels';

/** Hậu tố tiêu đề của cột bắt buộc (do `buildImportTemplate` gắn khi `required`). */
export const GARAGE_RECON_REQUIRED_MARK = ' (*)';

/** Giá trị cột Khóa dòng của dòng ví dụ: hệ thống bỏ qua dòng này khi đọc file. */
export const GARAGE_RECON_EXAMPLE_KEY = 'VD';

/** Cột bắt buộc với dòng thu chi mới. Mã PDV chỉ phải điền ở vùng trống cuối file. */
export const GARAGE_RECON_REQUIRED_KEYS: readonly GarageReconColumnKey[] = [
  'caseCode',
  'type',
  'date',
  'amount',
  'method',
  'content',
];

const LOCKED = 'Cột khóa, tải từ hệ thống. Không sửa, sửa thì cả dòng bị bỏ.';
const STATUS = GARAGE_RECON_STATUS_LABELS;

/** Ghi chú hướng dẫn gắn vào ô tiêu đề từng cột. */
export const GARAGE_RECON_COLUMN_NOTES: Record<GarageReconColumnKey, string> = {
  caseCode:
    'Mã phiếu dịch vụ. Dòng tải sẵn: không sửa. Dòng trống cuối file: bắt buộc điền mã PDV có trong file.',
  plate: LOCKED,
  customer: LOCKED,
  caseDate: LOCKED,
  caseTotal: LOCKED,
  received: LOCKED,
  outstanding: LOCKED,
  voucherCode: 'Mã phiếu thu chi đã có. Không sửa; để trống ở dòng thêm mới.',
  type: `Bắt buộc. Chọn "${GARAGE_RECON_TYPE_LABELS.RECEIPT}" (thu) hoặc "${GARAGE_RECON_TYPE_LABELS.PAYMENT}" (chi).`,
  date: 'Bắt buộc. Ngày thu chi, định dạng dd/mm/yyyy.',
  payer: `Không bắt buộc, chỉ dùng cho phiếu thu: "${GARAGE_RECON_PAYER_LABELS.KH}" (khách hàng) hoặc "${GARAGE_RECON_PAYER_LABELS.BH}" (bảo hiểm).`,
  partner: 'Không bắt buộc. Tên người nộp hoặc người nhận tiền.',
  amount: 'Bắt buộc. Số tiền lớn hơn 0, không ghi dấu chấm phần nghìn.',
  method: 'Bắt buộc. Chọn phương thức trong danh sách.',
  managementCode:
    'Không bắt buộc. Mã dòng tiền V2 (sao kê ngân hàng hoặc sổ quỹ) để gắn phiếu. Dòng phiếu có sẵn chưa gắn: điền mã để gắn thêm.',
  content:
    'Bắt buộc. Chọn nội dung theo Loại: danh sách thu khác danh sách chi.',
  status: `Không bắt buộc. Bỏ trống thì phiếu thu là "${STATUS.PAID}", phiếu chi là "${STATUS.PENDING}".`,
  note: 'Không bắt buộc. Ghi chú của phiếu.',
  rowKey: 'Cột ẩn, hệ thống dùng để khớp dòng. Không sửa.',
};

/** Dòng ví dụ đặt ngay dưới tiêu đề (hàng 2, được cố định). */
export const GARAGE_RECON_EXAMPLE_ROW: GarageReconSheetRow = {
  caseCode: 'GR-PDV-VÍ DỤ',
  type: GARAGE_RECON_TYPE_LABELS.RECEIPT,
  date: '05/12/2026',
  payer: GARAGE_RECON_PAYER_LABELS.KH,
  partner: 'Nguyễn Văn A',
  amount: 1500000,
  method: GARAGE_PAYMENT_METHODS[0],
  managementCode: '',
  content: GARAGE_RECEIPT_CONTENTS[0],
  status: STATUS.PAID,
  note: 'Dòng ví dụ, hệ thống bỏ qua khi đọc file',
  rowKey: GARAGE_RECON_EXAMPLE_KEY,
};

/** Tiêu đề trong file → tiêu đề chuẩn (bỏ hậu tố bắt buộc). */
export function garageReconHeaderText(raw: string): string {
  const text = raw.trim();
  return text.endsWith(GARAGE_RECON_REQUIRED_MARK.trim())
    ? text.slice(0, -GARAGE_RECON_REQUIRED_MARK.trim().length).trim()
    : text;
}
