import {
  ApprovalInboxDocType,
  GARAGE_CASHFLOW_VOUCHER_SOURCE,
  GARAGE_PROCUREMENT_ORDER_SOURCE,
  JOURNAL_ENTRY_SOURCE,
  GARAGE_PROCUREMENT_REQUEST_SOURCE,
} from '../config/approvals-inbox.config';
import {
  SqlApprovalInboxSource,
  type SqlApprovalInboxSourceConfig,
} from './sql-approval-inbox.source';

const USER = '11111111-1111-4111-8111-111111111111';
const BRANCH = '22222222-2222-4222-8222-222222222222';

function setup(config: SqlApprovalInboxSourceConfig, rows: unknown[] = []) {
  const query = jest.fn(async () => rows);
  const source = new SqlApprovalInboxSource({ query: query as never }, config);
  const lastCall = () => {
    const [sql, params] = query.mock.calls.at(-1) as unknown as [
      string,
      unknown[],
    ];
    return { sql, params };
  };
  return { source, query, lastCall };
}

describe('SqlApprovalInboxSource', () => {
  describe.each([
    ['đề nghị mua Garage', GARAGE_PROCUREMENT_REQUEST_SOURCE],
    ['đơn mua Garage', GARAGE_PROCUREMENT_ORDER_SOURCE],
  ])('%s', (_name, config) => {
    it('đếm chứng từ chờ duyệt: chỉ định tôi hoặc không chỉ định, không do tôi tạo', async () => {
      const { source, lastCall } = setup(config, [{ count: 3 }]);

      await expect(source.count({ userId: USER })).resolves.toBe(3);

      const { sql, params } = lastCall();
      expect(sql).toContain(`FROM ${config.table} h`);
      expect(sql).toContain('h.is_deleted = false');
      expect(sql).toContain('h.status = $1');
      expect(sql).toContain(
        '(h.approver_id IS NULL OR h.approver_id = $2::uuid)',
      );
      expect(sql).toContain(
        '(h.created_by IS NULL OR h.created_by <> $2::uuid)',
      );
      expect(params).toEqual(['PENDING_APPROVAL', USER]);
    });

    it('không lọc theo chi nhánh đang chọn (giống danh sách gốc)', async () => {
      const { source, lastCall } = setup(config, [{ count: 0 }]);

      await source.count({ userId: USER, branchId: BRANCH });

      const { sql, params } = lastCall();
      expect(sql).not.toContain('branch_id =');
      expect(params).toEqual(['PENDING_APPROVAL', USER]);
    });

    it('danh sách mới nhất trước, có giới hạn', async () => {
      const { source, lastCall } = setup(config);

      await source.list({ userId: USER }, 200);

      const { sql, params } = lastCall();
      expect(sql).toContain('ORDER BY submitted_at DESC, h.id DESC LIMIT $3');
      expect(params).toEqual(['PENDING_APPROVAL', USER, 200]);
    });
  });

  describe('bút toán chờ duyệt', () => {
    it('không lọc theo người duyệt hay người tạo', async () => {
      const { source, lastCall } = setup(JOURNAL_ENTRY_SOURCE, [{ count: 5 }]);

      await expect(source.count({ userId: USER })).resolves.toBe(5);

      const { sql, params } = lastCall();
      expect(sql).not.toContain('approver_id');
      expect(sql).not.toContain('created_by');
      expect(params).toEqual(['PENDING']);
    });

    it('lọc chi nhánh như Nhật ký chung: chưa gắn chi nhánh thì hiện ở mọi nơi', async () => {
      const { source, lastCall } = setup(JOURNAL_ENTRY_SOURCE, [{ count: 1 }]);

      await source.count({ userId: USER, branchId: BRANCH });

      const { sql, params } = lastCall();
      expect(sql).toContain(
        '(cardinality(h.branch_ids) = 0 OR $2::uuid = ANY(h.branch_ids))',
      );
      expect(params).toEqual(['PENDING', BRANCH]);
    });

    it('quyền duyệt giới hạn chi nhánh: chỉ lấy đúng các chi nhánh đó, bỏ bút toán chưa gán', async () => {
      const { source, lastCall } = setup(JOURNAL_ENTRY_SOURCE, [{ count: 1 }]);

      await source.count({
        userId: USER,
        branchId: 'b-other',
        strictBranchIds: [BRANCH],
      });

      const { sql, params } = lastCall();
      expect(sql).toContain('h.branch_ids && $2::uuid[]');
      expect(sql).not.toContain('cardinality(h.branch_ids) = 0 OR');
      expect(params).toEqual(['PENDING', [BRANCH]]);
    });
  });

  describe('phiếu thu chi Garage', () => {
    it('chỉ tính trạng thái Chờ, không tính Dự chi', async () => {
      const { source, lastCall } = setup(GARAGE_CASHFLOW_VOUCHER_SOURCE, []);

      await source.list({ userId: USER }, 50);

      const { sql, params } = lastCall();
      expect(sql).toContain('h.status = $1');
      expect(sql).not.toContain('EXPECTED');
      expect(params).toEqual(['PENDING', 50]);
    });

    it('lọc theo chi nhánh đang chọn', async () => {
      const { source, lastCall } = setup(GARAGE_CASHFLOW_VOUCHER_SOURCE, []);

      await source.list({ userId: USER, branchId: BRANCH }, 50);

      const { sql, params } = lastCall();
      expect(sql).toContain('h.branch_id = $2::uuid');
      expect(sql).toContain('LIMIT $3');
      expect(params).toEqual(['PENDING', BRANCH, 50]);
    });

    it('người gửi lấy từ chuỗi created_by, không có id người dùng', async () => {
      const { source } = setup(GARAGE_CASHFLOW_VOUCHER_SOURCE, [
        {
          id: 'pc-1',
          doc_no: 'PC-0045',
          requester_id: null,
          requester_name: 'Mai',
          approver_id: null,
          submitted_at: '2026-12-21T02:00:00.000Z',
        },
      ]);

      const [item] = await source.list({ userId: USER }, 10);

      expect(item).toMatchObject({
        docType: ApprovalInboxDocType.GARAGE_CASHFLOW_VOUCHER,
        requesterId: null,
        requesterName: 'Mai',
        approverId: null,
      });
    });
  });

  it('quy dòng DB về hình dạng chung của hộp duyệt', async () => {
    const { source } = setup(GARAGE_PROCUREMENT_REQUEST_SOURCE, [
      {
        id: 'pr-1',
        doc_no: 'PR-0012',
        summary: 'Dầu máy',
        amount: '3200000.00',
        requester_id: 'u-lan',
        requester_name: null,
        branch_id: BRANCH,
        branch_name: 'Phú Quốc',
        submitted_at: new Date('2026-12-22T03:00:00.000Z'),
        approver_id: USER,
      },
    ]);

    await expect(source.list({ userId: USER }, 10)).resolves.toEqual([
      {
        docType: ApprovalInboxDocType.GARAGE_PROCUREMENT_REQUEST,
        id: 'pr-1',
        docNo: 'PR-0012',
        summary: 'Dầu máy',
        amount: 3200000,
        requesterId: 'u-lan',
        requesterName: null,
        branchId: BRANCH,
        branchName: 'Phú Quốc',
        submittedAt: '2026-12-22T03:00:00.000Z',
        approverId: USER,
      },
    ]);
  });

  it('số tiền trống thì trả null, không thành 0', async () => {
    const { source } = setup(GARAGE_PROCUREMENT_REQUEST_SOURCE, [
      { id: 'pr-2', amount: null, submitted_at: '2026-12-22T03:00:00.000Z' },
    ]);

    const [item] = await source.list({ userId: USER }, 10);

    expect(item.amount).toBeNull();
  });

  it('bảng trống thì đếm bằng 0', async () => {
    const { source } = setup(GARAGE_PROCUREMENT_ORDER_SOURCE, []);

    await expect(source.count({ userId: USER })).resolves.toBe(0);
  });
});
