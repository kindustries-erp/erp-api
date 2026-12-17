import { CaseStatus } from '../entities/case-garage.enums';
import {
  CASE_STATUS_LABELS,
  caseStatusName,
  caseStatusNameSql,
} from './case-status-label.helper';

describe('case-status-label.helper', () => {
  it('giữ tên đã lưu', () => {
    expect(caseStatusName(' Đang làm ', CaseStatus.COMPLETED)).toBe('Đang làm');
  });

  it('thiếu hoặc rỗng thì suy từ status', () => {
    expect(caseStatusName(null, CaseStatus.COMPLETED)).toBe('Kết thúc');
    expect(caseStatusName('  ', CaseStatus.CANCELLED)).toBe('Phiếu hủy');
  });

  it('không có status hợp lệ thì trả null', () => {
    expect(caseStatusName(null, null)).toBeNull();
    expect(caseStatusName(undefined, 'LA')).toBeNull();
  });

  it('SQL phủ đủ mọi trạng thái với cùng nhãn', () => {
    const sql = caseStatusNameSql('c');
    expect(sql).toContain(`NULLIF(TRIM("c"."status_name"), '')`);
    for (const [status, label] of Object.entries(CASE_STATUS_LABELS)) {
      expect(sql).toContain(`WHEN '${status}' THEN '${label}'`);
    }
  });
});
