import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';

import {
  FileCategory,
  FileOwnerType,
} from '@/v2/core/platform/file-attachments';
import { FileAttachmentsService } from '@/v2/modules/file-attachments-management';
import type { UploadedFileInput } from '@/v2/modules/file-attachments-management/services/file-attachment-command.service';
import { VehicleCheckTemplateGarage } from '@/v2/modules/vehicle-check-templates-garage/entities/vehicle-check-template.entity';
import { CheckTemplateKind } from '@/v2/modules/vehicle-check-templates-garage/entities/vehicle-check-template.enums';
import { UploadReceptionPhotosBodyDto } from '../dto/vehicle-reception-checks.dto';
import { VehicleReceptionCheckGarage } from '../entities/vehicle-reception-check.entity';
import { VehicleReceptionPhotoGarage } from '../entities/vehicle-reception-photo.entity';
import { OTHER_PHOTO_ANGLE } from '../entities/vehicle-reception.enums';
import { assertCanEditStage } from '../helpers/reception-status.rules';
import { toReceptionPhoto } from '../helpers/vehicle-reception.mapper';
import { lockReception } from './vehicle-reception-command.service';

const OWNER = FileOwnerType.GARAGE_VEHICLE_RECEPTION;
const OTHER_ANGLE_NAME = 'Khác';

/**
 * Ảnh tình trạng xe: file lưu qua module file (owner `GARAGE_VEHICLE_RECEPTION`, `ANH_XE`), bảng ảnh ghi góc chụp,
 * lần kiểm, hạng mục. Chỉ thêm/xóa ảnh khi lần kiểm đang mở. Mọi thao tác theo `photoId` đều lọc theo phiếu (chặn IDOR).
 */
@Injectable()
export class VehicleReceptionPhotoService {
  private readonly logger = new Logger(VehicleReceptionPhotoService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly files: FileAttachmentsService,
  ) {}

  async upload(
    receptionId: string,
    files: UploadedFileInput[],
    body: UploadReceptionPhotosBodyDto,
    actorId?: string,
  ) {
    if (!files.length) throw new BadRequestException('Chưa chọn ảnh');
    if (files.some((f) => !f.mimetype?.startsWith('image/'))) {
      throw new BadRequestException('Chỉ nhận file ảnh');
    }

    const { angleName } = await this.dataSource.transaction(async (m) => {
      const header = await lockReception(m, receptionId);
      assertCanEditStage(header.status, body.stage);
      if (body.checkId)
        await assertCheckOfStage(m, receptionId, body.checkId, body.stage);
      return { angleName: await resolveAngleName(m, body.angle) };
    });

    const uploaded = await this.files.uploadForOwner({
      ownerType: OWNER,
      ownerId: receptionId,
      files,
      category: FileCategory.ANH_XE,
      userId: actorId ?? null,
    });
    const fileRows = uploaded.data;

    try {
      const photos = await this.dataSource.transaction(async (m) => {
        const base = await nextSortOrder(m, receptionId);
        const rows = fileRows.map((file, index) =>
          m.create(VehicleReceptionPhotoGarage, {
            receptionId,
            fileId: file.id,
            stage: body.stage,
            angle: body.angle,
            angleName,
            checkId: body.checkId ?? null,
            damageType: body.damageType ?? null,
            note: body.note?.trim() || null,
            takenAt: new Date(),
            sortOrder: base + index + 1,
            createdBy: actorId ?? null,
            isDeleted: false,
          }),
        );
        return m.save(VehicleReceptionPhotoGarage, rows);
      });
      const meta = new Map(fileRows.map((f) => [f.id, f]));
      return {
        message: 'Đã tải ảnh lên',
        data: photos.map((p) => toReceptionPhoto(p, meta.get(p.fileId))),
      };
    } catch (error) {
      await this.rollbackFiles(
        receptionId,
        fileRows.map((f) => f.id),
        actorId,
      );
      throw error;
    }
  }

  async remove(receptionId: string, photoId: string, actorId?: string) {
    const photo = await this.dataSource.transaction(async (m) => {
      const header = await lockReception(m, receptionId);
      const row = await requirePhoto(m, receptionId, photoId);
      assertCanEditStage(header.status, row.stage);
      row.isDeleted = true;
      row.deletedAt = new Date();
      row.deletedBy = actorId ?? null;
      return m.save(VehicleReceptionPhotoGarage, row);
    });
    await this.files.deleteForOwner(
      OWNER,
      receptionId,
      photo.fileId,
      actorId ?? null,
    );
    return { message: 'Đã xóa ảnh' };
  }

  async downloadUrl(receptionId: string, photoId: string, inline: boolean) {
    const photo = await requirePhoto(
      this.dataSource.manager,
      receptionId,
      photoId,
    );
    return this.files.downloadUrlForOwner(
      OWNER,
      receptionId,
      photo.fileId,
      inline,
    );
  }

  async content(receptionId: string, photoId: string) {
    const photo = await requirePhoto(
      this.dataSource.manager,
      receptionId,
      photoId,
    );
    return this.files.downloadContentForOwner(OWNER, receptionId, photo.fileId);
  }

  /** Ghi dòng ảnh lỗi thì xóa mềm file vừa upload, không để file mồ côi. */
  private async rollbackFiles(
    receptionId: string,
    fileIds: string[],
    actorId?: string,
  ) {
    for (const fileId of fileIds) {
      try {
        await this.files.deleteForOwner(
          OWNER,
          receptionId,
          fileId,
          actorId ?? null,
        );
      } catch (error) {
        this.logger.warn(
          `Không xóa được file ${fileId} sau lỗi ghi ảnh: ${String(error)}`,
        );
      }
    }
  }
}

async function requirePhoto(
  m: EntityManager,
  receptionId: string,
  photoId: string,
) {
  const row = await m.findOne(VehicleReceptionPhotoGarage, {
    where: { id: photoId, receptionId, isDeleted: false },
  });
  if (!row) throw new NotFoundException('Không tìm thấy ảnh');
  return row;
}

async function assertCheckOfStage(
  m: EntityManager,
  receptionId: string,
  checkId: string,
  stage: string,
) {
  const found = await m.exists(VehicleReceptionCheckGarage, {
    where: {
      id: checkId,
      receptionId,
      stage: stage as VehicleReceptionCheckGarage['stage'],
    },
  });
  if (!found) {
    throw new BadRequestException(
      'Hạng mục không thuộc phiếu hoặc khác lần kiểm',
    );
  }
}

/** Tên góc chụp tại thời điểm chụp: `OTHER` hoặc góc đang có trong Setting. */
async function resolveAngleName(m: EntityManager, angle: string) {
  if (angle === OTHER_PHOTO_ANGLE) return OTHER_ANGLE_NAME;
  const row = await m.findOne(VehicleCheckTemplateGarage, {
    where: {
      kind: CheckTemplateKind.PHOTO_ANGLE,
      code: angle,
      isDeleted: false,
    },
  });
  if (!row)
    throw new BadRequestException(`Góc chụp ${angle} không có trong Setting`);
  return row.name;
}

async function nextSortOrder(m: EntityManager, receptionId: string) {
  const raw = await m
    .createQueryBuilder(VehicleReceptionPhotoGarage, 'p')
    .select('COALESCE(MAX(p.sortOrder), 0)', 'max')
    .where('p.receptionId = :receptionId', { receptionId })
    .getRawOne<{ max: string | number }>();
  return Number(raw?.max ?? 0);
}
