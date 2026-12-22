import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { ApprovalEventRecorder } from '../../../engines/approval/approval-event.recorder';
import { BasePurchaseRequestEntity } from '../entities/base-purchase-request.entity';
import { BasePurchaseRequestLineEntity } from '../entities/base-purchase-request-line.entity';
import { AbstractPurchaseRequestCommandService } from './abstract-purchase-request-command.service';
import { AbstractPurchaseRequestOrderingService } from './abstract-purchase-request-ordering.service';

class Header extends BasePurchaseRequestEntity {}
class Line extends BasePurchaseRequestLineEntity {
  requestId!: string;
}

function makeHeader(over: Partial<Header> = {}): Header {
  return Object.assign(new Header(), {
    id: 'h1',
    requestNo: 'DNM-1',
    status: 'DRAFT',
    orderingStatus: 'NONE',
    createdBy: 'creator',
    isDeleted: false,
    closeReason: null,
    closedAt: null,
    ...over,
  });
}

function makeLine(over: Partial<Line>): Line {
  return Object.assign(new Line(), {
    id: 'l1',
    requestId: 'h1',
    lineType: 'GOODS',
    qtyRequested: '10',
    qtyOrdered: '0',
    ...over,
  });
}

function fakeManager(header: Header | null, lines: Line[] = []) {
  const saved: unknown[] = [];
  const manager = {
    findOne: jest.fn().mockResolvedValue(header),
    find: jest.fn().mockResolvedValue(lines),
    // Không có dòng khóa duyệt: chế độ LEGACY (hành vi cũ).
    getRepository: () => ({ findOne: jest.fn().mockResolvedValue(null) }),
    save: jest.fn(async (_target: unknown, value: unknown) => {
      saved.push(value);
      return value;
    }),
  };
  return { manager, saved };
}

function fakeDataSource(manager: unknown) {
  return {
    transaction: async (cb: (m: unknown) => Promise<unknown>) => cb(manager),
  } as never;
}

class TestCommand extends AbstractPurchaseRequestCommandService<Header, Line> {
  protected readonly headerEntity = Header;
  protected readonly lineEntity = Line;
  protected readonly lineForeignKey = 'requestId' as const;
  protected readonly docType = 'PROCUREMENT_REQUEST';
  protected readonly numberPrefix = 'DNM';
}

class RestrictedCommand extends TestCommand {
  protected readonly restrictApproverToDecision = true;
}

class TestOrdering extends AbstractPurchaseRequestOrderingService<
  Header,
  Line
> {
  protected readonly headerEntity = Header;
  protected readonly lineEntity = Line;
  protected readonly lineForeignKey = 'requestId' as const;
}

const events = {
  record: jest.fn().mockResolvedValue(undefined),
} as unknown as ApprovalEventRecorder;

describe('AbstractPurchaseRequestCommandService.transition', () => {
  beforeEach(() => jest.clearAllMocks());

  it('gửi duyệt và ghi nhật ký trong cùng transaction', async () => {
    const header = makeHeader();
    const { manager } = fakeManager(header);
    const svc = new TestCommand(fakeDataSource(manager), events);

    const out = await svc.transition('h1', 'submit', {
      id: 'creator',
      roles: ['STAFF'],
    });

    expect(out.status).toBe('PENDING_APPROVAL');
    expect(out.submittedBy).toBe('creator');
    expect(events.record).toHaveBeenCalledWith(
      manager,
      expect.objectContaining({
        action: 'submit',
        fromStatus: 'DRAFT',
        toStatus: 'PENDING_APPROVAL',
        docId: 'h1',
      }),
    );
  });

  it('chặn người khác gửi duyệt phiếu không phải của mình', async () => {
    const header = makeHeader({ createdBy: 'creator' });
    const { manager } = fakeManager(header);
    const svc = new TestCommand(fakeDataSource(manager), events);

    await expect(
      svc.transition('h1', 'submit', { id: 'other-user', roles: ['STAFF'] }),
    ).rejects.toThrow('Chỉ người tạo mới được gửi duyệt');
  });

  it('chỉ người tạo được thu hồi: người duyệt và người khác bị chặn', async () => {
    for (const actorId of ['approver', 'other-user']) {
      const header = makeHeader({
        status: 'PENDING_APPROVAL',
        approverId: 'approver',
      });
      const { manager } = fakeManager(header);
      const svc = new TestCommand(fakeDataSource(manager), events);

      await expect(
        svc.transition('h1', 'recall', { id: actorId, roles: ['MGR'] }),
      ).rejects.toThrow('Chỉ người tạo mới được thu hồi');
      expect(header.status).toBe('PENDING_APPROVAL');
      expect(manager.save).not.toHaveBeenCalled();
    }
  });

  it('người tạo thu hồi phiếu chờ duyệt về nháp và xóa người duyệt', async () => {
    const header = makeHeader({
      status: 'PENDING_APPROVAL',
      approverId: 'approver',
    });
    const { manager } = fakeManager(header);
    const svc = new TestCommand(fakeDataSource(manager), events);

    const out = await svc.transition('h1', 'recall', {
      id: 'creator',
      roles: ['STAFF'],
    });

    expect(out.status).toBe('DRAFT');
    expect(out.approverId).toBeNull();
  });

  it('chặn người tạo tự duyệt', async () => {
    const header = makeHeader({ status: 'PENDING_APPROVAL' });
    const svc = new TestCommand(
      fakeDataSource(fakeManager(header).manager),
      events,
    );
    await expect(
      svc.transition('h1', 'approve', { id: 'creator', roles: ['MGR'] }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('từ chối bắt buộc lý do và chuyển sang REJECTED', async () => {
    const header = makeHeader({ status: 'PENDING_APPROVAL' });
    const svc = new TestCommand(
      fakeDataSource(fakeManager(header).manager),
      events,
    );
    await expect(
      svc.transition('h1', 'reject', { id: 'boss', roles: ['MGR'] }, '  '),
    ).rejects.toThrow(BadRequestException);

    const out = await svc.transition(
      'h1',
      'reject',
      { id: 'boss', roles: ['MGR'] },
      'thiếu báo giá',
    );
    expect(out.status).toBe('REJECTED');
    expect(out.rejectReason).toBe('thiếu báo giá');
  });

  it('không hủy được khi đã có dòng được đặt', async () => {
    const header = makeHeader({ status: 'APPROVED' });
    const lines = [makeLine({ qtyOrdered: '2' })];
    const svc = new TestCommand(
      fakeDataSource(fakeManager(header, lines).manager),
      events,
    );
    await expect(
      svc.transition('h1', 'cancel', { id: 'creator', roles: [] }, 'hủy'),
    ).rejects.toThrow(ConflictException);
  });

  it('cờ tắt (họ thường): hủy không kiểm người tạo', async () => {
    for (const actorId of ['approver', 'other-user']) {
      const header = makeHeader({ status: 'APPROVED' });
      const { manager } = fakeManager(header, [makeLine({})]);
      const svc = new TestCommand(fakeDataSource(manager), events);
      const out = await svc.transition(
        'h1',
        'cancel',
        { id: actorId, roles: ['MGR'] },
        'lý do',
      );
      expect(out.status).toBe('CANCELLED');
    }
  });

  it('cờ bật (Garage): người duyệt được chỉ định bị 403 khi hủy, không ghi gì', async () => {
    const header = makeHeader({ status: 'APPROVED', approverId: 'approver' });
    const { manager } = fakeManager(header, [makeLine({})]);
    const svc = new RestrictedCommand(fakeDataSource(manager), events);
    await expect(
      svc.transition(
        'h1',
        'cancel',
        { id: 'approver', roles: ['MGR'] },
        'lý do',
      ),
    ).rejects.toThrow('Người duyệt chỉ được duyệt hoặc từ chối');
    expect(manager.save).not.toHaveBeenCalled();
  });

  it('cờ bật: người không phải người duyệt vẫn hủy theo ma trận quyền', async () => {
    const header = makeHeader({ status: 'APPROVED', approverId: 'approver' });
    const { manager } = fakeManager(header, [makeLine({})]);
    const svc = new RestrictedCommand(fakeDataSource(manager), events);
    const out = await svc.transition(
      'h1',
      'cancel',
      { id: 'other-user', roles: ['MGR'] },
      'lý do',
    );
    expect(out.status).toBe('CANCELLED');
  });

  it('người tạo hủy được phiếu đã duyệt chưa đặt hàng', async () => {
    const header = makeHeader({ status: 'APPROVED' });
    const { manager } = fakeManager(header, [makeLine({ qtyOrdered: '0' })]);
    const svc = new TestCommand(fakeDataSource(manager), events);
    const out = await svc.transition(
      'h1',
      'cancel',
      { id: 'creator', roles: [] },
      'đổi kế hoạch',
    );
    expect(out.status).toBe('CANCELLED');
  });

  it('không tìm thấy hoặc đã xóa mềm thì không xử lý', async () => {
    const svc = new TestCommand(
      fakeDataSource(fakeManager(null).manager),
      events,
    );
    await expect(
      svc.transition('x', 'submit', { id: 'a', roles: [] }),
    ).rejects.toThrow();
  });
});

describe('AbstractPurchaseRequestOrderingService', () => {
  it('đặt đủ toàn bộ thì PR giữ APPROVED, chỉ orderingStatus thành FULL', async () => {
    const header = makeHeader({ status: 'APPROVED' });
    const lines = [makeLine({ id: 'l1', qtyRequested: '10', qtyOrdered: '4' })];
    const { manager, saved } = fakeManager(header, lines);
    const svc = new TestOrdering();

    await svc.reserve(manager as never, 'h1', [
      { requestLineId: 'l1', qty: 6 },
    ]);

    const savedHeader = saved.find((v) => v instanceof Header) as Header;
    expect(savedHeader.orderingStatus).toBe('FULL');
    expect(savedHeader.status).toBe('APPROVED');
    expect(savedHeader.closedAt).toBeNull();
    expect(lines[0].qtyOrdered).toBe('10');
  });

  it('đặt vượt phần còn lại thì từ chối', async () => {
    const header = makeHeader({ status: 'APPROVED' });
    const lines = [makeLine({ qtyRequested: '10', qtyOrdered: '7' })];
    const svc = new TestOrdering();
    await expect(
      svc.reserve(fakeManager(header, lines).manager as never, 'h1', [
        { requestLineId: 'l1', qty: 4 },
      ]),
    ).rejects.toThrow(ConflictException);
  });

  it('trả lại số lượng thì orderingStatus về PARTIAL, status không đổi', async () => {
    const header = makeHeader({ status: 'APPROVED', orderingStatus: 'FULL' });
    const lines = [makeLine({ qtyRequested: '10', qtyOrdered: '10' })];
    const { manager, saved } = fakeManager(header, lines);
    await new TestOrdering().release(manager as never, 'h1', [
      { requestLineId: 'l1', qty: 3 },
    ]);
    const savedHeader = saved.find((v) => v instanceof Header) as Header;
    expect(savedHeader.status).toBe('APPROVED');
    expect(savedHeader.orderingStatus).toBe('PARTIAL');
  });

  it('trả hết số lượng thì orderingStatus về NONE', async () => {
    const header = makeHeader({
      status: 'APPROVED',
      orderingStatus: 'PARTIAL',
    });
    const lines = [makeLine({ qtyRequested: '10', qtyOrdered: '4' })];
    const { manager, saved } = fakeManager(header, lines);
    await new TestOrdering().release(manager as never, 'h1', [
      { requestLineId: 'l1', qty: 4 },
    ]);
    const savedHeader = saved.find((v) => v instanceof Header) as Header;
    expect(savedHeader.orderingStatus).toBe('NONE');
    expect(savedHeader.status).toBe('APPROVED');
  });
});

describe('cổng đặt hàng: loại dòng', () => {
  it('từ chối đặt khi loại dòng PO không khớp với dòng đề nghị', async () => {
    const header = makeHeader({ status: 'APPROVED' });
    const line = makeLine({
      lineType: 'SERVICE',
      qtyRequested: '5',
      qtyOrdered: '0',
    });
    const { manager } = fakeManager(header, [line]);
    await expect(
      new TestOrdering().reserve(manager as never, 'h1', [
        { requestLineId: 'l1', qty: 1, lineType: 'GOODS' },
      ]),
    ).rejects.toThrow(ConflictException);
  });
});
