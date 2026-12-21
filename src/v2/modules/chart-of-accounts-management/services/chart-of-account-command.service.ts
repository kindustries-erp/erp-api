import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, Not, QueryFailedError } from 'typeorm';
import { assertValidExtraData, mergeExtraData } from '@/v2/core/platform/base';
import {
  findSplitLeaves,
  wouldCreateAccountCycle,
} from '@/v2/core/data/chart-of-accounts';
import {
  CashflowMasterLookupService,
  type CashflowMasterUsage,
} from '@/v2/modules/cashflow-vouchers-management/services/cashflow-master-lookup.service';
import { PostingRuleLineEntity } from '@/v2/modules/posting-rules-finance/entities/posting-rule-line.entity';
import { CreateChartOfAccountDto } from '../dto/create-chart-of-account.dto';
import { UpdateChartOfAccountDto } from '../dto/update-chart-of-account.dto';
import { ChartOfAccount } from '../entities/chart-of-account.entity';
import { LegacyChartOfAccountMirrorService } from '../legacy/legacy-chart-of-account-mirror.service';
import { CHART_OF_ACCOUNTS_LOCK_KEY } from './chart-of-account-dimension.service';

const describeUsage = (u: CashflowMasterUsage): string =>
  `${u.kind === 'BANK' ? 'tài khoản NH' : 'sổ quỹ'} "${u.name}"` +
  (u.branchName ? ` (chi nhánh ${u.branchName})` : '');

/**
 * Nơi ghi duy nhất của danh mục tài khoản (V1 cũng ủy quyền vào đây).
 * Mỗi lệnh một transaction, gồm cả bản soi V1.
 */
@Injectable()
export class ChartOfAccountCommandService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly mirror: LegacyChartOfAccountMirrorService,
    private readonly masters: CashflowMasterLookupService,
  ) {}

  create(dto: CreateChartOfAccountDto): Promise<ChartOfAccount> {
    if (dto.extraData !== undefined) assertValidExtraData(dto.extraData);
    const accountCode = this.required(dto.accountCode, 'Mã tài khoản');
    const accountName = this.required(dto.accountName, 'Tên tài khoản');
    return this.run(accountCode, async (manager) => {
      const repo = manager.getRepository(ChartOfAccount);
      await this.assertCodeFree(manager, accountCode);
      const entity = repo.create({
        accountCode,
        accountName,
        accountType: dto.accountType ?? 'ASSET',
        parentId: dto.parentId || null,
        description: dto.description ?? null,
        isActive: dto.isActive ?? true,
        isSplit: dto.isSplit ?? false,
        extraData: dto.extraData ?? {},
        isDeleted: false,
      });
      if (entity.parentId) await this.assertParent(manager, entity.parentId);
      return this.persist(manager, entity);
    });
  }

  update(id: string, dto: UpdateChartOfAccountDto): Promise<ChartOfAccount> {
    return this.run(dto.accountCode, async (manager) => {
      const entity = await this.lock(manager, id);
      if (entity.baseAccountId) this.assertChildEditable(entity, dto);
      if (dto.accountCode !== undefined) {
        const code = this.required(dto.accountCode, 'Mã tài khoản');
        if (code !== entity.accountCode) {
          await this.assertCodeFree(manager, code, id);
          entity.accountCode = code;
        }
      }
      if (dto.accountName !== undefined) {
        entity.accountName = this.required(dto.accountName, 'Tên tài khoản');
      }
      if (dto.accountType != null) entity.accountType = dto.accountType;
      if (dto.description !== undefined) entity.description = dto.description;
      if (dto.isActive != null) entity.isActive = dto.isActive;
      if (dto.parentId !== undefined) {
        const parentId = dto.parentId || null;
        // Màn hình V1 luôn gửi lại cha cũ: chỉ kiểm khi cha thật sự đổi.
        if (parentId && parentId !== entity.parentId) {
          await this.assertParent(manager, parentId, id);
        }
        entity.parentId = parentId;
      }
      if (dto.extraData !== undefined) {
        entity.extraData = mergeExtraData(entity.extraData, dto.extraData);
      }
      if (dto.isSplit != null && dto.isSplit !== entity.isSplit) {
        if (!dto.isSplit) await this.closeSplit(manager, entity);
        entity.isSplit = dto.isSplit;
      }
      return this.persist(manager, entity);
    });
  }

  softDelete(id: string): Promise<ChartOfAccount> {
    return this.run(undefined, async (manager) => {
      const entity = await this.lock(manager, id);
      if (entity.baseAccountId) {
        const base = await manager.getRepository(ChartOfAccount).findOne({
          where: { id: entity.baseAccountId, isDeleted: false },
        });
        if (base?.isSplit) {
          throw new ConflictException(
            'Tài khoản con theo chi nhánh chỉ xóa được sau khi tắt tách ở tài khoản gốc',
          );
        }
      }
      const children = await manager
        .getRepository(ChartOfAccount)
        .count({ where: { parentId: id, isDeleted: false } });
      if (children) {
        throw new ConflictException('Tài khoản còn tài khoản con');
      }
      const rules = await manager.getRepository(PostingRuleLineEntity).count({
        where: { accountId: id, rule: { isDeleted: false } },
      });
      if (rules) {
        throw new ConflictException(
          'Tài khoản đang được dùng trong quy tắc hạch toán',
        );
      }
      const used = await this.masters.listUsingAccount(id, manager);
      if (used.length) {
        throw new ConflictException(
          `Tài khoản đang gắn với ${used.map(describeUsage).join(', ')}`,
        );
      }
      entity.isDeleted = true;
      return this.persist(manager, entity);
    });
  }

  /** Tài khoản con do hệ thống sinh: mã, cha, loại và chiều không sửa tay. */
  private assertChildEditable(
    entity: ChartOfAccount,
    dto: UpdateChartOfAccountDto,
  ): void {
    const changed =
      (dto.accountCode !== undefined &&
        dto.accountCode.trim() !== entity.accountCode) ||
      (dto.parentId !== undefined &&
        (dto.parentId || null) !== entity.parentId) ||
      (dto.accountType != null && dto.accountType !== entity.accountType) ||
      dto.isSplit === true;
    if (changed) {
      throw new BadRequestException(
        'Tài khoản con theo chi nhánh do hệ thống sinh: không sửa mã, tài khoản mẹ, loại và không tách tiếp',
      );
    }
  }

  /**
   * Tắt tách: chỉ khi tài khoản con chưa có bút toán đã duyệt. Tài khoản con
   * ngừng dùng, lá gốc hạch toán thẳng lại được.
   */
  private async closeSplit(
    manager: EntityManager,
    entity: ChartOfAccount,
  ): Promise<void> {
    const repo = manager.getRepository(ChartOfAccount);
    const live = await repo.find({ where: { isDeleted: false } });
    const leaves = findSplitLeaves(entity.id, live);
    const leafIds = new Set(leaves.map((l) => l.id));
    const children = live.filter(
      (a) => a.baseAccountId && leafIds.has(a.baseAccountId),
    );
    if (children.length) {
      const rows = (await manager.query(
        `SELECT count(*)::text AS count
           FROM journal_entry_lines_finance l
           JOIN journal_entries_finance e ON e.id = l.entry_id
          WHERE l.account_id = ANY($1::uuid[])
            AND e.status = 'POSTED' AND e.is_deleted = false`,
        [children.map((c) => c.id)],
      )) as Array<{ count: string }> | undefined;
      if (Number(rows?.[0]?.count ?? 0) > 0) {
        throw new ConflictException(
          'Tài khoản con đã có bút toán được duyệt, không tắt tách được',
        );
      }
    }
    for (const child of children) {
      if (!child.isActive) continue;
      child.isActive = false;
      await this.persist(manager, child);
    }
    for (const leaf of leaves) {
      if (leaf.id === entity.id) continue;
      if (!leaf.isSplit && leaf.isPostable) continue;
      leaf.isSplit = false;
      leaf.isPostable = true;
      await repo.save(leaf);
    }
    entity.isPostable = true;
  }

  private async persist(
    manager: EntityManager,
    entity: ChartOfAccount,
  ): Promise<ChartOfAccount> {
    const saved = await manager.getRepository(ChartOfAccount).save(entity);
    await this.mirror.mirror(manager, saved);
    return saved;
  }

  private async run<T>(
    code: string | undefined,
    work: (manager: EntityManager) => Promise<T>,
  ): Promise<T> {
    try {
      return await this.dataSource.transaction(async (manager) => {
        // Ghi danh mục chạy tuần tự: hai lệnh đổi cha không tạo vòng và không deadlock.
        await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
          CHART_OF_ACCOUNTS_LOCK_KEY,
        ]);
        return work(manager);
      });
    } catch (error) {
      if (
        error instanceof QueryFailedError &&
        (error.driverError as { code?: string }).code === '23505'
      ) {
        throw this.duplicate(code);
      }
      throw error;
    }
  }

  private duplicate(code: string | undefined): ConflictException {
    return new ConflictException(
      `Mã tài khoản "${code?.trim() ?? ''}" đã tồn tại trên hệ thống`,
    );
  }

  private required(value: string | undefined, label: string): string {
    const trimmed = value?.trim();
    if (!trimmed) throw new BadRequestException(`${label} là bắt buộc`);
    return trimmed;
  }

  /** Tính cả dòng đã xóa mềm: cả hai bảng đều unique toàn phần. */
  private async assertCodeFree(
    manager: EntityManager,
    accountCode: string,
    selfId?: string,
  ): Promise<void> {
    const existing = await manager.getRepository(ChartOfAccount).findOne({
      where: { accountCode, ...(selfId ? { id: Not(selfId) } : {}) },
    });
    if (existing) throw this.duplicate(accountCode);
  }

  private async assertParent(
    manager: EntityManager,
    parentId: string,
    selfId?: string,
  ): Promise<void> {
    if (parentId === selfId) {
      throw new BadRequestException(
        'Tài khoản không thể tự làm tài khoản mẹ của chính mình',
      );
    }
    const rows = await manager.getRepository(ChartOfAccount).find({
      select: {
        id: true,
        parentId: true,
        isDeleted: true,
        baseAccountId: true,
        isPostable: true,
      },
    });
    const parent = rows.find((r) => r.id === parentId && !r.isDeleted);
    if (!parent) {
      throw new BadRequestException('Tài khoản mẹ không tồn tại');
    }
    // Tài khoản con theo chiều và lá gốc đã tách không nhận thêm con tạo tay.
    if (parent.baseAccountId || parent.isPostable === false) {
      throw new BadRequestException(
        'Tài khoản mẹ đã tách theo chi nhánh và hóa đơn, không thêm tài khoản con thủ công',
      );
    }
    const parentOf = new Map(rows.map((r) => [r.id, r.parentId]));
    if (selfId && wouldCreateAccountCycle(selfId, parentId, parentOf)) {
      throw new BadRequestException('Tài khoản mẹ tạo vòng lặp trong cây');
    }
  }

  private async lock(
    manager: EntityManager,
    id: string,
  ): Promise<ChartOfAccount> {
    const entity = await manager.getRepository(ChartOfAccount).findOne({
      where: { id, isDeleted: false },
      lock: { mode: 'pessimistic_write' },
    });
    if (!entity) throw new NotFoundException('Tài khoản kế toán không tồn tại');
    return entity;
  }
}
