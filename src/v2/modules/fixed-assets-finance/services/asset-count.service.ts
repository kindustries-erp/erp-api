import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { nextDocumentNo } from '@/common/numbering/document-numbering';
import { assertBranchExists } from '@/v2/core/platform/branches';
import type {
  AssetCountDetailResponseDto,
  AssetCountLineResponseDto,
  AssetCountResponseDto,
  CreateAssetCountDto,
  SaveCountLinesDto,
} from '../dto/asset-movement.dto';
import {
  FixedAssetCount,
  FixedAssetCountLine,
} from '../entities/fixed-asset-count.entity';
import { assertNotTooFar } from '../helpers/asset-lock.helper';

const COUNT_SQL = `
  SELECT c.id, c.count_no AS "countNo", to_char(c.count_date, 'YYYY-MM-DD') AS "countDate",
         c.branch_id AS "branchId", b.name AS "branchName", c.status, c.note, c.created_at AS "createdAt",
         count(l.id)::int AS total, count(l.result)::int AS counted,
         (count(*) FILTER (WHERE l.result = 'MISSING'))::int AS missing,
         (count(*) FILTER (WHERE l.result = 'DAMAGED'))::int AS damaged
    FROM fixed_asset_counts_finance c
    LEFT JOIN branches_management b ON b.id = c.branch_id
    LEFT JOIN fixed_asset_count_lines_finance l ON l.count_id = c.id
   WHERE c.is_deleted = false`;

/** Kiểm kê: chụp danh sách tài sản đang dùng của chi nhánh, đánh dấu từng món, rồi chốt. */
@Injectable()
export class AssetCountService {
  constructor(private readonly dataSource: DataSource) {}

  list(branchId?: string): Promise<AssetCountResponseDto[]> {
    return this.dataSource.query(
      `${COUNT_SQL} AND ($1::uuid IS NULL OR c.branch_id = $1::uuid)
       GROUP BY c.id, b.name ORDER BY c.count_date DESC, c.created_at DESC LIMIT 200`,
      [branchId ?? null],
    );
  }

  async findOne(id: string): Promise<AssetCountDetailResponseDto> {
    const [count] = (await this.dataSource.query(
      `${COUNT_SQL} AND c.id = $1 GROUP BY c.id, b.name`,
      [id],
    )) as AssetCountResponseDto[];
    if (!count) throw new NotFoundException('Không tìm thấy phiếu kiểm kê');
    const lines: AssetCountLineResponseDto[] = await this.dataSource.query(
      `SELECT l.id, l.asset_id AS "assetId", a.asset_code AS "assetCode", a.name AS "assetName",
              a.status AS "assetStatus", a.holder_name AS "holderName", a.location,
              (a.original_cost - a.accumulated)::float8 AS remaining, l.result, l.note
         FROM fixed_asset_count_lines_finance l
         JOIN fixed_assets_finance a ON a.id = l.asset_id
        WHERE l.count_id = $1 ORDER BY a.asset_code`,
      [id],
    );
    return { ...count, lines };
  }

  async create(
    dto: CreateAssetCountDto,
    branchId: string | undefined,
    actorId: string | null,
  ): Promise<AssetCountDetailResponseDto> {
    const target = dto.branchId ?? branchId;
    if (!target) throw new BadRequestException('Hãy chọn chi nhánh kiểm kê');
    const countDate = dto.countDate.slice(0, 10);
    assertNotTooFar(countDate);
    const id = await this.dataSource.transaction(async (m) => {
      await assertBranchExists(m, target);
      const count = await m.save(
        m.create(FixedAssetCount, {
          countNo: await nextDocumentNo(
            m,
            FixedAssetCount,
            'countNo',
            'KKTS',
            countDate,
          ),
          countDate,
          branchId: target,
          status: 'DRAFT',
          note: dto.note?.trim() || null,
          isDeleted: false,
          createdBy: actorId,
          extraData: {},
        }),
      );
      const [inserted] = (await m.query(
        `WITH rows AS (
           INSERT INTO fixed_asset_count_lines_finance (count_id, asset_id)
           SELECT $1, id FROM fixed_assets_finance
            WHERE branch_id = $2 AND status = 'IN_USE' AND is_deleted = false RETURNING id)
         SELECT count(*)::int AS count FROM rows`,
        [count.id, target],
      )) as { count: number }[];
      if (!inserted?.count) {
        throw new BadRequestException('Chi nhánh chưa có tài sản đang sử dụng');
      }
      return count.id;
    });
    return this.findOne(id);
  }

  async saveLines(
    id: string,
    dto: SaveCountLinesDto,
  ): Promise<AssetCountDetailResponseDto> {
    await this.dataSource.transaction(async (m) => {
      await this.requireDraft(m, id);
      for (const line of dto.lines) {
        const { affected } = await m.update(
          FixedAssetCountLine,
          { id: line.id, countId: id },
          { result: line.result ?? null, note: line.note?.trim() || null },
        );
        if (!affected) {
          throw new BadRequestException('Dòng kiểm kê không thuộc phiếu này');
        }
      }
    });
    return this.findOne(id);
  }

  async close(
    id: string,
    actorId: string | null,
  ): Promise<AssetCountDetailResponseDto> {
    await this.dataSource.transaction(async (m) => {
      const count = await this.requireDraft(m, id);
      const left = (
        await m.find(FixedAssetCountLine, { where: { countId: id } })
      ).filter((l) => !l.result).length;
      if (left) throw new ConflictException(`Còn ${left} tài sản chưa kiểm`);
      Object.assign(count, {
        status: 'CLOSED',
        closedBy: actorId,
        closedAt: new Date(),
      });
      await m.save(count);
    });
    return this.findOne(id);
  }

  async remove(id: string): Promise<{ id: string }> {
    await this.dataSource.transaction(async (m) => {
      const count = await this.requireDraft(m, id);
      await m.save(Object.assign(count, { isDeleted: true }));
    });
    return { id };
  }

  private async requireDraft(m: EntityManager, id: string) {
    const count = await m.findOne(FixedAssetCount, {
      where: { id, isDeleted: false },
      lock: { mode: 'pessimistic_write' },
    });
    if (!count) throw new NotFoundException('Không tìm thấy phiếu kiểm kê');
    if (count.status !== 'DRAFT') {
      throw new ConflictException('Phiếu kiểm kê đã chốt');
    }
    return count;
  }
}
