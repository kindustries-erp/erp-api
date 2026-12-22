import { BadRequestException } from '@nestjs/common';
import { ApprovalEventRecorder } from '../../../engines/approval/approval-event.recorder';
import { BasePurchaseRequestEntity } from '../entities/base-purchase-request.entity';
import { BasePurchaseRequestLineEntity } from '../entities/base-purchase-request-line.entity';
import { AbstractPurchaseRequestCommandService } from './abstract-purchase-request-command.service';

class Header extends BasePurchaseRequestEntity {}
class Line extends BasePurchaseRequestLineEntity {
  requestId!: string;
}

class StrictCommand extends AbstractPurchaseRequestCommandService<
  Header,
  Line
> {
  protected readonly headerEntity = Header;
  protected readonly lineEntity = Line;
  protected readonly lineForeignKey = 'requestId' as const;
  protected readonly docType = 'PROCUREMENT_REQUEST';
  protected readonly numberPrefix = 'DNM';
}

class LenientCommand extends StrictCommand {
  protected readonly allowEmptyLines = true;
}

function setup<T extends StrictCommand>(
  Ctor: new (ds: never, ev: ApprovalEventRecorder) => T,
) {
  const header = Object.assign(new Header(), {
    id: 'h1',
    requestNo: 'DNM-1',
    status: 'DRAFT',
    estimatedTotal: '100',
    isDeleted: false,
  });
  const manager = {
    findOne: jest.fn().mockResolvedValue(header),
    delete: jest.fn(),
    create: jest.fn((_t: unknown, v: unknown) => v),
    save: jest.fn(async (_t: unknown, v: unknown) => v),
  };
  const dataSource = {
    transaction: (cb: (m: unknown) => Promise<unknown>) => cb(manager),
  } as never;
  const events = { record: jest.fn() } as unknown as ApprovalEventRecorder;
  return { svc: new Ctor(dataSource, events), manager, header };
}

describe('AbstractPurchaseRequestCommandService: đề nghị không có dòng', () => {
  it('mặc định (ERP) từ chối thay dòng bằng danh sách rỗng', async () => {
    const { svc, manager } = setup(StrictCommand);
    await expect(svc.replaceDraftLines('h1', [])).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(manager.delete).not.toHaveBeenCalled();
  });

  it('allowEmptyLines (Garage) xóa hết dòng và đưa tổng dự kiến về 0', async () => {
    const { svc, manager, header } = setup(LenientCommand);
    await svc.replaceDraftLines('h1', []);
    expect(manager.delete).toHaveBeenCalledTimes(1);
    expect(header.estimatedTotal).toBe('0');
  });

  it('allowEmptyLines vẫn kiểm dòng có mặt', async () => {
    const { svc } = setup(LenientCommand);
    await expect(
      svc.replaceDraftLines('h1', [{ lineType: 'GOODS', qtyRequested: 0 }]),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
