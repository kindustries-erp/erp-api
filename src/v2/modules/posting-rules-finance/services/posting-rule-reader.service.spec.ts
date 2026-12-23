import { InternalServerErrorException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { PostingRuleReaderService } from './posting-rule-reader.service';

const base = ['T0001', 'T0002', 'T0003', '131', '331'].map((accountCode) => ({
  id: `id-${accountCode}`,
  accountCode,
}));

const managerOf = (
  defaults: object[],
  split: object[],
  details: object[] = [],
) => {
  const find = jest.fn((options: { where: object }) =>
    Promise.resolve(
      Array.isArray(options.where)
        ? defaults
        : 'parentId' in options.where
          ? details
          : split,
    ),
  );
  return {
    manager: { getRepository: () => ({ find }) } as unknown as EntityManager,
    find,
  };
};

describe('PostingRuleReaderService.defaults', () => {
  const service = new PostingRuleReaderService();

  it('trả tài khoản tạm, công nợ và danh sách tài khoản gốc đã tách', async () => {
    const { manager, find } = managerOf(
      base,
      [{ id: 'id-1561' }],
      [{ parentId: 'id-156' }, { parentId: 'id-156' }],
    );
    await expect(service.defaults(manager)).resolves.toEqual({
      tempCashId: 'id-T0001',
      tempSaleId: 'id-T0002',
      tempPurchaseId: 'id-T0003',
      receivableId: 'id-131',
      payableId: 'id-331',
      bookTransferId: null,
      tempAccountIds: ['id-T0001', 'id-T0002', 'id-T0003'],
      splitAccountIds: ['id-1561'],
      parentAccountIds: ['id-156'],
    });
    expect(find).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { isDeleted: false, isPostable: false },
      }),
    );
  });

  it('chưa tách tài khoản nào thì danh sách rỗng', async () => {
    const { manager } = managerOf(base, []);
    expect((await service.defaults(manager)).splitAccountIds).toEqual([]);
  });

  it('có 1388 thì trả TK chuyển giữa sổ; thiếu thì null, không báo lỗi', async () => {
    const withTransfer = managerOf(
      [...base, { id: 'id-1388', accountCode: '1388' }],
      [],
    );
    expect((await service.defaults(withTransfer.manager)).bookTransferId).toBe(
      'id-1388',
    );
  });

  it('báo lỗi khi thiếu tài khoản mặc định', async () => {
    const { manager } = managerOf(base.slice(1), []);
    await expect(service.defaults(manager)).rejects.toBeInstanceOf(
      InternalServerErrorException,
    );
  });
});
