import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, Not, QueryFailedError } from 'typeorm';
import { assertValidExtraData, mergeExtraData } from '@/v2/core/base-core';
import { wouldCreateAccountCycle } from '@/v2/core/chart-of-accounts-core';
import {
  CashflowMasterLookupService,
  type CashflowMasterUsage,
} from '@/v2/modules/cashflow-vouchers-management/services/cashflow-master-lookup.service';
import { CreateChartOfAccountDto } from '../dto/create-chart-of-account.dto';
import { UpdateChartOfAccountDto } from '../dto/update-chart-of-account.dto';
import { AccountClassificationRule } from '../entities/account-classification-rule.entity';
import { ChartOfAccount } from '../entities/chart-of-account.entity';
import { LegacyChartOfAccountMirrorService } from '../legacy/legacy-chart-of-account-mirror.service';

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
      return this.persist(manager, entity);
    });
  }

  softDelete(id: string): Promise<ChartOfAccount> {
    return this.run(undefined, async (manager) => {
      const entity = await this.lock(manager, id);
      const children = await manager
        .getRepository(ChartOfAccount)
        .count({ where: { parentId: id, isDeleted: false } });
      if (children) {
        throw new ConflictException('Tài khoản còn tài khoản con');
      }
      const rules = await manager
        .getRepository(AccountClassificationRule)
        .count({
          where: [
            { debitAccountId: id, isDeleted: false },
            { creditAccountId: id, isDeleted: false },
            { vatAccountId: id, isDeleted: false },
          ],
        });
      if (rules) {
        throw new ConflictException(
          'Tài khoản đang được dùng trong quy tắc phân loại',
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
          'chart_of_accounts_management',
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
      select: { id: true, parentId: true, isDeleted: true },
    });
    if (!rows.some((r) => r.id === parentId && !r.isDeleted)) {
      throw new BadRequestException('Tài khoản mẹ không tồn tại');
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
