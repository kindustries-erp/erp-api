import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';

import { nextDocumentNo } from '@/common/numbering/document-numbering';
import {
  assertValidExtraData,
  mergeExtraData,
} from '@/v2/core/base-core/helpers/extra-data.util';
import { VehicleCheckTemplatesGarageService } from '@/v2/modules/vehicle-check-templates-garage/vehicle-check-templates-garage.service';
import { SaveReceptionChecksDto } from '../dto/vehicle-reception-checks.dto';
import {
  CreateVehicleReceptionDto,
  UpdateVehicleReceptionDto,
} from '../dto/vehicle-reception.dto';
import { VehicleReceptionCheckGarage } from '../entities/vehicle-reception-check.entity';
import { VehicleReceptionGarage } from '../entities/vehicle-reception.entity';
import {
  ReceptionStage,
  ReceptionStatus,
} from '../entities/vehicle-reception.enums';
import {
  applyCheckResults,
  buildReceptionChecks,
} from '../helpers/reception-checklist.builder';
import {
  assertCanEditHeader,
  assertCanEditStage,
} from '../helpers/reception-status.rules';
import { mergeSectionNotes } from '../helpers/section-notes.util';

export const RECEPTION_NO_PREFIX = 'TN';

type HeaderFields = Omit<
  CreateVehicleReceptionDto,
  'extraData' | 'sectionNotes'
>;

/**
 * Ghi phiếu tiếp nhận: tạo (DRAFT + checklist lần nhận từ Setting), sửa header, lưu kết quả checklist.
 * Mọi thao tác sửa khóa `pessimistic_write` header trong transaction để không đè nhau.
 */
@Injectable()
export class VehicleReceptionCommandService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly templates: VehicleCheckTemplatesGarageService,
  ) {}

  async create(dto: CreateVehicleReceptionDto, actorId?: string) {
    if (dto.extraData !== undefined) assertValidExtraData(dto.extraData);
    return this.dataSource.transaction(async (m) => {
      if (dto.caseId) await assertCaseExists(m, dto.caseId);
      const receptionNo = await nextDocumentNo(
        m,
        VehicleReceptionGarage,
        'receptionNo',
        RECEPTION_NO_PREFIX,
      );
      const header = await m.save(
        VehicleReceptionGarage,
        m.create(VehicleReceptionGarage, {
          ...headerFields(dto),
          receptionNo,
          status: ReceptionStatus.DRAFT,
          sectionNotes: mergeSectionNotes({}, dto.sectionNotes),
          testDriveConsent: dto.testDriveConsent ?? true,
          extraData: dto.extraData ?? {},
          createdBy: actorId ?? null,
          updatedBy: actorId ?? null,
          isDeleted: false,
        }),
      );
      await this.seedReceptionChecks(m, header);
      return header;
    });
  }

  /** Sửa header (DRAFT/RECEIVED). Đổi kiểu xe chỉ khi DRAFT: sinh lại checklist lần nhận, giữ kết quả cùng mã. */
  async update(id: string, dto: UpdateVehicleReceptionDto, actorId?: string) {
    if (dto.extraData !== undefined) assertValidExtraData(dto.extraData);
    return this.dataSource.transaction(async (m) => {
      const header = await lockReception(m, id);
      assertCanEditHeader(header.status);
      if (dto.caseId) await assertCaseExists(m, dto.caseId);

      const bodyTypeChanged =
        dto.bodyType !== undefined && dto.bodyType !== header.bodyType;
      if (bodyTypeChanged && header.status !== ReceptionStatus.DRAFT) {
        throw new BadRequestException('Chỉ đổi kiểu xe khi phiếu còn nháp');
      }

      Object.assign(header, headerFields(dto), { updatedBy: actorId ?? null });
      if (dto.sectionNotes !== undefined) {
        header.sectionNotes = mergeSectionNotes(
          header.sectionNotes,
          dto.sectionNotes,
        );
      }
      if (dto.extraData !== undefined) {
        header.extraData = mergeExtraData(header.extraData, dto.extraData);
      }
      const saved = await m.save(VehicleReceptionGarage, header);
      if (bodyTypeChanged) await this.reseedReceptionChecks(m, saved);
      return saved;
    });
  }

  /** Lưu kết quả một lần kiểm; chỉ khi lần đó đang mở (nhận: DRAFT, giao: RECEIVED). */
  async saveChecks(
    id: string,
    stage: ReceptionStage,
    dto: SaveReceptionChecksDto,
    actorId?: string,
  ) {
    return this.dataSource.transaction(async (m) => {
      const header = await lockReception(m, id);
      assertCanEditStage(header.status, stage);

      const rows = await m.find(VehicleReceptionCheckGarage, {
        where: { receptionId: id, stage },
      });
      const changed = applyCheckResults(rows, dto.items);
      for (const row of changed) row.updatedBy = actorId ?? null;
      if (changed.length) await m.save(VehicleReceptionCheckGarage, changed);

      if (dto.sectionNotes !== undefined) {
        header.sectionNotes = mergeSectionNotes(
          header.sectionNotes,
          dto.sectionNotes,
        );
      }
      header.updatedBy = actorId ?? null;
      await m.save(VehicleReceptionGarage, header);
      return header;
    });
  }

  private async seedReceptionChecks(
    m: EntityManager,
    header: VehicleReceptionGarage,
  ) {
    const tree = await this.templates.findActiveTree(header.bodyType, m);
    const seeds = buildReceptionChecks(tree);
    if (!seeds.length) return;
    await m.insert(
      VehicleReceptionCheckGarage,
      seeds.map((s) => ({ ...s, receptionId: header.id })),
    );
  }

  private async reseedReceptionChecks(
    m: EntityManager,
    header: VehicleReceptionGarage,
  ) {
    const old = await m.find(VehicleReceptionCheckGarage, {
      where: { receptionId: header.id, stage: ReceptionStage.RECEPTION },
    });
    const kept = new Map(old.map((c) => [c.itemCode, c]));
    await m.delete(VehicleReceptionCheckGarage, {
      receptionId: header.id,
      stage: ReceptionStage.RECEPTION,
    });
    const tree = await this.templates.findActiveTree(header.bodyType, m);
    const seeds = buildReceptionChecks(tree).map((s) => {
      const prev = kept.get(s.itemCode);
      return {
        ...s,
        receptionId: header.id,
        result: prev ? prev.result : s.result,
        note: prev ? prev.note : s.note,
      };
    });
    if (seeds.length) await m.insert(VehicleReceptionCheckGarage, seeds);
  }
}

/** Đọc và khóa header (chưa xóa mềm) trong transaction. */
export async function lockReception(m: EntityManager, id: string) {
  const header = await m.findOne(VehicleReceptionGarage, {
    where: { id, isDeleted: false },
    lock: { mode: 'pessimistic_write' },
  });
  if (!header) throw new NotFoundException('Không tìm thấy phiếu tiếp nhận');
  return header;
}

async function assertCaseExists(m: EntityManager, caseId: string) {
  const rows = (await m.query(
    'SELECT 1 FROM cases_garage WHERE id = $1 AND is_deleted = false LIMIT 1',
    [caseId],
  )) as unknown[];
  if (!rows.length)
    throw new BadRequestException('RO không tồn tại hoặc đã xóa');
}

/** Lấy các field header có trong DTO (bỏ `undefined`), chuẩn hóa chuỗi rỗng về null. */
function headerFields(
  dto: Partial<CreateVehicleReceptionDto>,
): Partial<HeaderFields> {
  const keys: Array<keyof HeaderFields> = [
    'bodyType',
    'caseId',
    'customerCode',
    'customerName',
    'customerPhone',
    'licensePlate',
    'vehicleBrandName',
    'vehicleModelName',
    'odometerKm',
    'fuelLevel',
    'customerRequest',
    'advisorNotes',
    'testDriveConsent',
  ];
  const out: Record<string, unknown> = {};
  for (const key of keys) {
    const value = dto[key];
    if (value === undefined) continue;
    out[key] = value === '' ? null : value;
  }
  return out as Partial<HeaderFields>;
}
