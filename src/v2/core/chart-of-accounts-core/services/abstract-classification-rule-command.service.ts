import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import {
  DeepPartial,
  EntityManager,
  FindOptionsWhere,
  In,
  Not,
  QueryFailedError,
  Repository,
} from 'typeorm';
import { assertValidExtraData, mergeExtraData } from '@/v2/core/base-core';
import type { ClassificationScope } from '../contracts/chart-of-accounts-core.contract';
import {
  CreateClassificationRuleDto,
  UpdateClassificationRuleDto,
} from '../dto/classification-rule.dto';
import type { BaseAccountClassificationRuleEntity } from '../entities/base-account-classification-rule.entity';
import type { BaseChartOfAccountEntity } from '../entities/base-chart-of-account.entity';
import type { AbstractClassificationRuleQueryService } from './abstract-classification-rule-query.service';

const DUPLICATE = 'Phân loại này đã có quy tắc cho chiều đã chọn';

/** Ghi quy tắc của đúng một `scope`. Không ghi bút toán hay chứng từ nào. */
export abstract class AbstractClassificationRuleCommandService<
  TRule extends BaseAccountClassificationRuleEntity,
  TAccount extends BaseChartOfAccountEntity,
> {
  protected abstract readonly scope: ClassificationScope;

  constructor(
    protected readonly rules: Repository<TRule>,
    protected readonly accounts: Repository<TAccount>,
    protected readonly query: AbstractClassificationRuleQueryService<
      TRule,
      TAccount
    >,
  ) {}

  async create(dto: CreateClassificationRuleDto) {
    if (dto.extraData !== undefined) assertValidExtraData(dto.extraData);
    const row = this.rules.create({
      scope: this.scope,
      direction: dto.direction,
      classificationCode: dto.classificationCode.trim(),
      debitAccountId: dto.debitAccountId ?? null,
      creditAccountId: dto.creditAccountId ?? null,
      vatAccountId: dto.vatAccountId ?? null,
      note: dto.note ?? null,
      isActive: dto.isActive ?? true,
      extraData: dto.extraData ?? {},
      isDeleted: false,
    } as DeepPartial<TRule>);
    return this.save(row, 'Tạo thành công', [
      row.debitAccountId,
      row.creditAccountId,
      row.vatAccountId,
    ]);
  }

  async update(id: string, dto: UpdateClassificationRuleDto) {
    const row = await this.requireById(id);
    const { extraData, classificationCode, ...fields } = dto;
    // `null` chỉ có nghĩa "bỏ trống" ở cột nullable; cột bắt buộc thì giữ giá trị cũ.
    const { direction, isActive, ...nullable } = fields;
    Object.assign(
      row,
      Object.fromEntries(
        Object.entries(nullable).filter(([, v]) => v !== undefined),
      ),
    );
    if (direction != null) row.direction = direction;
    if (isActive != null) row.isActive = isActive;
    if (classificationCode != null) {
      row.classificationCode = classificationCode.trim();
    }
    if (extraData !== undefined) {
      row.extraData = mergeExtraData(row.extraData, extraData);
    }
    // Chỉ kiểm tài khoản vừa đổi: quy tắc trỏ tài khoản đã ngừng vẫn tắt, sửa ghi chú được.
    return this.save(row, 'Cập nhật thành công', [
      dto.debitAccountId,
      dto.creditAccountId,
      dto.vatAccountId,
    ]);
  }

  async remove(id: string) {
    const row = await this.requireById(id);
    row.isDeleted = true;
    const saved = await this.rules.save(row as DeepPartial<TRule>);
    return this.respond(saved as TRule, 'Xóa thành công');
  }

  private async save(
    row: TRule,
    message: string,
    changedAccountIds: (string | null | undefined)[],
  ) {
    if (!row.classificationCode) {
      throw new BadRequestException('Mã phân loại là bắt buộc');
    }
    if (!row.debitAccountId && !row.creditAccountId && !row.vatAccountId) {
      throw new BadRequestException('Quy tắc cần ít nhất một tài khoản');
    }
    try {
      // Cùng transaction: khóa `FOR SHARE` tài khoản tới khi ghi xong, không đua với lệnh xóa.
      const saved = await this.rules.manager.transaction(async (manager) => {
        await this.assertAccounts(manager, changedAccountIds);
        const rules = manager.withRepository(this.rules);
        const duplicate = await rules.findOne({
          where: {
            scope: this.scope,
            direction: row.direction,
            classificationCode: row.classificationCode,
            isDeleted: false,
            ...(row.id ? { id: Not(row.id) } : {}),
          } as FindOptionsWhere<TRule>,
        });
        if (duplicate) throw new ConflictException(DUPLICATE);
        return rules.save(row as DeepPartial<TRule>);
      });
      return await this.respond(saved as TRule, message);
    } catch (error) {
      if (
        error instanceof QueryFailedError &&
        (error.driverError as { code?: string }).code === '23505'
      ) {
        throw new ConflictException(DUPLICATE);
      }
      throw error;
    }
  }

  private async assertAccounts(
    manager: EntityManager,
    accountIds: (string | null | undefined)[],
  ): Promise<void> {
    const ids = [...new Set(accountIds.filter((id): id is string => !!id))];
    if (!ids.length) return;
    const found = await manager.withRepository(this.accounts).find({
      where: {
        id: In(ids),
        isDeleted: false,
        isActive: true,
      } as FindOptionsWhere<TAccount>,
      lock: { mode: 'pessimistic_read' },
    });
    if (found.length !== ids.length) {
      throw new BadRequestException(
        'Có tài khoản không tồn tại hoặc đã ngừng dùng',
      );
    }
  }

  private async requireById(id: string): Promise<TRule> {
    const row = await this.rules.findOne({
      where: {
        id,
        scope: this.scope,
        isDeleted: false,
      } as FindOptionsWhere<TRule>,
    });
    if (!row) throw new NotFoundException('Không tìm thấy quy tắc');
    return row;
  }

  private async respond(row: TRule, message: string) {
    const accounts = await this.query.loadAccounts([row]);
    return { message, data: this.query.toResponse(row, accounts) };
  }
}
