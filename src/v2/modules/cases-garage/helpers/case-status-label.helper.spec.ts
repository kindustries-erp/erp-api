import { CaseStatus } from '../entities/case-garage.enums';
import {
  CASE_STATUS_LABELS,
  caseStatusName,
  caseStatusNameSql,
} from './case-status-label.helper';

describe('case-status-label.helper', () => {
  it('phiếu KGara đổi trạng thái ở v2: tên theo status, bỏ tên gốc KGara', () => {
    expect(caseStatusName('Đang làm', CaseStatus.COMPLETED)).toBe('Kết thúc');
    expect(caseStatusName('Kết thúc', CaseStatus.CANCELLED)).toBe('Phiếu hủy');
    expect(caseStatusName('Kết thúc', CaseStatus.IN_PROGRESS)).toBe('Đang làm');
  });

  it('thiếu hoặc rỗng thì suy từ status', () => {
    expect(caseStatusName(null, CaseStatus.COMPLETED)).toBe('Kết thúc');
    expect(caseStatusName('  ', CaseStatus.CANCELLED)).toBe('Phiếu hủy');
  });

  it('status không có trong bảng nhãn thì dùng tên đã lưu, thiếu cả hai thì null', () => {
    expect(caseStatusName(' Tạm dừng ', 'LA')).toBe('Tạm dừng');
    expect(caseStatusName(null, null)).toBeNull();
    expect(caseStatusName(undefined, 'LA')).toBeNull();
  });

  it('SQL phủ đủ mọi trạng thái với cùng nhãn', () => {
    const sql = caseStatusNameSql('c');
    expect(sql).toMatch(
      /^COALESCE\(CASE "c"\."status" .* END, NULLIF\(TRIM\("c"\."status_name"\), ''\)\)$/,
    );
    for (const [status, label] of Object.entries(CASE_STATUS_LABELS)) {
      expect(sql).toContain(`WHEN '${status}' THEN '${label}'`);
    }
  });
});
