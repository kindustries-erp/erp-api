import { ForbiddenException } from '@nestjs/common';
import { BRANCH_HEADER } from '@/v2/core/platform/branches';
import {
  BranchScopeRequest,
  enforceBranchScope,
} from './branch-scope.enforcer';

const DT = '11111111-1111-4111-8111-111111111111';
const PQ = '22222222-2222-4222-8222-222222222222';
const restricted = { restricted: true, branchIds: [DT] };
const noLookup = jest.fn().mockResolvedValue(null);
const req = (over: Partial<BranchScopeRequest> = {}): BranchScopeRequest => ({
  headers: {},
  query: {},
  params: {},
  ...over,
});

describe('enforceBranchScope', () => {
  it('quyền toàn công ty: không đụng request', async () => {
    const r = req();
    await enforceBranchScope(
      r,
      { restricted: false, branchIds: [] },
      undefined,
      noLookup,
    );
    expect(r.headers[BRANCH_HEADER]).toBeUndefined();
    expect(r.rbacBranchScope).toBeUndefined();
  });

  it('quyền giới hạn mà route chưa đánh dấu thì từ chối', async () => {
    await expect(
      enforceBranchScope(req(), restricted, undefined, noLookup),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('không gửi chi nhánh: ép header và query về chi nhánh được phép', async () => {
    const r = req({ query: { page: '1' } });
    await enforceBranchScope(
      r,
      restricted,
      { queryParam: 'branchId' },
      noLookup,
    );
    expect(r.headers[BRANCH_HEADER]).toBe(DT);
    expect(r.query).toEqual({ page: '1', branchId: DT });
    expect(r.rbacBranchScope).toEqual({ restricted: true, branchIds: [DT] });
  });

  it('header, query hoặc body trỏ chi nhánh khác thì từ chối', async () => {
    await expect(
      enforceBranchScope(
        req({ headers: { [BRANCH_HEADER]: PQ } }),
        restricted,
        {},
        noLookup,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      enforceBranchScope(
        req({ query: { branch_id: PQ } }),
        restricted,
        { queryParam: 'branch_id' },
        noLookup,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      enforceBranchScope(
        req({ body: { branchIds: [DT, PQ] } }),
        restricted,
        {},
        noLookup,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      enforceBranchScope(
        req({ body: { branchId: DT } }),
        restricted,
        {},
        noLookup,
      ),
    ).resolves.toBeUndefined();
  });

  it('route có :id: bản ghi phải thuộc chi nhánh được phép', async () => {
    const options = { record: { table: 'finance_invoices' } };
    const r = () => req({ params: { id: 'x' } });
    await expect(
      enforceBranchScope(r(), restricted, options, () =>
        Promise.resolve({ branchId: PQ, branchIds: [PQ] }),
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      enforceBranchScope(r(), restricted, options, () =>
        Promise.resolve({ branchId: null, branchIds: [] }),
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      enforceBranchScope(r(), restricted, options, () =>
        Promise.resolve({ branchId: null, branchIds: [PQ, DT] }),
      ),
    ).resolves.toBeUndefined();
    await expect(
      enforceBranchScope(r(), restricted, options, noLookup),
    ).resolves.toBeUndefined();
  });

  it('dòng con trong body trỏ chi nhánh khác thì từ chối', async () => {
    await expect(
      enforceBranchScope(
        req({ body: { lines: [{ branchId: DT }, { branchId: PQ }] } }),
        restricted,
        {},
        noLookup,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('sửa hàng loạt: mọi id trong body phải thuộc chi nhánh được phép', async () => {
    const options = {
      record: { table: 'finance_invoices', bodyIdsKey: 'ids' },
    };
    const lookup = (_t: string, id: string) =>
      Promise.resolve({ branchId: id === 'a' ? DT : PQ, branchIds: [] });
    await expect(
      enforceBranchScope(
        req({ body: { ids: ['a'] } }),
        restricted,
        options,
        lookup,
      ),
    ).resolves.toBeUndefined();
    await expect(
      enforceBranchScope(
        req({ body: { ids: ['a', 'b'] } }),
        restricted,
        options,
        lookup,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});
