import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';

import { VehicleBodyType } from '@/v2/modules/vehicle-check-templates-garage/entities/vehicle-check-template.enums';
import { CheckResult } from '@/v2/modules/vehicle-check-templates-garage/entities/vehicle-check-template.enums';
import { VehicleReceptionCheckGarage } from '../entities/vehicle-reception-check.entity';
import { VehicleReceptionGarage } from '../entities/vehicle-reception.entity';
import {
  ReceptionStage,
  ReceptionStatus,
} from '../entities/vehicle-reception.enums';
import {
  draftHeader,
  makeManager,
  makeTemplates,
  sampleTree,
} from './reception-test.helpers-spec';
import { VehicleReceptionCommandService } from './vehicle-reception-command.service';

jest.mock('@/common/numbering/document-numbering', () => ({
  nextDocumentNo: jest.fn().mockResolvedValue('TN-031226-001'),
}));

const createDto = {
  bodyType: VehicleBodyType.SEDAN_4D,
  customerName: 'Nguyễn Văn An',
  licensePlate: '51H-123.45',
  odometerKm: 45230,
  fuelLevel: 1,
  sectionNotes: { BELONGINGS: 'Ví da' },
};

describe('VehicleReceptionCommandService', () => {
  it('create: DRAFT, mã TN, sinh checklist lần nhận từ Setting đúng kiểu xe', async () => {
    const { m, dataSource } = makeManager(null);
    const templates = makeTemplates(sampleTree());
    const service = new VehicleReceptionCommandService(dataSource, templates);

    await service.create(createDto, 'user-1');

    expect(m.save).toHaveBeenCalledWith(
      VehicleReceptionGarage,
      expect.objectContaining({
        receptionNo: 'TN-031226-001',
        status: ReceptionStatus.DRAFT,
        customerName: 'Nguyễn Văn An',
        sectionNotes: { BELONGINGS: 'Ví da' },
        testDriveConsent: true,
        createdBy: 'user-1',
      }),
    );
    expect(templates.findActiveTree).toHaveBeenCalledWith(
      VehicleBodyType.SEDAN_4D,
      m,
    );
    expect(m.insert).toHaveBeenCalledWith(VehicleReceptionCheckGarage, [
      expect.objectContaining({
        receptionId: 'r1',
        stage: ReceptionStage.RECEPTION,
        itemCode: 'AIR_CONDITIONER',
        itemName: 'Máy lạnh',
        sectionName: 'Kiểm tra nội thất',
      }),
    ]);
  });

  it('create với RO không tồn tại thì 400', async () => {
    const { m, dataSource } = makeManager(null);
    m.query.mockResolvedValueOnce([]);
    const service = new VehicleReceptionCommandService(
      dataSource,
      makeTemplates(sampleTree()),
    );
    await expect(
      service.create({
        ...createDto,
        caseId: '00000000-0000-0000-0000-000000000001',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('update: khóa header, phiếu đã giao thì 409, không tồn tại thì 404', async () => {
    const delivered = makeManager(
      draftHeader({ status: ReceptionStatus.DELIVERED }),
    );
    const service = new VehicleReceptionCommandService(
      delivered.dataSource,
      makeTemplates(sampleTree()),
    );
    await expect(service.update('r1', { odometerKm: 1 })).rejects.toThrow(
      ConflictException,
    );
    expect(delivered.m.findOne).toHaveBeenCalledWith(
      VehicleReceptionGarage,
      expect.objectContaining({ lock: { mode: 'pessimistic_write' } }),
    );

    const missing = makeManager(null);
    const service2 = new VehicleReceptionCommandService(
      missing.dataSource,
      makeTemplates(sampleTree()),
    );
    await expect(service2.update('r1', {})).rejects.toThrow(NotFoundException);
  });

  it('update đổi kiểu xe khi đã nhận xe thì 400', async () => {
    const { dataSource } = makeManager(
      draftHeader({ status: ReceptionStatus.RECEIVED }),
    );
    const service = new VehicleReceptionCommandService(
      dataSource,
      makeTemplates(sampleTree()),
    );
    await expect(
      service.update('r1', { bodyType: VehicleBodyType.MINIVAN }),
    ).rejects.toThrow(BadRequestException);
  });

  it('update đổi kiểu xe khi nháp: sinh lại checklist, giữ kết quả cùng mã', async () => {
    const { m, dataSource } = makeManager(draftHeader());
    m.find.mockResolvedValueOnce([
      {
        itemCode: 'AIR_CONDITIONER',
        result: CheckResult.NG,
        note: 'Không lạnh',
      },
    ]);
    const templates = makeTemplates(sampleTree());
    const service = new VehicleReceptionCommandService(dataSource, templates);

    await service.update('r1', { bodyType: VehicleBodyType.MINIVAN }, 'user-1');

    expect(m.delete).toHaveBeenCalledWith(VehicleReceptionCheckGarage, {
      receptionId: 'r1',
      stage: ReceptionStage.RECEPTION,
    });
    expect(templates.findActiveTree).toHaveBeenCalledWith(
      VehicleBodyType.MINIVAN,
      m,
    );
    expect(m.insert).toHaveBeenCalledWith(VehicleReceptionCheckGarage, [
      expect.objectContaining({
        itemCode: 'AIR_CONDITIONER',
        result: CheckResult.NG,
        note: 'Không lạnh',
      }),
    ]);
  });

  it('saveChecks lần giao khi phiếu còn nháp thì 409', async () => {
    const { dataSource } = makeManager(draftHeader());
    const service = new VehicleReceptionCommandService(
      dataSource,
      makeTemplates(sampleTree()),
    );
    await expect(
      service.saveChecks('r1', ReceptionStage.DELIVERY, { items: [] }),
    ).rejects.toThrow(ConflictException);
  });

  it('saveChecks lần nhận: cập nhật dòng gửi lên và ghi chú khối', async () => {
    const { m, dataSource } = makeManager(draftHeader());
    m.find.mockResolvedValueOnce([
      {
        id: 'c1',
        itemCode: 'AIR_CONDITIONER',
        itemName: 'Máy lạnh',
        resultType: 'OK_NG',
        result: null,
        note: null,
      },
    ]);
    const service = new VehicleReceptionCommandService(
      dataSource,
      makeTemplates(sampleTree()),
    );

    await service.saveChecks(
      'r1',
      ReceptionStage.RECEPTION,
      {
        items: [
          {
            itemCode: 'AIR_CONDITIONER',
            result: CheckResult.NG,
            note: 'Không lạnh',
          },
        ],
        sectionNotes: { INTERIOR: 'Ghế rách' },
      },
      'user-1',
    );

    expect(m.save).toHaveBeenCalledWith(VehicleReceptionCheckGarage, [
      expect.objectContaining({
        id: 'c1',
        result: CheckResult.NG,
        note: 'Không lạnh',
        updatedBy: 'user-1',
      }),
    ]);
    expect(m.save).toHaveBeenCalledWith(
      VehicleReceptionGarage,
      expect.objectContaining({ sectionNotes: { INTERIOR: 'Ghế rách' } }),
    );
  });
});
