import { ConflictException, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';

import { CreateCaseDto } from '@/v2/modules/cases-garage/dto/case-write.dto';
import { CaseStatus } from '@/v2/modules/cases-garage/entities/case-garage.enums';
import { CaseCommandService } from '@/v2/modules/cases-garage/services/case-command.service';
import { VehicleReceptionGarage } from '../entities/vehicle-reception.entity';
import { ReceptionStatus } from '../entities/vehicle-reception.enums';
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

const setup = (
  row: VehicleReceptionGarage | null,
  createImpl?: () => Promise<unknown>,
) => {
  const m = {
    findOne: jest.fn(() => Promise.resolve(row)),
    save: jest.fn((_t: unknown, e: unknown) => Promise.resolve(e)),
    query: jest.fn(() => Promise.resolve([])),
  } as unknown as EntityManager;
  const ds = {
    manager: m,
    transaction: jest.fn((fn: (m: EntityManager) => unknown) => fn(m)),
  } as unknown as DataSource;
  const create = jest.fn(
    createImpl ??
      (() => Promise.resolve({ id: 'k1', caseCode: 'VV-2612-0001' })),
  );
  const updateStatus = jest.fn(() => Promise.resolve({}));
  const cases = { create, updateStatus } as unknown as CaseCommandService;
  return {
    service: new VehicleReceptionCaseService(ds, cases),
    m,
    create,
    updateStatus,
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
      setup(reception({ caseId: 'k0' })).service.draft('r1'),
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

  it('RO tạo từ phiếu tiếp nhận vào Báo giá và lên bảng tiến độ xưởng, cùng transaction', async () => {
    const { service, m, create, updateStatus } = setup(reception());
    await service.createCase('r1', 'b1', formBody(), 'u1');
    expect((create.mock.calls[0] as unknown[])[4]).toBe(CaseStatus.QUOTED);
    // Tạo thẳng ở Báo giá; gọi đổi trạng thái sau sẽ bị chặn QUOTED → QUOTED.
    expect(updateStatus).not.toHaveBeenCalled();
    const [sql, params] = (m.query as jest.Mock).mock.calls[0];
    expect(sql).toContain('workshop_tracked_at IS NULL');
    expect(params).toEqual(['k1', 'u1']);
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

  it('đã gắn RO thì 409, không tạo RO', async () => {
    const { service, create } = setup(reception({ caseId: 'k0' }));
    await expect(
      service.createCase('r1', 'b1', formBody(), 'u1'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(create).not.toHaveBeenCalled();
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
