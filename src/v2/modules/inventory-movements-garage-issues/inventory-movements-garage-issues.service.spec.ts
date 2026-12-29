import { BadRequestException } from '@nestjs/common';
import { InventoryMovementsGarageIssuesService } from './inventory-movements-garage-issues.service';

const CASE_ID = '11111111-1111-4111-8111-111111111111';

const build = (header: Record<string, unknown> = {}) => {
  const issue = {
    id: 'i1',
    voucherNo: 'GSI-1',
    voucherDate: new Date('2026-12-22'),
    status: 'DRAFT',
    partnerName: null,
    branchId: null,
    totalAmount: '0',
    remarks: null,
    createdAt: new Date('2026-12-22'),
    sourceType: null,
    sourceId: null,
    extraData: {},
    ...header,
  };
  const query = {
    findAll: jest.fn().mockResolvedValue({
      items: [issue],
      pagination: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
    }),
    findOne: jest.fn().mockResolvedValue({ header: issue, lines: [] }),
    sourceCodes: jest
      .fn()
      .mockResolvedValue(new Map([[CASE_ID, 'GR-PDV2612-0001']])),
    nextVoucherNo: jest.fn().mockResolvedValue('GSI-2'),
  };
  const command = {
    createDraft: jest.fn().mockResolvedValue({ id: 'i1' }),
    updateDraft: jest.fn(),
    transition: jest.fn(),
    softDelete: jest.fn(),
  };
  const bus = { publish: jest.fn() };
  const caseWarehouse = { change: jest.fn().mockResolvedValue('i2') };
  const service = new InventoryMovementsGarageIssuesService(
    query as never,
    command as never,
    bus as never,
    caseWarehouse as never,
  );
  return { service, query, command, bus, caseWarehouse };
};

const actor = { id: 'u1', roles: [] };

describe('InventoryMovementsGarageIssuesService', () => {
  it('list: trả DTO kèm mã phiếu dịch vụ nguồn và lý do chờ', async () => {
    const { service } = build({
      sourceType: 'GARAGE_CASE',
      sourceId: CASE_ID,
      extraData: {
        pending: { reason: 'INSUFFICIENT_STOCK', itemCodes: ['PT-1'] },
      },
    });
    const { items, pagination } = await service.list({} as never);
    expect(pagination.total).toBe(1);
    expect(items[0]).toMatchObject({
      id: 'i1',
      sourceType: 'GARAGE_CASE',
      sourceId: CASE_ID,
      sourceCode: 'GR-PDV2612-0001',
      pendingReason: 'INSUFFICIENT_STOCK',
      pendingItemCodes: ['PT-1'],
    });
  });

  it('findOne: phiếu tạo tay không có nguồn, không có lý do chờ', async () => {
    const { service } = build();
    expect(await service.findOne('i1')).toMatchObject({
      sourceId: null,
      sourceCode: null,
      pendingReason: null,
      lines: [],
    });
  });

  it('update: phiếu tạo tay sửa được', async () => {
    const { service, command } = build();
    await service.update('i1', { remarks: 'x' });
    expect(command.updateDraft).toHaveBeenCalledWith('i1', { remarks: 'x' });
  });

  it('update: phiếu sinh từ phiếu dịch vụ không cho sửa tay', async () => {
    const { service, command } = build({
      sourceType: 'GARAGE_CASE',
      sourceId: CASE_ID,
    });
    await expect(service.update('i1', { lines: [] })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(command.updateDraft).not.toHaveBeenCalled();
  });

  it('cancel và remove: phiếu sinh từ phiếu dịch vụ không cho hủy hay xóa tay', async () => {
    const { service, command, bus } = build({
      sourceType: 'GARAGE_CASE',
      sourceId: CASE_ID,
    });
    await expect(service.cancel('i1', actor, 'nhầm')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(service.remove('i1')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(command.transition).not.toHaveBeenCalled();
    expect(command.softDelete).not.toHaveBeenCalled();
    expect(bus.publish).not.toHaveBeenCalled();
  });

  it('post: phiếu sinh từ phiếu dịch vụ vẫn ghi sổ tay được; remove phiếu tạo tay xóa mềm', async () => {
    const sourced = build({ sourceType: 'GARAGE_CASE', sourceId: CASE_ID });
    await sourced.service.post('i1', actor);
    expect(sourced.command.transition).toHaveBeenCalledWith(
      'i1',
      'post',
      actor,
    );
    const manual = build();
    await manual.service.remove('i1');
    expect(manual.command.softDelete).toHaveBeenCalledWith('i1');
  });

  it('post và cancel: xong lệnh mới báo hạch toán nhóm STOCK', async () => {
    const { service, command, bus } = build();
    await service.post('i1', actor);
    await service.cancel('i1', actor, 'nhầm');
    expect(command.transition.mock.calls).toEqual([
      ['i1', 'post', actor],
      ['i1', 'cancel', actor, 'nhầm'],
    ]);
    expect(bus.publish).toHaveBeenCalledTimes(2);
    expect(bus.publish.mock.calls[0][0][0]).toEqual({
      type: 'DOCUMENT_CHANGED',
      scope: 'STOCK',
      ids: ['i1'],
      actorId: 'u1',
    });
  });

  it('post lỗi (thiếu tồn) thì không báo hạch toán', async () => {
    const { service, command, bus } = build();
    command.transition.mockRejectedValueOnce(new BadRequestException('thiếu'));
    await expect(service.post('i1', actor)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(bus.publish).not.toHaveBeenCalled();
  });
});
