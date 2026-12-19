import { ImportParsedRow } from '@/v2/core/engines/xlsx';

import { matchExistingEmployees } from './employee-import.matcher';
import { EmployeeImportRow } from './employee-import.schema';

const row = (
  rowNumber: number,
  data: Partial<EmployeeImportRow>,
): ImportParsedRow<EmployeeImportRow> => ({
  rowNumber,
  data: {
    fullName: 'X',
    employeeCode: null,
    nationalId: null,
    ...data,
  } as EmployeeImportRow,
});

const EXISTING = [
  { id: 'e1', employeeCode: 'NV-001', nationalId: '001090000001' },
  { id: 'e2', employeeCode: 'NV-002', nationalId: null },
  { id: 'e3', employeeCode: 'NV-003', nationalId: '001090000003' },
];

describe('matchExistingEmployees', () => {
  it('khớp theo CCCD, rồi theo mã (không phân biệt hoa thường); không khớp thì tạo mới', () => {
    const res = matchExistingEmployees(
      [
        row(6, { nationalId: '001090000001' }),
        row(7, { employeeCode: 'nv-002' }),
        row(8, { nationalId: '001090000009' }),
        row(9, {}),
        row(10, { nationalId: '001090000003', employeeCode: 'NV-003' }),
      ],
      EXISTING,
    );
    expect(res.errors).toEqual([]);
    expect(
      [...res.matches.entries()].map(([r, m]) => [r, m.target?.id ?? null]),
    ).toEqual([
      [6, 'e1'],
      [7, 'e2'],
      [8, null],
      [9, null],
      [10, 'e3'],
    ]);
  });

  it('lỗi khi mã trùng trong file hoặc mã thuộc nhân viên khác', () => {
    const res = matchExistingEmployees(
      [
        row(6, { employeeCode: 'NV-100' }),
        row(7, { employeeCode: 'nv-100' }),
        row(8, { nationalId: '001090000001', employeeCode: 'NV-003' }),
        row(9, { nationalId: '001090000777', employeeCode: 'NV-003' }),
      ],
      EXISTING,
    );
    expect(res.errors.map((e) => [e.row, e.key, e.severity])).toEqual([
      [7, 'employeeCode', 'error'],
      [8, 'employeeCode', 'error'],
      [9, 'employeeCode', 'error'],
    ]);
    expect(res.matches.has(6)).toBe(true);
    expect(res.matches.has(8)).toBe(false);
  });
});
