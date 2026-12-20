import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { EntityManager, In, Like } from 'typeorm';
import type {
  PostingDefaults,
  PostingRule,
  PostingRulePort,
  PostingScope,
} from '@/v2/core/flows/posting';
import { ChartOfAccount } from '@/v2/modules/chart-of-accounts-management/entities/chart-of-account.entity';
import { PostingRuleEntity } from '../entities/posting-rule.entity';

/** Tài khoản tạm: sao kê, hóa đơn bán, hóa đơn mua; và công nợ phải thu, phải trả. */
const DEFAULT_CODES = {
  tempCashId: 'T0001',
  tempSaleId: 'T0002',
  tempPurchaseId: 'T0003',
  receivableId: '131',
  payableId: '331',
} as const;

const TEMP_CODE_PATTERN = 'T0%';

/** Cổng đọc quy tắc cho điều phối hạch toán và gợi ý tài khoản. */
@Injectable()
export class PostingRuleReaderService implements PostingRulePort {
  async rules(
    manager: EntityManager,
    scope: PostingScope,
  ): Promise<PostingRule[]> {
    const rows = await manager.getRepository(PostingRuleEntity).find({
      where: { scope, isActive: true, isDeleted: false },
      relations: { lines: true },
      order: { lines: { sort: 'ASC' } },
    });
    return rows.map((r) => ({
      id: r.id,
      direction: r.direction,
      classificationCode: r.classificationCode,
      lines: r.lines.map((l) => ({
        side: l.side,
        accountSource: l.accountSource,
        accountId: l.accountId,
        amountBase: l.amountBase,
      })),
    }));
  }

  async defaults(manager: EntityManager): Promise<PostingDefaults> {
    const repo = manager.getRepository(ChartOfAccount);
    const accounts = await repo.find({
      select: { id: true, accountCode: true },
      where: [
        { accountCode: In(Object.values(DEFAULT_CODES)), isDeleted: false },
        { accountCode: Like(TEMP_CODE_PATTERN), isDeleted: false },
      ],
    });
    // Tài khoản gốc đã tách theo chi nhánh và hóa đơn: không hạch toán thẳng.
    const split = await repo.find({
      select: { id: true },
      where: { isDeleted: false, isPostable: false },
    });
    const idOf = (code: string): string => {
      const found = accounts.find((a) => a.accountCode === code);
      if (!found) {
        throw new InternalServerErrorException(
          `Thiếu tài khoản ${code} trong hệ thống tài khoản.`,
        );
      }
      return found.id;
    };
    return {
      tempCashId: idOf(DEFAULT_CODES.tempCashId),
      tempSaleId: idOf(DEFAULT_CODES.tempSaleId),
      tempPurchaseId: idOf(DEFAULT_CODES.tempPurchaseId),
      receivableId: idOf(DEFAULT_CODES.receivableId),
      payableId: idOf(DEFAULT_CODES.payableId),
      tempAccountIds: accounts
        .filter((a) => a.accountCode.startsWith('T0'))
        .map((a) => a.id),
      splitAccountIds: (split ?? []).map((a) => a.id),
    };
  }
}
