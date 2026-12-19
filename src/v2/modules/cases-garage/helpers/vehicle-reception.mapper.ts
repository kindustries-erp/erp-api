import type {
  VehicleReceptionCheckSectionDto,
  VehicleReceptionDetailDto,
  VehicleReceptionListItemDto,
  VehicleReceptionPhotoDto,
} from '../dto/vehicle-reception-response.dto';
import type { VehicleReceptionCheckGarage } from '../entities/vehicle-reception-check.entity';
import type { VehicleReceptionPhotoGarage } from '../entities/vehicle-reception-photo.entity';
import type { VehicleReceptionGarage } from '../entities/vehicle-reception.entity';
import { ReceptionStage } from '../entities/vehicle-reception.enums';

export interface FileMeta {
  fileName: string;
  mimeType: string | null;
}

const iso = (value: Date | string | null | undefined): string | null =>
  value ? new Date(value).toISOString() : null;

/** Phiếu dịch vụ đang gắn: số phiếu và trạng thái (web ẩn/hiện "Tạo phiếu dịch vụ" theo đó). */
export interface LinkedCaseRef {
  caseCode: string;
  caseStatus: string;
}

export function toReceptionListItem(
  row: VehicleReceptionGarage,
  linked: LinkedCaseRef | null,
): VehicleReceptionListItemDto {
  return {
    id: row.id,
    receptionNo: row.receptionNo,
    caseId: row.caseId,
    caseCode: linked?.caseCode ?? null,
    caseStatus: linked?.caseStatus ?? null,
    status: row.status,
    bodyType: row.bodyType,
    customerId: row.customerId,
    customerCode: row.customerCode,
    customerName: row.customerName,
    customerPhone: row.customerPhone,
    licensePlate: row.licensePlate,
    vehicleBrandName: row.vehicleBrandName,
    vehicleModelName: row.vehicleModelName,
    odometerKm: row.odometerKm,
    fuelLevel: row.fuelLevel,
    receivedAt: iso(row.receivedAt),
    deliveredAt: iso(row.deliveredAt),
    createdAt: iso(row.createdAt) as string,
    updatedAt: iso(row.updatedAt) as string,
  };
}

export function toReceptionPhoto(
  photo: VehicleReceptionPhotoGarage,
  file?: FileMeta,
): VehicleReceptionPhotoDto {
  return {
    id: photo.id,
    fileId: photo.fileId,
    stage: photo.stage,
    angle: photo.angle,
    angleName: photo.angleName,
    checkId: photo.checkId,
    damageType: photo.damageType,
    note: photo.note,
    fileName: file?.fileName ?? null,
    mimeType: file?.mimeType ?? null,
    takenAt: iso(photo.takenAt) as string,
    sortOrder: photo.sortOrder,
  };
}

/** Nhóm dòng kết quả của một lần kiểm theo khối, giữ thứ tự `sortOrder`. */
export function groupChecks(
  checks: VehicleReceptionCheckGarage[],
  stage: ReceptionStage,
  sectionNotes: Record<string, string>,
  photos: VehicleReceptionPhotoGarage[],
): VehicleReceptionCheckSectionDto[] {
  const photoIdsByCheck = new Map<string, string[]>();
  for (const p of photos) {
    if (!p.checkId) continue;
    photoIdsByCheck.set(p.checkId, [
      ...(photoIdsByCheck.get(p.checkId) ?? []),
      p.id,
    ]);
  }

  const sections = new Map<string, VehicleReceptionCheckSectionDto>();
  for (const c of [...checks]
    .filter((x) => x.stage === stage)
    .sort((a, b) => a.sortOrder - b.sortOrder)) {
    let section = sections.get(c.sectionCode);
    if (!section) {
      section = {
        sectionCode: c.sectionCode,
        sectionName: c.sectionName,
        resultType: c.resultType,
        otherNote:
          stage === ReceptionStage.RECEPTION
            ? (sectionNotes[c.sectionCode] ?? null)
            : null,
        items: [],
      };
      sections.set(c.sectionCode, section);
    }
    section.items.push({
      id: c.id,
      itemId: c.itemId,
      itemCode: c.itemCode,
      itemName: c.itemName,
      result: c.result,
      note: c.note,
      requirePhotoWhenNg: c.requirePhotoWhenNg,
      sortOrder: c.sortOrder,
      photoIds: photoIdsByCheck.get(c.id) ?? [],
    });
  }
  return [...sections.values()];
}

export function toReceptionDetail(
  row: VehicleReceptionGarage,
  linked: LinkedCaseRef | null,
  checks: VehicleReceptionCheckGarage[],
  photos: VehicleReceptionPhotoGarage[],
  files: Map<string, FileMeta>,
): VehicleReceptionDetailDto {
  const sectionNotes = row.sectionNotes ?? {};
  const sortedPhotos = [...photos].sort(
    (a, b) =>
      a.sortOrder - b.sortOrder || +new Date(a.takenAt) - +new Date(b.takenAt),
  );
  const photosOf = (stage: ReceptionStage) =>
    sortedPhotos
      .filter((p) => p.stage === stage)
      .map((p) => toReceptionPhoto(p, files.get(p.fileId)));

  return {
    ...toReceptionListItem(row, linked),
    customerRequest: row.customerRequest,
    advisorNotes: row.advisorNotes,
    sectionNotes,
    testDriveConsent: row.testDriveConsent,
    receivedBy: row.receivedBy,
    deliveredBy: row.deliveredBy,
    cancelledReason: row.cancelledReason,
    createdBy: row.createdBy,
    extraData: row.extraData ?? {},
    checks: {
      RECEPTION: groupChecks(
        checks,
        ReceptionStage.RECEPTION,
        sectionNotes,
        sortedPhotos,
      ),
      DELIVERY: groupChecks(
        checks,
        ReceptionStage.DELIVERY,
        sectionNotes,
        sortedPhotos,
      ),
    },
    photos: {
      RECEPTION: photosOf(ReceptionStage.RECEPTION),
      DELIVERY: photosOf(ReceptionStage.DELIVERY),
    },
  };
}
