import {
  GARAGE_PAYMENT_METHODS,
  GARAGE_RECEIPT_CONTENTS,
} from '../../rules/cashflow-catalog';
import type {
  ReconciliationGarageColumnKey,
  ReconciliationGarageSheetRow,
} from './reconciliation-garage-columns';
import {
  RECONCILIATION_GARAGE_PAYER_LABELS,
  RECONCILIATION_GARAGE_STATUS_LABELS,
  RECONCILIATION_GARAGE_TYPE_LABELS,
} from './reconciliation-garage-labels';

/** Hậu tố tiêu đề của cột bắt buộc (do `buildImportTemplate` gắn khi `required`). */
export const RECONCILIATION_GARAGE_REQUIRED_MARK = ' (*)';

/** Giá trị cột Khóa dòng của dòng ví dụ: hệ thống bỏ qua dòng này khi đọc file. */
export const RECONCILIATION_GARAGE_EXAMPLE_KEY = 'VD';

/** Cột bắt buộc với dòng thu chi mới. Mã PDV chỉ phải điền ở vùng trống cuối file. */
export const RECONCILIATION_GARAGE_REQUIRED_KEYS: readonly ReconciliationGarageColumnKey[] =
  ['caseCode', 'type', 'date', 'amount', 'method', 'content'];

const STATUS = RECONCILIATION_GARAGE_STATUS_LABELS;

/** Ghi chú hướng dẫn gắn vào ô tiêu đề từng cột. */
export const RECONCILIATION_GARAGE_COLUMN_NOTES: Record<
  ReconciliationGarageColumnKey,
  string
> = {
  caseCode:
    'Mã phiếu dịch vụ. Dòng in đậm nền xám là dòng PDV (cột "Chi tiết trong kỳ", chỉ để xem). Các dòng phiếu thu chi của PDV nằm ngay dưới. Dòng tải sẵn: không sửa. Thêm phiếu: chèn dòng dưới PDV hoặc dùng dòng trống cuối file và điền mã PDV có trong file.',
  voucherCode: 'Mã phiếu thu chi đã có. Không sửa; để trống ở dòng thêm mới.',
  type: `Bắt buộc. Chọn "${RECONCILIATION_GARAGE_TYPE_LABELS.RECEIPT}" (thu) hoặc "${RECONCILIATION_GARAGE_TYPE_LABELS.PAYMENT}" (chi).`,
  date: 'Bắt buộc. Ngày thu chi, định dạng dd/mm/yyyy.',
  payer: `Không bắt buộc, chỉ dùng cho phiếu thu: "${RECONCILIATION_GARAGE_PAYER_LABELS.KH}" (khách hàng) hoặc "${RECONCILIATION_GARAGE_PAYER_LABELS.BH}" (bảo hiểm).`,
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
export const RECONCILIATION_GARAGE_EXAMPLE_ROW: ReconciliationGarageSheetRow = {
  caseCode: 'GR-PDV-VÍ DỤ',
  type: RECONCILIATION_GARAGE_TYPE_LABELS.RECEIPT,
  date: '05/12/2026',
  payer: RECONCILIATION_GARAGE_PAYER_LABELS.KH,
  partner: 'Nguyễn Văn A',
  amount: 1500000,
  method: GARAGE_PAYMENT_METHODS[0],
  managementCode: '',
  content: GARAGE_RECEIPT_CONTENTS[0],
  status: STATUS.PAID,
  note: 'Dòng ví dụ, hệ thống bỏ qua khi đọc file',
  rowKey: RECONCILIATION_GARAGE_EXAMPLE_KEY,
};

/** Tiêu đề trong file → tiêu đề chuẩn (bỏ hậu tố bắt buộc). */
export function reconciliationGarageHeaderText(raw: string): string {
  const text = raw.trim();
  return text.endsWith(RECONCILIATION_GARAGE_REQUIRED_MARK.trim())
    ? text.slice(0, -RECONCILIATION_GARAGE_REQUIRED_MARK.trim().length).trim()
    : text;
}
