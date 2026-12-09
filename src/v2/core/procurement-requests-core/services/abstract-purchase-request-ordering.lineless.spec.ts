import { ConflictException, NotFoundException } from '@nestjs/common';
import { BasePurchaseRequestEntity } from '../entities/base-purchase-request.entity';
import { BasePurchaseRequestLineEntity } from '../entities/base-purchase-request-line.entity';
import { AbstractPurchaseRequestOrderingService } from './abstract-purchase-request-ordering.service';

class Header extends BasePurchaseRequestEntity {}
class Line extends BasePurchaseRequestLineEntity {
  requestId!: string;
}

class TestOrdering extends AbstractPurchaseRequestOrderingService<
  Header,
  Line
> {
  protected readonly headerEntity = Header;
  protected readonly lineEntity = Line;
  protected readonly lineForeignKey = 'requestId' as const;
}

function setup(status: string, orderingStatus = 'NONE', lines: Line[] = []) {
  const header = Object.assign(new Header(), {
    id: 'pr1',
    status,
    orderingStatus,
    isDeleted: false,
  });
  const manager = {
    findOne: jest.fn().mockResolvedValue(header),
    find: jest.fn().mockResolvedValue(lines),
    count: jest.fn().mockResolvedValue(lines.length),
    save: jest.fn(async (_t: unknown, v: unknown) => v),
  };
  return {
    svc: new TestOrdering(),
    manager: manager as never,
    header,
    raw: manager,
  };
}

describe('AbstractPurchaseRequestOrderingService: đề nghị không có dòng', () => {
  it('isLineless đếm dòng theo khóa ngoại', async () => {
    const { svc, manager, raw } = setup('APPROVED');
    await expect(svc.isLineless(manager, 'pr1')).resolves.toBe(true);
    expect(raw.count).toHaveBeenCalledWith(Line, {
      where: { requestId: 'pr1' },
    });
  });

  it('PO từ đề nghị đã duyệt chuyển đề nghị sang FULL', async () => {
    const { svc, manager, header, raw } = setup('APPROVED');
    await svc.reserve(manager, 'pr1', []);
    expect(header.orderingStatus).toBe('FULL');
    expect(raw.save).toHaveBeenCalledWith(Header, header);
  });

  it('đề nghị chưa duyệt hoặc đã có PO thì từ chối', async () => {
    await expect(
      setup('PENDING_APPROVAL').svc.reserve(
        setup('PENDING_APPROVAL').manager,
        'pr1',
        [],
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    const full = setup('APPROVED', 'FULL');
    await expect(
      full.svc.reserve(full.manager, 'pr1', []),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('PO gắn dòng đề nghị không tồn tại thì 404', async () => {
    const { svc, manager } = setup('APPROVED');
    await expect(
      svc.reserve(manager, 'pr1', [{ requestLineId: 'x', qty: 1 }]),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('hủy/xóa PO trả đề nghị về NONE', async () => {
    const { svc, manager, header } = setup('APPROVED', 'FULL');
    await svc.release(manager, 'pr1', []);
    expect(header.orderingStatus).toBe('NONE');
  });

  it('đề nghị có dòng vẫn đi luồng cũ (không coi là rỗng)', async () => {
    const line = Object.assign(new Line(), {
      id: 'l1',
      lineType: 'GOODS',
      qtyRequested: '2',
      qtyOrdered: '0',
    });
    const { svc, manager, header } = setup('APPROVED', 'NONE', [line]);
    await expect(svc.isLineless(manager, 'pr1')).resolves.toBe(false);
    await svc.reserve(manager, 'pr1', [{ requestLineId: 'l1', qty: 1 }]);
    expect(line.qtyOrdered).toBe('1');
    expect(header.orderingStatus).toBe('PARTIAL');
  });
});
