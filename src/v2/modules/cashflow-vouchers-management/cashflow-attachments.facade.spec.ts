import { ForbiddenException, NotFoundException } from '@nestjs/common';

import { ErpAction } from '@/v2/core/platform/rbac';

import { CashflowAttachmentsFacade } from './cashflow-attachments.facade';

const OWNER = 'CASHFLOW_MANAGEMENT_VOUCHER';
const caller = { userId: 'u1', branchId: 'b1' };

describe('CashflowAttachmentsFacade', () => {
  const setup = (source: 'BANK' | 'CASH' = 'BANK') => {
    const files = {
      listForOwner: jest.fn().mockResolvedValue([]),
      uploadForOwner: jest.fn().mockResolvedValue([]),
      downloadUrlForOwner: jest.fn().mockResolvedValue({ url: 'u' }),
      downloadContentForOwner: jest.fn().mockResolvedValue({}),
      deleteForOwner: jest.fn().mockResolvedValue({}),
    };
    const query = { sourceTypeOf: jest.fn().mockResolvedValue(source) };
    const access = { assertSource: jest.fn().mockResolvedValue(undefined) };
    const facade = new CashflowAttachmentsFacade(
      files as never,
      query as never,
      access as never,
    );
    const calls = {
      list: () => facade.list(caller, 'v1'),
      downloadUrl: () => facade.downloadUrl(caller, 'v1', 'a1'),
      content: () => facade.content(caller, 'v1', 'a1'),
      upload: () => facade.upload(caller, 'v1', undefined),
      remove: () => facade.remove(caller, 'v1', 'a1'),
    };
    return { files, query, access, calls };
  };
  const untouched = (files: Record<string, jest.Mock>) =>
    Object.values(files).forEach((fn) => expect(fn).not.toHaveBeenCalled());

  it.each([
    ['list', ErpAction.READ],
    ['downloadUrl', ErpAction.READ],
    ['content', ErpAction.READ],
    ['upload', ErpAction.UPDATE],
    ['remove', ErpAction.UPDATE],
  ] as const)('%s kiểm chi nhánh và quyền %s theo nguồn', async (name, act) => {
    const { calls, query, access } = setup('CASH');
    await calls[name]();
    expect(query.sourceTypeOf).toHaveBeenCalledWith('v1', 'b1');
    expect(access.assertSource).toHaveBeenCalledWith('u1', 'CASH', act);
  });

  it.each(['list', 'downloadUrl', 'content', 'upload', 'remove'] as const)(
    '%s: sai nguồn thì 403, sai chi nhánh thì 404, không đụng kho tệp',
    async (name) => {
      const denied = setup();
      denied.access.assertSource.mockRejectedValue(new ForbiddenException());
      await expect(denied.calls[name]()).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      untouched(denied.files);

      const outside = setup();
      outside.query.sourceTypeOf.mockRejectedValue(new NotFoundException());
      await expect(outside.calls[name]()).rejects.toBeInstanceOf(
        NotFoundException,
      );
      untouched(outside.files);
    },
  );

  it('upload mặc định nhóm KHAC, kèm người tải; tải về mặc định không inline', async () => {
    const { calls, files } = setup();
    await calls.upload();
    await calls.downloadUrl();
    await calls.remove();
    expect(files.uploadForOwner).toHaveBeenCalledWith({
      ownerType: OWNER,
      ownerId: 'v1',
      files: [],
      category: 'KHAC',
      userId: 'u1',
    });
    expect(files.downloadUrlForOwner).toHaveBeenCalledWith(
      OWNER,
      'v1',
      'a1',
      false,
    );
    expect(files.deleteForOwner).toHaveBeenCalledWith(OWNER, 'v1', 'a1', 'u1');
  });
});
