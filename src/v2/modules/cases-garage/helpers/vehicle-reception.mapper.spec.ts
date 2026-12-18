import { CheckResult } from '@/v2/modules/vehicle-check-templates-garage/entities/vehicle-check-template.enums';
import type { VehicleReceptionCheckGarage } from '../entities/vehicle-reception-check.entity';
import type { VehicleReceptionPhotoGarage } from '../entities/vehicle-reception-photo.entity';
import type { VehicleReceptionGarage } from '../entities/vehicle-reception.entity';
import {
  ReceptionStage,
  ReceptionStatus,
} from '../entities/vehicle-reception.enums';
import { toReceptionDetail } from './vehicle-reception.mapper';

const header = {
  id: 'r1',
  receptionNo: 'TN-031226-001',
  caseId: 'case-1',
  status: ReceptionStatus.RECEIVED,
  bodyType: 'SEDAN_4D',
  customerName: 'Nguyễn Văn An',
  licensePlate: '51H-123.45',
  sectionNotes: { INTERIOR: 'Ghế rách nhẹ' },
  testDriveConsent: true,
  extraData: {},
  receivedAt: new Date('2026-12-03T01:15:00Z'),
  deliveredAt: null,
  createdAt: new Date('2026-12-03T01:10:00Z'),
  updatedAt: new Date('2026-12-03T01:15:00Z'),
} as unknown as VehicleReceptionGarage;

const check = (
  id: string,
  stage: ReceptionStage,
  sectionCode: string,
  sortOrder: number,
  result: CheckResult | null = null,
) =>
  ({
    id,
    stage,
    itemId: null,
    sectionCode,
    sectionName: `Khối ${sectionCode}`,
    resultType: 'OK_NG',
    itemCode: `ITEM_${id}`,
    itemName: `Hạng mục ${id}`,
    result,
    note: null,
    requirePhotoWhenNg: false,
    sortOrder,
  }) as unknown as VehicleReceptionCheckGarage;

const photo = (
  id: string,
  stage: ReceptionStage,
  checkId: string | null,
  sortOrder: number,
) =>
  ({
    id,
    fileId: `f-${id}`,
    stage,
    angle: 'DAMAGE_DETAIL',
    angleName: 'Chi tiết hư hỏng',
    checkId,
    damageType: null,
    note: null,
    takenAt: new Date('2026-12-03T01:12:00Z'),
    sortOrder,
  }) as unknown as VehicleReceptionPhotoGarage;

describe('toReceptionDetail', () => {
  it('nhóm checklist theo lần kiểm và khối, gắn ảnh vào hạng mục, kèm Số RO và tên file', () => {
    const detail = toReceptionDetail(
      header,
      { caseCode: 'VV-031226-007', caseStatus: 'INTAKE' },
      [
        check('c2', ReceptionStage.RECEPTION, 'INTERIOR', 2, CheckResult.OK),
        check('c1', ReceptionStage.RECEPTION, 'INTERIOR', 1, CheckResult.NG),
        check('c3', ReceptionStage.RECEPTION, 'ENGINE_BAY', 3),
        check('d1', ReceptionStage.DELIVERY, 'INTERIOR', 1),
      ],
      [
        photo('p2', ReceptionStage.RECEPTION, null, 2),
        photo('p1', ReceptionStage.RECEPTION, 'c1', 1),
      ],
      new Map([['f-p1', { fileName: 'mam.jpg', mimeType: 'image/jpeg' }]]),
    );

    expect(detail.caseCode).toBe('VV-031226-007');
    expect(detail.caseStatus).toBe('INTAKE');
    expect(detail.receivedAt).toBe('2026-12-03T01:15:00.000Z');
    expect(detail.checks.RECEPTION.map((s) => s.sectionCode)).toEqual([
      'INTERIOR',
      'ENGINE_BAY',
    ]);
    expect(detail.checks.RECEPTION[0].otherNote).toBe('Ghế rách nhẹ');
    expect(detail.checks.RECEPTION[0].items.map((i) => i.id)).toEqual([
      'c1',
      'c2',
    ]);
    expect(detail.checks.RECEPTION[0].items[0].photoIds).toEqual(['p1']);
    expect(detail.checks.DELIVERY[0].otherNote).toBeNull();
    expect(detail.photos.RECEPTION.map((p) => p.id)).toEqual(['p1', 'p2']);
    expect(detail.photos.RECEPTION[0]).toMatchObject({
      fileName: 'mam.jpg',
      mimeType: 'image/jpeg',
    });
    expect(detail.photos.DELIVERY).toEqual([]);
  });
});
