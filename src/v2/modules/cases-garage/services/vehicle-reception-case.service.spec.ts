import { ConflictException, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';

import { CreateCaseDto } from '@/v2/modules/cases-garage/dto/case-write.dto';
import { CaseGarage } from '@/v2/modules/cases-garage/entities/case-garage.entity';
import {
  CaseOrigin,
  CaseStatus,
} from '@/v2/modules/cases-garage/entities/case-garage.enums';
import { VehicleReceptionGarage } from '../entities/vehicle-reception.entity';
import { ReceptionStatus } from '../entities/vehicle-reception.enums';
import type { CaseIntakeService } from './case-intake.service';
import { VehicleReceptionCaseService } from './vehicle-reception-case.service';

const reception = (over: Partial<VehicleReceptionGarage> = {}) =>
  ({
    id: 'r1',
    receptionNo: 'TN-2612-0001',
    status: ReceptionStatus.RECEIVED,
    caseId: null,
    customerId: 'c1',
    customerCode: 'KHG-0001',
    customerName: 'An',
    customerPhone: '84912345678',
    licensePlate: '51A-12345',
    vehicleBrandName: null,
    vehicleModelName: null,
    odometerKm: 1000,
    fuelLevel: 3,
    customerRequest: 'Thay dầu',
    receivedAt: new Date('2026-12-05T02:00:00.000Z'),
    ...over,
  }) as VehicleReceptionGarage;

/** Body form tạo RO người dùng đã chỉnh (thêm hạng mục, sửa yêu cầu). */
const formBody = (over: Partial<CreateCaseDto> = {}): CreateCaseDto => ({
  licensePlate: '51A-12345',
  customerPhone: '84912345678',
  customerName: 'An',
  requestDescription: 'Thay dầu, kiểm tra phanh',
  services: [{ productName: 'Dầu máy', quantity: 4, unitPrice: 150000 }],
  ...over,
});

const linkedCase = (over: Partial<CaseGarage> = {}) =>
  ({
    id: 'k0',
    caseCode: 'GR-PDV2612-0009',
    origin: CaseOrigin.NATIVE,
    status: CaseStatus.INTAKE,
    ...over,
  }) as CaseGarage;

const setup = (
  row: VehicleReceptionGarage | null,
  createImpl?: () => Promise<unknown>,
  linked: CaseGarage | null = null,
) => {
  const m = {
    findOne: jest.fn((entity: unknown) =>
      Promise.resolve(entity === CaseGarage ? linked : row),
    ),
    save: jest.fn((_t: unknown, e: unknown) => Promise.resolve(e)),
    query: jest.fn(() => Promise.resolve([])),
  } as unknown as EntityManager;
  const ds = {
    manager: m,
    transaction: jest.fn((fn: (m: EntityManager) => unknown) => fn(m)),
  } as unknown as DataSource;
  // `create` ở đây là lối tạo RO mới (createOrPromote); tham số giống `CaseCommandService.create`.
  const create = jest.fn(
    createImpl ??
      (() => Promise.resolve({ id: 'k1', caseCode: 'VV-2612-0001' })),
  );
  const createOrPromote = jest.fn(async (...args: unknown[]) => ({
    case: await (create as (...a: unknown[]) => Promise<unknown>)(...args),
    promoted: false,
  }));
  const promote = jest.fn((_m: unknown, _b: unknown, c: CaseGarage) =>
    Promise.resolve({ ...c, status: CaseStatus.QUOTED }),
  );
  const intake = { createOrPromote, promote } as unknown as CaseIntakeService;
  return {
    service: new VehicleReceptionCaseService(ds, intake),
    m,
    create,
    promote,
  };
};

describe('VehicleReceptionCaseService.draft', () => {
  it('trả dữ liệu điền sẵn, không ghi gì', async () => {
    const { service, m, create } = setup(reception());
    const draft = await service.draft('r1');
    expect(draft).toMatchObject({
      licensePlate: '51A-12345',
      customerId: 'c1',
      customerPhone: '84912345678',
      requestDescription: 'Thay dầu',
    });
    expect(m.save).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it('đã gắn RO thì 409, không có phiếu thì 404', async () => {
    await expect(
      setup(
        reception({ caseId: 'k0' }),
        undefined,
        linkedCase({ status: CaseStatus.QUOTED }),
      ).service.draft('r1'),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(setup(null).service.draft('r1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});

describe('VehicleReceptionCaseService.createCase', () => {
  it('khóa phiếu, tạo RO từ body form cùng transaction rồi gắn case_id', async () => {
    const { service, m, create } = setup(reception());

    const out = await service.createCase('r1', 'b1', formBody(), 'u1');

    expect(out).toEqual({ caseId: 'k1', caseCode: 'VV-2612-0001' });
    expect((m.findOne as jest.Mock).mock.calls[0][1]).toMatchObject({
      where: { id: 'r1', isDeleted: false },
      lock: { mode: 'pessimistic_write' },
    });
    const [branch, dto, actor, manager] = create.mock.calls[0] as unknown[];
    expect(branch).toBe('b1');
    expect(actor).toBe('u1');
    expect(manager).toBe(m);
    expect(dto).toMatchObject({
      requestDescription: 'Thay dầu, kiểm tra phanh',
      services: [{ productName: 'Dầu máy', quantity: 4 }],
      extraData: {
        reception: { id: 'r1', receptionNo: 'TN-2612-0001', odometerKm: 1000 },
      },
    });
    expect(m.save).toHaveBeenCalledWith(
      VehicleReceptionGarage,
      expect.objectContaining({ caseId: 'k1', updatedBy: 'u1' }),
    );
  });

  it('RO tạo mới lên bảng tiến độ xưởng, cùng transaction', async () => {
    const { service, m } = setup(reception());
    await service.createCase('r1', 'b1', formBody(), 'u1');
    const track = (m.query as jest.Mock).mock.calls.find(([sql]) =>
      String(sql).includes('workshop_tracked_at IS NULL'),
    );
    expect(track?.[1]).toEqual(['k1', 'u1']);
  });

  it('phiếu đang gắn phiếu Tiếp nhận: ghi form lên phiếu đó và chuyển Báo giá, không tạo mới', async () => {
    const { service, m, create, promote } = setup(
      reception({ caseId: 'k0' }),
      undefined,
      linkedCase(),
    );
    const out = await service.createCase('r1', 'b1', formBody(), 'u1');
    expect(out).toEqual({ caseId: 'k0', caseCode: 'GR-PDV2612-0009' });
    expect(create).not.toHaveBeenCalled();
    const [manager, branch, current, dto, actor] = promote.mock
      .calls[0] as unknown[];
    expect(manager).toBe(m);
    expect(branch).toBe('b1');
    expect(current).toMatchObject({ id: 'k0' });
    expect(actor).toBe('u1');
    expect(dto).toMatchObject({
      services: [{ productName: 'Dầu máy', quantity: 4 }],
      extraData: { reception: { id: 'r1' } },
    });
    expect(m.save).not.toHaveBeenCalled();
  });

  it('extraData.reception luôn theo phiếu, không lấy từ body', async () => {
    const { service, create } = setup(reception());
    await service.createCase(
      'r1',
      undefined,
      formBody({
        extraData: { note: 'x', reception: { id: 'gia-mao' } },
      }),
    );
    const dto = (create.mock.calls[0] as unknown[])[1] as CreateCaseDto;
    expect(dto.extraData).toEqual({
      note: 'x',
      reception: {
        id: 'r1',
        receptionNo: 'TN-2612-0001',
        odometerKm: 1000,
        fuelLevel: 3,
      },
    });
  });

  it('phiếu nháp cũng tạo được', async () => {
    const { service } = setup(
      reception({ status: ReceptionStatus.DRAFT, receivedAt: null }),
    );
    await expect(
      service.createCase('r1', undefined, formBody()),
    ).resolves.toMatchObject({ caseId: 'k1' });
  });

  it.each([
    ['đã qua Báo giá', linkedCase({ status: CaseStatus.QUOTED })],
    ['từ KGara', linkedCase({ origin: CaseOrigin.KGARA_SYNC })],
  ])('đã gắn RO %s thì 409, không tạo RO', async (_l, linked) => {
    const { service, create, promote } = setup(
      reception({ caseId: 'k0' }),
      undefined,
      linked,
    );
    await expect(
      service.createCase('r1', 'b1', formBody(), 'u1'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(create).not.toHaveBeenCalled();
    expect(promote).not.toHaveBeenCalled();
  });

  it.each([ReceptionStatus.DELIVERED, ReceptionStatus.CANCELLED])(
    'phiếu %s thì 409',
    async (status) => {
      const { service, create } = setup(reception({ status }));
      await expect(
        service.createCase('r1', 'b1', formBody()),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(create).not.toHaveBeenCalled();
    },
  );

  it('không tìm thấy phiếu thì 404', async () => {
    const { service } = setup(null);
    await expect(
      service.createCase('r1', 'b1', formBody()),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('tạo RO lỗi thì không gắn case_id (transaction rollback)', async () => {
    const { service, m } = setup(reception(), () =>
      Promise.reject(new Error('boom')),
    );
    await expect(service.createCase('r1', 'b1', formBody())).rejects.toThrow(
      'boom',
    );
    expect(m.save).not.toHaveBeenCalled();
  });
});
