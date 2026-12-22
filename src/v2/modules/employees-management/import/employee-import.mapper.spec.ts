import { ImportParsedRow, ImportPreview } from '@/v2/core/engines/xlsx';

import {
  buildImportExtraData,
  leaveDateFromStatus,
  planEmployeeRow,
  resolveImportStatus,
  splitBranchCodes,
  toImportPreviewResponse,
} from './employee-import.mapper';
import { EmployeeImportRow } from './employee-import.schema';

const NOW = new Date('2026-12-01T00:00:00Z');
const BRANCHES = new Map([
  ['ĐT', 'branch-dt'],
  ['LVL', 'branch-lvl'],
]);

const vn = (iso: string) => new Date(`${iso}T00:00:00+07:00`);

function row(
  data: Partial<EmployeeImportRow>,
  invalid?: ImportParsedRow<EmployeeImportRow>['invalid'],
): ImportParsedRow<EmployeeImportRow> {
  const empty: EmployeeImportRow = {
    employeeCode: null,
    fullName: 'Nguyễn Văn A',
    nationalId: null,
    birthDate: null,
    gender: null,
    socialInsuranceNo: null,
    branchCode: null,
    jobTitle: null,
    department: null,
    employmentType: null,
    phone: null,
    email: null,
    startDate: null,
    leaveDate: null,
    statusText: null,
    contractApprenticeship: null,
    contractProbation: null,
    contractLabor: null,
    documentFiles: null,
    missingDocuments: null,
    notes: null,
    bankName: null,
    bankAccountNumber: null,
    bankAccountName: null,
    bankBranch: null,
  };
  return {
    rowNumber: 6,
    data: { ...empty, ...data },
    ...(invalid ? { invalid } : {}),
  };
}

describe('employee-import.mapper', () => {
  it('resolveImportStatus', () => {
    expect(resolveImportStatus('Đang làm', null)).toEqual({
      status: 'ACTIVE',
      recognized: true,
    });
    expect(
      resolveImportStatus('Đã nghỉ (lương/BHXH cuối 06/2026)', null),
    ).toEqual({
      status: 'INACTIVE',
      recognized: true,
    });
    expect(resolveImportStatus('Nghỉ thai sản', null).status).toBe('INACTIVE');
    expect(resolveImportStatus(null, vn('2026-01-01'))).toEqual({
      status: 'INACTIVE',
      recognized: true,
    });
    expect(resolveImportStatus('Tạm hoãn', null)).toEqual({
      status: 'ACTIVE',
      recognized: false,
    });
  });

  it('leaveDateFromStatus chỉ đọc ngày đủ trong ngoặc', () => {
    expect(leaveDateFromStatus('Đã nghỉ (01/05/2026)')?.toISOString()).toBe(
      '2026-04-30T17:00:00.000Z',
    );
    expect(leaveDateFromStatus('Đã nghỉ (30/06/26)')?.toISOString()).toBe(
      '2026-06-29T17:00:00.000Z',
    );
    expect(leaveDateFromStatus('Đã nghỉ (Đã Nghỉ 22/07)')).toBeNull();
    expect(leaveDateFromStatus('Đã nghỉ (lương/BHXH cuối 06/2026)')).toBeNull();
    expect(leaveDateFromStatus(null)).toBeNull();
  });

  it('planEmployeeRow: chi nhánh theo mã, ngày nghỉ từ Tình trạng, trạng thái', () => {
    const plan = planEmployeeRow(
      row({
        nationalId: '001090000001',
        branchCode: 'ĐT',
        startDate: vn('2025-09-10'),
        statusText: 'Đã nghỉ (01/05/2026)',
        jobTitle: 'KTV',
      }),
      BRANCHES,
      NOW,
    );
    expect(plan.issues).toEqual([]);
    expect(plan.fields).toMatchObject({
      fullName: 'Nguyễn Văn A',
      nationalId: '001090000001',
      branchIds: ['branch-dt'],
      status: 'INACTIVE',
      jobTitle: 'KTV',
    });
    expect(plan.fields.leaveDate?.toISOString()).toBe(
      '2026-04-30T17:00:00.000Z',
    );
    expect(plan.fields).not.toHaveProperty('email');
  });

  it('planEmployeeRow: nhiều mã "LVL/ĐT" → 2 chi nhánh, không cảnh báo', () => {
    const plan = planEmployeeRow(row({ branchCode: 'LVL/ĐT' }), BRANCHES, NOW);
    expect(plan.issues).toEqual([]);
    expect(plan.fields.branchIds).toEqual(['branch-lvl', 'branch-dt']);
  });

  it('splitBranchCodes nhận / , ; và bỏ trùng', () => {
    expect(splitBranchCodes(' lvl / ĐT ; lvl,PQ ')).toEqual([
      'LVL',
      'ĐT',
      'PQ',
    ]);
    expect(splitBranchCodes(null)).toEqual([]);
  });

  it('planEmployeeRow: mã lạ → cảnh báo, bỏ riêng mã đó, giữ mã khớp; trạng thái lạ → cảnh báo', () => {
    const plan = planEmployeeRow(
      row({ branchCode: 'LVL/XYZ', statusText: '???' }),
      BRANCHES,
      NOW,
    );
    expect(plan.fields.branchIds).toEqual(['branch-lvl']);
    expect(plan.issues.find((i) => i.key === 'branchCode')?.message).toContain(
      '"XYZ"',
    );
    expect(plan.issues.map((i) => [i.column, i.key, i.severity])).toEqual([
      ['Tình trạng', 'statusText', 'warning'],
      ['Nơi làm việc', 'branchCode', 'warning'],
    ]);
    expect(plan.extraData.importRaw).toEqual({ branchCode: 'LVL/XYZ' });
    const none = planEmployeeRow(row({ branchCode: 'XYZ' }), BRANCHES, NOW);
    expect(none.fields).not.toHaveProperty('branchIds');
  });

  it('planEmployeeRow: vi phạm quy tắc ngày là lỗi', () => {
    const future = planEmployeeRow(
      row({ birthDate: vn('2030-01-01') }),
      BRANCHES,
      NOW,
    );
    expect(future.issues).toEqual([
      expect.objectContaining({
        severity: 'error',
        key: 'birthDate',
        column: 'Ngày sinh',
        message: expect.stringContaining('tương lai'),
      }),
    ]);
    const backwards = planEmployeeRow(
      row({ startDate: vn('2026-01-10'), leaveDate: vn('2026-01-01') }),
      BRANCHES,
      NOW,
    );
    expect(backwards.issues[0]).toMatchObject({
      severity: 'error',
      key: 'leaveDate',
      column: 'Ngày nghỉ việc',
    });
  });

  it('buildImportExtraData: gom cột phụ, bỏ giá trị trống, giữ text gốc của ô sai', () => {
    const extra = buildImportExtraData(
      row(
        {
          gender: 'Nữ',
          socialInsuranceNo: '7916187311',
          contractLabor: 'HĐLĐ-05',
          missingDocuments: 'HĐ thử việc',
        },
        { nationalId: '[CẦN KIỂM TRA]' },
      ),
      {},
      NOW,
    );
    expect(extra).toEqual({
      gender: 'Nữ',
      socialInsuranceNo: '7916187311',
      contracts: { labor: 'HĐLĐ-05' },
      missingDocuments: 'HĐ thử việc',
      importRaw: { nationalId: '[CẦN KIỂM TRA]' },
      importedAt: NOW.toISOString(),
    });
  });

  it('toImportPreviewResponse che CCCD và không trả invalid', () => {
    const preview: ImportPreview<EmployeeImportRow> = {
      dryRun: true,
      totalRows: 1,
      validCount: 1,
      errorCount: 0,
      warningCount: 0,
      errors: [],
      warnings: [],
      summary: { toCreate: 1, toUpdate: 0 },
      rows: [row({ nationalId: '001090000001' }, { birthDate: '01/13/1990' })],
      issueRows: [],
      skippedRows: [],
    };
    const res = toImportPreviewResponse(preview);
    expect(res.rows[0].nationalIdMasked).toBe('********0001');
    expect(JSON.stringify(res)).not.toContain('001090000001');
    expect(JSON.stringify(res)).not.toContain('01/13/1990');
  });

  it('toImportPreviewResponse: mỗi dòng có hình thức (ô riêng, từ chức vụ, mặc định Chính thức)', () => {
    const preview: ImportPreview<EmployeeImportRow> = {
      dryRun: true,
      totalRows: 3,
      validCount: 3,
      errorCount: 0,
      warningCount: 0,
      errors: [],
      warnings: [],
      summary: {},
      rows: [
        row({ jobTitle: 'HỌC VIỆC CVDV' }),
        row({ jobTitle: 'KTV SCC', employmentType: 'Chính thức' }),
        row({ jobTitle: 'KTV SCC' }),
      ],
      issueRows: [],
      skippedRows: [],
    };
    const res = toImportPreviewResponse(preview);
    expect(
      res.rows.map((r) => [r.employmentType, r.employmentTypeLabel]),
    ).toEqual([
      ['APPRENTICE', 'Học việc'],
      ['OFFICIAL', 'Chính thức'],
      ['OFFICIAL', 'Chính thức'],
    ]);
  });

  it('planEmployeeRow: tài khoản ngân hàng khớp danh mục được ghi, kèm tên và chi nhánh', () => {
    const banks = new Map([
      ['vcb', 'bank-vcb'],
      ['vietcombank', 'bank-vcb'],
    ]);
    const plan = planEmployeeRow(
      row({
        bankName: 'Vietcombank',
        bankAccountNumber: '0071000123456',
        bankAccountName: 'NGUYEN VAN A',
        bankBranch: 'Tân Bình',
      }),
      BRANCHES,
      NOW,
      banks,
    );
    expect(plan.issues).toEqual([]);
    expect(plan.fields).toMatchObject({
      bankId: 'bank-vcb',
      bankAccountNumber: '0071000123456',
      bankAccountName: 'NGUYEN VAN A',
      bankBranch: 'Tân Bình',
    });
  });
});
