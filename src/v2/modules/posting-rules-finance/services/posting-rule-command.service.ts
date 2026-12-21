import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, IsNull, Not } from 'typeorm';
import type { PostingRuleLine } from '@/v2/core/flows/posting';
import { ChartOfAccount } from '@/v2/modules/chart-of-accounts-management/entities/chart-of-account.entity';
import {
  CreatePostingRuleDto,
  PostingRuleLineDto,
  UpdatePostingRuleDto,
} from '../dto/posting-rule.dto';
import { PostingRuleLineEntity } from '../entities/posting-rule-line.entity';
import { PostingRuleEntity } from '../entities/posting-rule.entity';
import { findRuleLinesError } from '../helpers/posting-rule.helper';

@Injectable()
export class PostingRuleCommandService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  create(dto: CreatePostingRuleDto): Promise<string> {
    return this.dataSource.transaction(async (manager) => {
      const lines = await this.cleanLines(manager, dto, dto.lines);
      const key = this.keyOf(dto);
      await this.assertUnique(manager, key);
      const saved = await manager.getRepository(PostingRuleEntity).save({
        ...key,
        note: dto.note?.trim() || null,
        isActive: dto.isActive ?? true,
      });
      await this.writeLines(manager, saved.id, lines);
      return saved.id;
    });
  }

  update(id: string, dto: UpdatePostingRuleDto): Promise<void> {
    return this.dataSource.transaction(async (manager) => {
      const rule = await this.lock(manager, id);
      const key = this.keyOf({
        scope: dto.scope ?? rule.scope,
        direction: dto.direction ?? rule.direction,
        classificationCode: dto.classificationCode ?? rule.classificationCode,
      });
      await this.assertUnique(manager, key, id);
      // Đổi phạm vi hoặc chiều mà không gửi dòng thì kiểm lại dòng đang có.
      const current =
        dto.lines ??
        (await manager
          .getRepository(PostingRuleLineEntity)
          .find({ where: { ruleId: id }, order: { sort: 'ASC' } }));
      const lines = await this.cleanLines(manager, key, current);
      await manager.getRepository(PostingRuleEntity).update(id, {
        ...key,
        ...(dto.note !== undefined && { note: dto.note?.trim() || null }),
        ...(dto.isActive !== undefined && { isActive: dto.isActive }),
      });
      if (dto.lines) await this.writeLines(manager, id, lines);
    });
  }

  softDelete(id: string): Promise<void> {
    return this.dataSource.transaction(async (manager) => {
      await this.lock(manager, id);
      await manager
        .getRepository(PostingRuleEntity)
        .update(id, { isDeleted: true });
    });
  }

  private keyOf(
    input: Pick<
      CreatePostingRuleDto,
      'scope' | 'direction' | 'classificationCode'
    >,
  ) {
    const classificationCode = input.classificationCode.trim();
    if (!classificationCode) {
      throw new BadRequestException('Mã phân loại không được để trống.');
    }
    return {
      scope: input.scope,
      direction: input.direction,
      classificationCode,
    };
  }

  private async lock(
    manager: EntityManager,
    id: string,
  ): Promise<PostingRuleEntity> {
    const rule = await manager.getRepository(PostingRuleEntity).findOne({
      where: { id, isDeleted: false },
      lock: { mode: 'pessimistic_write' },
    });
    if (!rule) throw new NotFoundException('Không tìm thấy quy tắc hạch toán.');
    return rule;
  }

  private async assertUnique(
    manager: EntityManager,
    key: ReturnType<PostingRuleCommandService['keyOf']>,
    exceptId?: string,
  ): Promise<void> {
    const taken = await manager.getRepository(PostingRuleEntity).count({
      where: {
        ...key,
        isDeleted: false,
        ...(exceptId && { id: Not(exceptId) }),
      },
    });
    if (taken) {
      throw new ConflictException(
        'Đã có quy tắc cho phạm vi, chiều và mã phân loại này.',
      );
    }
  }

  private async cleanLines(
    manager: EntityManager,
    key: Pick<CreatePostingRuleDto, 'scope' | 'direction'>,
    input: PostingRuleLineDto[],
  ): Promise<PostingRuleLine[]> {
    const lines = input.map((l) => ({
      side: l.side,
      accountSource: l.accountSource,
      accountId: l.accountSource === 'MONEY' ? null : (l.accountId ?? null),
      amountBase: l.amountBase,
    }));
    const error = findRuleLinesError(key.scope, key.direction, lines);
    if (error) throw new BadRequestException(error);
    const ids = [
      ...new Set(lines.flatMap((l) => (l.accountId ? [l.accountId] : []))),
    ];
    const found = await manager.getRepository(ChartOfAccount).count({
      where: { id: In(ids), isDeleted: false, isActive: true },
    });
    if (found !== ids.length) {
      throw new BadRequestException(
        'Có tài khoản không tồn tại, đã xóa hoặc đã ngừng dùng.',
      );
    }
    // Tài khoản tổng hợp không hạch toán được; tài khoản tách theo chi nhánh thì được (hệ thống tự chọn con).
    const detail = await manager.getRepository(ChartOfAccount).findOne({
      select: { id: true, accountCode: true },
      where: {
        parentId: In(ids),
        baseAccountId: IsNull(),
        isDeleted: false,
        isActive: true,
      },
    });
    if (detail) {
      throw new BadRequestException(
        `Quy tắc đang dùng tài khoản tổng hợp, hãy chọn tài khoản chi tiết (ví dụ ${detail.accountCode}).`,
      );
    }
    return lines;
  }

  private async writeLines(
    manager: EntityManager,
    ruleId: string,
    lines: PostingRuleLine[],
  ): Promise<void> {
    const repo = manager.getRepository(PostingRuleLineEntity);
    await repo.delete({ ruleId });
    await repo.insert(lines.map((l, sort) => ({ ...l, ruleId, sort })));
  }
}
