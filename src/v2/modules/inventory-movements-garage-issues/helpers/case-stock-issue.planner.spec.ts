import {
  aggregateCaseStockLines,
  type CaseStockIssuePlanInput,
  type CaseStockLineInput,
  parseCaseStockIssueFrom,
  planCaseStockIssue,
} from './case-stock-issue.planner';

const part = (
  productCode: string | null,
  quantity: string | number | null,
  extra: Partial<CaseStockLineInput> = {},
): CaseStockLineInput => ({
  productCode,
  quantity,
  productTypeCode: 'PT',
  productName: `Tên ${productCode}`,
  unitName: 'Cái',
  ...extra,
});

const input = (
  patch: Partial<CaseStockIssuePlanInput> = {},
): CaseStockIssuePlanInput => ({
  caseStatus: 'IN_PROGRESS',
  caseCreatedAt: new Date('2026-12-22T03:00:00Z'),
  enabledFrom: new Date('2026-12-21T00:00:00Z'),
  lines: [part('PT-000001', 2)],
  existing: null,
  ...patch,
});

describe('parseCaseStockIssueFrom', () => {
  it('trống hoặc sai định dạng thì tắt', () => {
    expect(parseCaseStockIssueFrom(undefined)).toBeNull();
    expect(parseCaseStockIssueFrom('  ')).toBeNull();
    expect(parseCaseStockIssueFrom('không-phải-ngày')).toBeNull();
  });

  it('đọc được ngày ISO', () => {
    expect(parseCaseStockIssueFrom(' 2026-12-21 ')?.toISOString()).toBe(
      '2026-12-21T00:00:00.000Z',
    );
  });
});

describe('aggregateCaseStockLines', () => {
  it('gộp theo mã không phân biệt hoa thường, cộng số lượng', () => {
    const lines = aggregateCaseStockLines([
      part('PT-000001', '1.5'),
      part(' pt-000001 ', 2),
      part('PT-000002', 1, { unitName: null, productName: null }),
    ]);
    expect(lines).toEqual([
      {
        itemCode: 'PT-000001',
        itemName: 'Tên PT-000001',
        unit: 'Cái',
        qty: 3.5,
      },
      { itemCode: 'PT-000002', itemName: 'PT-000002', unit: 'Cái', qty: 1 },
    ]);
  });

  it('bỏ dòng dịch vụ, chiết khấu, không mã, đã xóa và số lượng không dương', () => {
    const lines = aggregateCaseStockLines([
      part('DV-01', 1, { productTypeCode: 'DV' }),
      part('CK-01', 1, { productTypeCode: 'ck' }),
      part(null, 1),
      part('  ', 1),
      part('PT-000003', 1, { deleted: true }),
      part('PT-000004', 0),
      part('PT-000005', null),
      part('PT-000006', -2),
      part('VT-000001', 1, { productTypeCode: 'VT' }),
      part('X-01', 1, { productTypeCode: null }),
    ]);
    expect(lines.map((l) => l.itemCode)).toEqual(['VT-000001', 'X-01']);
  });

  it('lấy mô tả làm tên khi dòng không có tên hàng', () => {
    const [line] = aggregateCaseStockLines([
      part('PT-000007', 1, { productName: ' ', description: 'Má phanh' }),
    ]);
    expect(line.itemName).toBe('Má phanh');
  });
});

describe('planCaseStockIssue', () => {
  it('chưa đặt ngày bật thì không làm gì, kể cả khi đã có phiếu xuất', () => {
    expect(planCaseStockIssue(input({ enabledFrom: null })).action).toBe(
      'NONE',
    );
    expect(
      planCaseStockIssue(
        input({
          enabledFrom: null,
          caseStatus: 'CANCELLED',
          existing: { status: 'POSTED', lines: [] },
        }),
      ).action,
    ).toBe('NONE');
  });

  it('phiếu tạo trước ngày bật thì không trừ kho', () => {
    const plan = planCaseStockIssue(
      input({ caseCreatedAt: new Date('2026-12-20T23:59:59Z') }),
    );
    expect(plan).toEqual({ action: 'NONE', lines: [] });
  });

  it.each(['INTAKE', 'QUOTED'])('phiếu %s chưa trừ kho', (caseStatus) => {
    expect(planCaseStockIssue(input({ caseStatus })).action).toBe('NONE');
  });

  it('sang Đang sửa, chưa có phiếu xuất: tạo với dòng đã gộp', () => {
    const plan = planCaseStockIssue(
      input({ lines: [part('PT-000001', 2), part('PT-000001', 1)] }),
    );
    expect(plan.action).toBe('CREATE');
    expect(plan.lines).toEqual([
      { itemCode: 'PT-000001', itemName: 'Tên PT-000001', unit: 'Cái', qty: 3 },
    ]);
  });

  it('Đang sửa mà không có dòng phụ tùng: không tạo phiếu', () => {
    const plan = planCaseStockIssue(
      input({ lines: [part('DV-01', 1, { productTypeCode: 'DV' })] }),
    );
    expect(plan.action).toBe('NONE');
  });

  it('chạy lại khi dòng không đổi: phiếu đã ghi sổ giữ nguyên, phiếu nháp chờ được thử ghi sổ lại', () => {
    const plan = (status: string) =>
      planCaseStockIssue(
        input({
          existing: {
            status,
            lines: [{ itemCode: 'pt-000001', qty: '2.000' }],
          },
        }),
      );
    expect(plan('POSTED').action).toBe('NONE');
    expect(plan('DRAFT')).toEqual({
      action: 'RETRY',
      lines: [expect.objectContaining({ itemCode: 'PT-000001', qty: 2 })],
    });
  });

  it('sửa số lượng, thêm hoặc bớt mã khi Đang sửa: thay phiếu xuất', () => {
    const existing = {
      status: 'POSTED',
      lines: [{ itemCode: 'PT-000001', qty: 2 }],
    };
    expect(
      planCaseStockIssue(input({ lines: [part('PT-000001', 3)], existing }))
        .action,
    ).toBe('REPLACE');
    const added = planCaseStockIssue(
      input({ lines: [part('PT-000001', 2), part('PT-000002', 1)], existing }),
    );
    expect(added.action).toBe('REPLACE');
    expect(added.lines).toHaveLength(2);
    expect(
      planCaseStockIssue(
        input({
          lines: [part('PT-000002', 2)],
          existing,
        }),
      ).action,
    ).toBe('REPLACE');
  });

  it('xóa hết dòng phụ tùng khi Đang sửa: hủy phiếu xuất', () => {
    const plan = planCaseStockIssue(
      input({
        lines: [part('PT-000001', 2, { deleted: true })],
        existing: {
          status: 'POSTED',
          lines: [{ itemCode: 'PT-000001', qty: 2 }],
        },
      }),
    );
    expect(plan).toEqual({ action: 'CANCEL', lines: [] });
  });

  it.each(['CANCELLED', 'INTAKE', 'QUOTED'])(
    'phiếu về %s: hủy phiếu xuất đang có',
    (caseStatus) => {
      const existing = {
        status: 'POSTED',
        lines: [{ itemCode: 'PT-000001', qty: 2 }],
      };
      expect(planCaseStockIssue(input({ caseStatus, existing })).action).toBe(
        'CANCEL',
      );
      expect(planCaseStockIssue(input({ caseStatus })).action).toBe('NONE');
    },
  );

  it('phiếu bị xóa: hủy phiếu xuất đang có', () => {
    const plan = planCaseStockIssue(
      input({
        caseDeleted: true,
        existing: {
          status: 'DRAFT',
          lines: [{ itemCode: 'PT-000001', qty: 2 }],
        },
      }),
    );
    expect(plan.action).toBe('CANCEL');
  });

  it('Hoàn thành giữ nguyên phiếu xuất dù dòng đã khác', () => {
    const plan = planCaseStockIssue(
      input({
        caseStatus: 'COMPLETED',
        lines: [part('PT-000001', 5)],
        existing: {
          status: 'POSTED',
          lines: [{ itemCode: 'PT-000001', qty: 2 }],
        },
      }),
    );
    expect(plan.action).toBe('NONE');
  });

  it('Hoàn thành giữ phiếu xuất đã ghi sổ kể cả khi dòng phụ tùng bị xóa hết', () => {
    const plan = planCaseStockIssue(
      input({
        caseStatus: 'COMPLETED',
        lines: [],
        existing: {
          status: 'POSTED',
          lines: [{ itemCode: 'PT-000001', qty: 2 }],
        },
      }),
    );
    expect(plan.action).toBe('NONE');
  });

  it('Hoàn thành mà phiếu xuất còn nháp: vẫn khớp dòng và thử ghi sổ', () => {
    const existing = {
      status: 'DRAFT',
      lines: [{ itemCode: 'PT-000001', qty: 2 }],
    };
    expect(
      planCaseStockIssue(input({ caseStatus: 'COMPLETED', existing })).action,
    ).toBe('RETRY');
    expect(
      planCaseStockIssue(
        input({
          caseStatus: 'COMPLETED',
          lines: [part('PT-000001', 5)],
          existing,
        }),
      ).action,
    ).toBe('REPLACE');
  });

  it('Hoàn thành mà chưa có phiếu xuất: tạo', () => {
    expect(planCaseStockIssue(input({ caseStatus: 'COMPLETED' })).action).toBe(
      'CREATE',
    );
  });

  it('mở lại Hoàn thành về Đang sửa không hoàn kho khi dòng không đổi', () => {
    const plan = planCaseStockIssue(
      input({
        existing: {
          status: 'POSTED',
          lines: [{ itemCode: 'PT-000001', qty: 2 }],
        },
      }),
    );
    expect(plan.action).toBe('NONE');
  });
});
