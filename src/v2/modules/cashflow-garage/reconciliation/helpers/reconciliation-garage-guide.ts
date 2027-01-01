/** Hậu tố tiêu đề của cột bắt buộc trong file đối soát cũ. */
const REQUIRED_MARK = '(*)';

/** Giá trị cột Khóa dòng của dòng ví dụ trong file cũ: bỏ qua khi đọc. */
export const RECONCILIATION_GARAGE_EXAMPLE_KEY = 'VD';

/** Tiêu đề trong file → tiêu đề chuẩn (bỏ hậu tố bắt buộc). */
export function reconciliationGarageHeaderText(raw: string): string {
  const text = raw.trim();
  return text.endsWith(REQUIRED_MARK)
    ? text.slice(0, -REQUIRED_MARK.length).trim()
    : text;
}
