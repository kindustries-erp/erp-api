import { BadRequestException, ConflictException } from '@nestjs/common';

import type { CareReceptionNoticeService } from '@/v2/modules/customer-care-garage/services/care-reception-notice.service';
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
import { VehicleReceptionWorkflowService } from './vehicle-reception-workflow.service';

const receptionCheck = (result: CheckResult | null) => ({
  id: 'c1',
  stage: ReceptionStage.RECEPTION,
  itemId: 'i1',
  sectionCode: 'INTERIOR',
  sectionName: 'Kiểm tra nội thất',
  resultType: 'OK_NG',
  itemCode: 'AIR_CONDITIONER',
  itemName: 'Máy lạnh',
  result,
  note: 'x',
  requirePhotoWhenNg: true,
  sortOrder: 1,
});

/** `find` lần 1: checks lần nhận, lần 2: ảnh lần nhận (theo thứ tự gọi trong Promise.all). */
const withData = (
  m: ReturnType<typeof makeManager>['m'],
  checks: object[],
  photos: object[],
) => {
  m.find.mockImplementation((target: unknown) =>
    Promise.resolve(target === VehicleReceptionCheckGarage ? checks : photos),
  );
};

const careNotice = {
  enqueueOnReceive: jest.fn().mockResolvedValue('PENDING'),
} as unknown as CareReceptionNoticeService;

describe('VehicleReceptionWorkflowService', () => {
  it('receive: thiếu ảnh góc bắt buộc thì 400, không đổi trạng thái', async () => {
    const { m, dataSource } = makeManager(draftHeader());
    withData(
      m,
      [receptionCheck(CheckResult.OK)],
      [{ angle: 'DASHBOARD', checkId: null }],
    );
    const service = new VehicleReceptionWorkflowService(
      dataSource,
      makeTemplates(sampleTree(['FRONT_LEFT'])),
      careNotice,
    );

    await expect(service.receive('r1')).rejects.toThrow(BadRequestException);
    expect(m.save).not.toHaveBeenCalled();
  });

  it('receive: hạng mục NG bắt buộc ảnh mà chưa có ảnh thì 400', async () => {
    const { m, dataSource } = makeManager(draftHeader());
    withData(m, [receptionCheck(CheckResult.NG)], []);
    const service = new VehicleReceptionWorkflowService(
      dataSource,
      makeTemplates(sampleTree()),
      careNotice,
    );
    await expect(service.receive('r1')).rejects.toThrow(/Máy lạnh/);
  });

  it('receive: Setting không bắt buộc ảnh thì nhận được, ghi người nhận, sinh checklist lần giao', async () => {
    const { m, dataSource } = makeManager(draftHeader());
    withData(m, [receptionCheck(CheckResult.OK)], []);
    const service = new VehicleReceptionWorkflowService(
      dataSource,
      makeTemplates(sampleTree()),
      careNotice,
    );

    await service.receive('r1', 'user-1');

    expect(m.save).toHaveBeenCalledWith(
      VehicleReceptionGarage,
      expect.objectContaining({
        status: ReceptionStatus.RECEIVED,
        receivedBy: 'user-1',
        receivedAt: expect.any(Date),
      }),
    );
    expect(m.insert).toHaveBeenCalledWith(VehicleReceptionCheckGarage, [
      expect.objectContaining({
        receptionId: 'r1',
        stage: ReceptionStage.DELIVERY,
        itemCode: 'AIR_CONDITIONER',
        result: null,
        note: null,
      }),
    ]);
    expect(careNotice.enqueueOnReceive).toHaveBeenCalledWith('r1');
  });

  it('receive phiếu đã nhận thì 409', async () => {
    const { dataSource } = makeManager(
      draftHeader({ status: ReceptionStatus.RECEIVED }),
    );
    const service = new VehicleReceptionWorkflowService(
      dataSource,
      makeTemplates(sampleTree()),
      careNotice,
    );
    jest.mocked(careNotice.enqueueOnReceive).mockClear();
    await expect(service.receive('r1')).rejects.toThrow(ConflictException);
    // Nhận xe không thành thì không xếp tin Zalo.
    expect(careNotice.enqueueOnReceive).not.toHaveBeenCalled();
  });

  it('deliver: chỉ từ RECEIVED, ghi người giao', async () => {
    const draft = makeManager(draftHeader());
    await expect(
      new VehicleReceptionWorkflowService(
        draft.dataSource,
        makeTemplates(sampleTree()),
        careNotice,
      ).deliver('r1'),
    ).rejects.toThrow(ConflictException);

    const received = makeManager(
      draftHeader({ status: ReceptionStatus.RECEIVED }),
    );
    await new VehicleReceptionWorkflowService(
      received.dataSource,
      makeTemplates(sampleTree()),
      careNotice,
    ).deliver('r1', 'user-2');
    expect(received.m.save).toHaveBeenCalledWith(
      VehicleReceptionGarage,
      expect.objectContaining({
        status: ReceptionStatus.DELIVERED,
        deliveredBy: 'user-2',
      }),
    );
  });

  it('cancel ghi lý do; phiếu đã giao thì 409', async () => {
    const received = makeManager(
      draftHeader({ status: ReceptionStatus.RECEIVED }),
    );
    await new VehicleReceptionWorkflowService(
      received.dataSource,
      makeTemplates(sampleTree()),
      careNotice,
    ).cancel('r1', {
      reason: 'Khách đổi ý',
    });
    expect(received.m.save).toHaveBeenCalledWith(
      VehicleReceptionGarage,
      expect.objectContaining({
        status: ReceptionStatus.CANCELLED,
        cancelledReason: 'Khách đổi ý',
      }),
    );

    const delivered = makeManager(
      draftHeader({ status: ReceptionStatus.DELIVERED }),
    );
    await expect(
      new VehicleReceptionWorkflowService(
        delivered.dataSource,
        makeTemplates(sampleTree()),
        careNotice,
      ).cancel('r1', {
        reason: 'x',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('remove: chỉ xóa mềm phiếu nháp', async () => {
    const draft = makeManager(draftHeader());
    await new VehicleReceptionWorkflowService(
      draft.dataSource,
      makeTemplates(sampleTree()),
      careNotice,
    ).remove('r1', 'user-1');
    expect(draft.m.save).toHaveBeenCalledWith(
      VehicleReceptionGarage,
      expect.objectContaining({ isDeleted: true, updatedBy: 'user-1' }),
    );

    const received = makeManager(
      draftHeader({ status: ReceptionStatus.RECEIVED }),
    );
    await expect(
      new VehicleReceptionWorkflowService(
        received.dataSource,
        makeTemplates(sampleTree()),
        careNotice,
      ).remove('r1'),
    ).rejects.toThrow(ConflictException);
  });
});
