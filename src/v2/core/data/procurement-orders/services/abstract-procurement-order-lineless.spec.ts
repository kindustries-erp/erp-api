import { BadRequestException } from '@nestjs/common';
import { ApprovalEventRecorder } from '../../../engines/approval/approval-event.recorder';
import { BaseProcurementOrderEntity } from '../entities/base-procurement-order.entity';
import { BaseProcurementOrderLineEntity } from '../entities/base-procurement-order-line.entity';
import { AbstractProcurementOrderCommandService } from './abstract-procurement-order-command.service';
import { assertValidOrderLines } from './procurement-order-engine.service';
import { RequestLinkPort } from './request-link.port';

class Header extends BaseProcurementOrderEntity {}
class Line extends BaseProcurementOrderLineEntity {
  orderId!: string;
}

class TestCommand extends AbstractProcurementOrderCommandService<Header, Line> {
  protected readonly headerEntity = Header;
  protected readonly lineEntity = Line;
  protected readonly lineForeignKey = 'orderId' as const;
  protected readonly docType = 'PROCUREMENT_ORDER';
  protected readonly numberPrefix = 'DMH';
}

const FREE_LINE = { lineType: 'GOODS', qtyOrdered: 2, unitPrice: 10 };

function setup(link: Partial<RequestLinkPort>) {
  const header = Object.assign(new Header(), {
    id: 'o1',
    status: 'DRAFT',
    requestId: 'pr1',
    isDeleted: false,
  });
  const manager = {
    findOne: jest.fn().mockResolvedValue(header),
    find: jest.fn().mockResolvedValue([]),
    delete: jest.fn(),
    create: jest.fn((_t: unknown, v: unknown) => v),
    save: jest.fn(async (_t: unknown, v: unknown) => v),
  };
  const dataSource = {
    transaction: (cb: (m: unknown) => Promise<unknown>) => cb(manager),
  } as never;
  const events = { record: jest.fn() } as unknown as ApprovalEventRecorder;
  const port: RequestLinkPort = {
    reserve: jest.fn().mockResolvedValue(undefined),
    release: jest.fn().mockResolvedValue(undefined),
    ...link,
  };
  return { svc: new TestCommand(dataSource, events, port), port, manager };
}

describe('assertValidOrderLines freeLines', () => {
  it('PR nguồn rỗng: dòng tự do hợp lệ, gắn dòng đề nghị thì lỗi', () => {
    expect(() =>
      assertValidOrderLines([FREE_LINE], 'pr1', { freeLines: true }),
    ).not.toThrow();
    expect(() =>
      assertValidOrderLines([{ ...FREE_LINE, requestLineId: 'rl1' }], 'pr1', {
        freeLines: true,
      }),
    ).toThrow(BadRequestException);
  });

  it('mặc định PO từ đề nghị vẫn bắt gắn dòng đề nghị', () => {
    expect(() => assertValidOrderLines([FREE_LINE], 'pr1')).toThrow(
      BadRequestException,
    );
  });
});

describe('AbstractProcurementOrderCommandService với PR nguồn không có dòng', () => {
  it('cổng báo isLineless: nhận dòng tự do và giữ chỗ PR với danh sách rỗng', async () => {
    const { svc, port } = setup({
      isLineless: jest.fn().mockResolvedValue(true),
    });
    await svc.replaceDraftLines('o1', [FREE_LINE]);
    expect(port.isLineless).toHaveBeenCalledWith(expect.anything(), 'pr1');
    expect(port.reserve).toHaveBeenCalledWith(expect.anything(), 'pr1', []);
  });

  it('cổng không có isLineless (họ ERP): dòng tự do bị từ chối', async () => {
    const { svc, port, manager } = setup({});
    await expect(
      svc.replaceDraftLines('o1', [FREE_LINE]),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(port.reserve).not.toHaveBeenCalled();
    expect(manager.delete).not.toHaveBeenCalled();
  });

  it('PR có dòng (isLineless false): dòng tự do bị từ chối', async () => {
    const { svc } = setup({ isLineless: jest.fn().mockResolvedValue(false) });
    await expect(
      svc.replaceDraftLines('o1', [FREE_LINE]),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
