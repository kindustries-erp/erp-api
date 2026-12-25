import type {
  ApprovalInboxItem,
  ApprovalInboxSource,
} from '@/v2/core/engines/approval';
import type { RbacAccessService } from '@/v2/core/platform/rbac';
import type { ApprovalActorService } from '@/v2/modules/approval-management/services/approval-actor.service';
import { ApprovalsInboxService } from './approvals-inbox.service';
import { APPROVAL_INBOX_SOURCE_LIMIT } from './config/approvals-inbox.config';

const CTX = { userId: 'u-me', branchId: 'b-1' };

function item(
  docType: string,
  id: string,
  submittedAt: string,
  extra: Partial<ApprovalInboxItem> = {},
): ApprovalInboxItem {
  return {
    docType,
    id,
    docNo: id.toUpperCase(),
    summary: null,
    amount: null,
    requesterId: null,
    requesterName: null,
    branchId: null,
    branchName: null,
    submittedAt,
    approverId: null,
    ...extra,
  };
}

function source(
  docType: string,
  items: ApprovalInboxItem[],
  total = items.length,
) {
  return {
    docType,
    permissions: [{ resource: docType.toLowerCase(), action: 'approve' }],
    count: jest.fn(async () => total),
    list: jest.fn(async () => items),
  } satisfies ApprovalInboxSource;
}

function setup(
  sources: ReturnType<typeof source>[],
  allowedResources: string[],
  branchScope: Record<string, string[]> = {},
) {
  const rbac = {
    getUserPermissions: jest.fn(async () =>
      allowedResources.map((resource) => ({
        resource,
        action: 'approve',
        conditions: branchScope[resource]
          ? { branchIds: branchScope[resource] }
          : null,
      })),
    ),
  };
  const actors = {
    resolve: jest.fn(
      async () =>
        new Map([
          ['u-lan', { name: 'Lan', email: 'lan@example.com' }],
          ['u-noname', { name: null, email: 'noname@example.com' }],
        ]),
    ),
  };
  const service = new ApprovalsInboxService(
    sources,
    rbac as unknown as RbacAccessService,
    actors as unknown as ApprovalActorService,
  );
  return { service, rbac, actors };
}

describe('ApprovalsInboxService', () => {
  const pr = () =>
    source('PR', [
      item('PR', 'pr-2', '2026-12-22T03:00:00.000Z', { requesterId: 'u-lan' }),
      item('PR', 'pr-1', '2026-12-20T03:00:00.000Z'),
    ]);
  const je = () =>
    source('JE', [item('JE', 'je-1', '2026-12-21T03:00:00.000Z')]);

  describe('quyền duyệt giới hạn chi nhánh', () => {
    it('nguồn bị giới hạn nhận strictBranchIds dù client không gửi chi nhánh; nguồn khác giữ nguyên', async () => {
      const sources = [pr(), je()];
      const { service } = setup(sources, ['pr', 'je'], { je: ['b-dt'] });

      await service.count({ userId: 'u-me' });

      expect(sources[0].count).toHaveBeenCalledWith({ userId: 'u-me' });
      expect(sources[1].count).toHaveBeenCalledWith({
        userId: 'u-me',
        strictBranchIds: ['b-dt'],
      });
    });

    it('chi nhánh client gửi chỉ được dùng khi nằm trong phạm vi được cấp', async () => {
      const sources = [je()];
      const { service } = setup(sources, ['je'], { je: ['b-dt', 'b-lvl'] });

      await service.list({ userId: 'u-me', branchId: 'b-pq' }, {});
      expect(sources[0].count).toHaveBeenNthCalledWith(1, {
        userId: 'u-me',
        branchId: 'b-pq',
        strictBranchIds: ['b-dt', 'b-lvl'],
      });

      await service.list({ userId: 'u-me', branchId: 'b-lvl' }, {});
      expect(sources[0].count).toHaveBeenNthCalledWith(2, {
        userId: 'u-me',
        branchId: 'b-lvl',
        strictBranchIds: ['b-lvl'],
      });
    });
  });

  describe('list', () => {
    it('gộp các nguồn, mới nhất trước, kèm phân trang chuẩn v2', async () => {
      const { service } = setup([pr(), je()], ['pr', 'je']);

      const res = await service.list(CTX, { page: 1, pageSize: 20 });

      expect(res.items.map((i) => i.id)).toEqual(['pr-2', 'je-1', 'pr-1']);
      expect(res.pagination).toMatchObject({
        page: 1,
        pageSize: 20,
        total: 3,
        totalPages: 1,
        next: null,
      });
      expect(res.extraData).toEqual({
        truncatedTypes: [],
        sourceLimit: APPROVAL_INBOX_SOURCE_LIMIT,
      });
    });

    it('phân trang trên danh sách đã gộp', async () => {
      const { service } = setup([pr(), je()], ['pr', 'je']);

      const res = await service.list(CTX, { page: 2, pageSize: 2 });

      expect(res.items.map((i) => i.id)).toEqual(['pr-1']);
      expect(res.pagination).toMatchObject({ total: 3, totalPages: 2 });
    });

    it('nguồn không có quyền duyệt thì không truy vấn', async () => {
      const prSource = pr();
      const jeSource = je();
      const { service } = setup([prSource, jeSource], ['je']);

      const res = await service.list(CTX, {});

      expect(res.items.map((i) => i.docType)).toEqual(['JE']);
      expect(prSource.count).not.toHaveBeenCalled();
      expect(prSource.list).not.toHaveBeenCalled();
    });

    it('không có quyền duyệt loại nào thì trả rỗng, không ném lỗi', async () => {
      const { service, actors } = setup([pr(), je()], []);

      const res = await service.list(CTX, {});

      expect(res.items).toEqual([]);
      expect(res.pagination.total).toBe(0);
      expect(actors.resolve).not.toHaveBeenCalled();
    });

    it('lọc theo loại chứng từ', async () => {
      const prSource = pr();
      const { service } = setup([prSource, je()], ['pr', 'je']);

      const res = await service.list(CTX, { docType: 'JE' as never });

      expect(res.items.map((i) => i.id)).toEqual(['je-1']);
      expect(prSource.list).not.toHaveBeenCalled();
    });

    it('lọc loại mà người xem không có quyền thì rỗng', async () => {
      const { service } = setup([pr(), je()], ['je']);

      const res = await service.list(CTX, { docType: 'PR' as never });

      expect(res.items).toEqual([]);
    });

    it('báo loại bị cắt khi số chờ duyệt vượt giới hạn của nguồn', async () => {
      const { service } = setup(
        [source('JE', [item('JE', 'je-1', '2026-12-21T03:00:00.000Z')], 250)],
        ['je'],
      );

      const res = await service.list(CTX, {});

      expect(res.extraData.truncatedTypes).toEqual(['JE']);
      expect(res.pagination.total).toBe(1);
    });

    it('truyền người xem, chi nhánh và giới hạn xuống nguồn', async () => {
      const prSource = pr();
      const { service } = setup([prSource], ['pr']);

      await service.list(CTX, {});

      expect(prSource.count).toHaveBeenCalledWith(CTX);
      expect(prSource.list).toHaveBeenCalledWith(
        CTX,
        APPROVAL_INBOX_SOURCE_LIMIT,
      );
    });

    it('điền tên người gửi từ id; thiếu tên thì dùng email; có sẵn tên thì giữ', async () => {
      const { service, actors } = setup(
        [
          source('PR', [
            item('PR', 'a', '2026-12-22T05:00:00.000Z', {
              requesterId: 'u-lan',
            }),
            item('PR', 'b', '2026-12-22T04:00:00.000Z', {
              requesterId: 'u-noname',
            }),
            item('PR', 'c', '2026-12-22T03:00:00.000Z', {
              requesterName: 'Mai',
            }),
            item('PR', 'd', '2026-12-22T02:00:00.000Z', {
              requesterId: 'u-gone',
            }),
          ]),
        ],
        ['pr'],
      );

      const res = await service.list(CTX, {});

      expect(res.items.map((i) => i.requesterName)).toEqual([
        'Lan',
        'noname@example.com',
        'Mai',
        null,
      ]);
      expect(actors.resolve).toHaveBeenCalledWith([
        'u-lan',
        'u-noname',
        'u-gone',
      ]);
    });
  });

  describe('count', () => {
    it('trả tổng, số theo loại và các loại được quyền duyệt', async () => {
      const { service } = setup(
        [pr(), source('PO', []), source('JE', [], 130)],
        ['pr', 'po', 'je'],
      );

      await expect(service.count(CTX)).resolves.toEqual({
        total: 132,
        byType: { PR: 2, PO: 0, JE: 130 },
        types: ['PR', 'PO', 'JE'],
      });
    });

    it('không lộ số đếm của loại không có quyền duyệt', async () => {
      const prSource = pr();
      const { service } = setup([prSource, source('JE', [], 130)], ['je']);

      const res = await service.count(CTX);

      expect(res).toEqual({ total: 130, byType: { JE: 130 }, types: ['JE'] });
      expect(prSource.count).not.toHaveBeenCalled();
    });

    it('không có quyền nào thì tổng bằng 0 và không có loại nào', async () => {
      const { service } = setup([pr(), je()], []);

      await expect(service.count(CTX)).resolves.toEqual({
        total: 0,
        byType: {},
        types: [],
      });
    });
  });
});
