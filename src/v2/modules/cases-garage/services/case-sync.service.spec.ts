import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { CaseOrigin } from '../entities/case-garage.enums';
import { CaseSyncService } from './case-sync.service';

jest.mock('../helpers/case-response.mapper', () => ({
  toCaseResponse: (c: unknown) => c,
}));

const synced = {
  id: 'id1',
  origin: CaseOrigin.KGARA_SYNC,
  externalId: 'EXT1',
  branchExternalId: 'DV1',
  accountKey: 'OJ',
};

function setup(found: object = synced) {
  const dataSource = { manager: { name: 'default' } };
  const cases = {
    findOwned: jest.fn().mockResolvedValue(found),
    reload: jest.fn().mockResolvedValue({ id: 'fresh' }),
  };
  const legacy = {
    startAll: jest.fn().mockReturnValue({ status: 'running' }),
    status: jest.fn().mockReturnValue({ status: 'idle' }),
    syncDetail: jest.fn().mockResolvedValue(undefined),
    branchNames: jest.fn().mockResolvedValue([]),
    enabledAccounts: jest.fn().mockReturnValue(['OJ']),
  };
  const service = new CaseSyncService(
    dataSource as never,
    cases as never,
    legacy as never,
  );
  return { service, cases, legacy, dataSource };
}

describe('CaseSyncService', () => {
  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  it('đồng bộ hàng loạt và trạng thái đi qua cổng', async () => {
    const t = setup();
    await expect(
      t.service.start({ scope: 'all', from: '2026-01-01' }),
    ).resolves.toEqual({
      status: 'running',
      enabledAccounts: ['OJ'],
      branches: [],
    });
    expect(t.legacy.startAll).toHaveBeenCalledWith({
      scope: 'all',
      from: '2026-01-01',
    });
    await expect(t.service.status()).resolves.toEqual({
      status: 'idle',
      enabledAccounts: ['OJ'],
      branches: [],
    });
  });

  it('chuyển accountKeys xuống cổng (đồng bộ riêng TK2)', async () => {
    const t = setup();
    await t.service.start({ scope: 'cases', accountKeys: ['OJ'] as never });
    expect(t.legacy.startAll).toHaveBeenCalledWith(
      expect.objectContaining({ scope: 'cases', accountKeys: ['OJ'] }),
    );
  });

  it('trạng thái kèm tên các chi nhánh được nhắc tới', async () => {
    const t = setup();
    const current = { branchExternalId: 'DV1', accountKey: 'MAIN' };
    const failed = { branchExternalId: 'DV2', accountKey: 'OJ' };
    const done = { branchExternalId: 'DV3', accountKey: 'MAIN', ok: true };
    t.legacy.status.mockReturnValue({
      status: 'running',
      currentBranch: current,
      failedChunks: [failed],
      results: [done],
    });
    const names = [{ ...current, name: 'CN 1', code: 'C1' }];
    t.legacy.branchNames.mockResolvedValue(names);

    const state = await t.service.status();

    expect(t.legacy.branchNames).toHaveBeenCalledWith([current, failed, done]);
    expect(state.branches).toEqual(names);
  });

  it('lỗi đọc tên chi nhánh không làm hỏng lệnh đồng bộ đã chạy', async () => {
    const t = setup();
    t.legacy.branchNames.mockRejectedValue(new Error('db'));
    await expect(t.service.start({ scope: 'cases' })).resolves.toEqual({
      status: 'running',
      enabledAccounts: ['OJ'],
      branches: [],
    });
  });

  it('một phiếu: kiểm quyền chi nhánh, dùng nguồn đã lưu, trả phiếu đọc lại', async () => {
    const t = setup();
    const out = await t.service.syncCase('B1', 'id1');
    expect(t.cases.findOwned).toHaveBeenCalledWith(
      t.dataSource.manager,
      'B1',
      'id1',
    );
    expect(t.legacy.syncDetail).toHaveBeenCalledWith('DV1', 'EXT1', 'OJ');
    expect(out.data).toEqual({ id: 'fresh' });
  });

  it('ngoài chi nhánh thì không gọi KGara', async () => {
    const t = setup();
    t.cases.findOwned.mockRejectedValue(new NotFoundException());
    await expect(t.service.syncCase('B2', 'id1')).rejects.toThrow(
      NotFoundException,
    );
    expect(t.legacy.syncDetail).not.toHaveBeenCalled();
  });

  it.each([
    [{ ...synced, origin: CaseOrigin.NATIVE }],
    [{ ...synced, externalId: null }],
  ])('phiếu không có nguồn KGara trả 400', async (found) => {
    const t = setup(found);
    await expect(t.service.syncCase(undefined, 'id1')).rejects.toThrow(
      BadRequestException,
    );
    expect(t.legacy.syncDetail).not.toHaveBeenCalled();
  });

  it('lỗi KGara trả 502, không lộ nội dung gốc', async () => {
    const t = setup();
    t.legacy.syncDetail.mockRejectedValue(new Error('token abc'));
    const error = await t.service
      .syncCase(undefined, 'id1')
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BadGatewayException);
    expect((error as Error).message).not.toContain('abc');
    expect(t.cases.reload).not.toHaveBeenCalled();
  });

  it('lỗi HTTP có sẵn giữ nguyên', async () => {
    const t = setup();
    t.legacy.syncDetail.mockRejectedValue(new ConflictException('bận'));
    await expect(t.service.syncCase(undefined, 'id1')).rejects.toThrow('bận');
  });
});
