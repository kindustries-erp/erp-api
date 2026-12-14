import { FindOptionsWhere, ILike, In, Repository } from 'typeorm';
import { toPagedList } from '@/common/utils/paginated-result';
import type {
  AccountRef,
  ClassificationScope,
} from '../contracts/chart-of-accounts-core.contract';
import {
  ClassificationRuleResponseDto,
  QueryClassificationRuleDto,
} from '../dto/classification-rule.dto';
import type { BaseAccountClassificationRuleEntity } from '../entities/base-account-classification-rule.entity';
import type { BaseChartOfAccountEntity } from '../entities/base-chart-of-account.entity';
import {
  ruleKey,
  type SuggestionBook,
} from '../helpers/suggested-accounting.helper';

/** Đọc quy tắc của đúng một `scope`. Module con khai `scope` và tiêm repository. */
export abstract class AbstractClassificationRuleQueryService<
  TRule extends BaseAccountClassificationRuleEntity,
  TAccount extends BaseChartOfAccountEntity,
> {
  protected abstract readonly scope: ClassificationScope;

  constructor(
    protected readonly rules: Repository<TRule>,
    protected readonly accounts: Repository<TAccount>,
  ) {}

  async findAll(query: QueryClassificationRuleDto) {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.max(1, Math.min(200, Number(query.pageSize) || 50));
    const search = query.search?.trim();
    const where = {
      scope: this.scope,
      isDeleted: false,
      ...(query.direction ? { direction: query.direction } : {}),
      ...(search
        ? {
            classificationCode: ILike(`%${search.replace(/[\\%_]/g, '\\$&')}%`),
          }
        : {}),
    } as FindOptionsWhere<TRule>;
    const [rows, total] = await this.rules.findAndCount({
      where,
      order: { direction: 'ASC', classificationCode: 'ASC' } as never,
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    const accounts = await this.loadAccounts(rows);
    return toPagedList(
      rows.map((row) => this.toResponse(row, accounts)),
      page,
      pageSize,
      total,
    );
  }

  /** Nạp một lần toàn bộ quy tắc đang bật và tài khoản liên quan cho một trang chứng từ. */
  async loadSuggestionBook(
    extraAccountIds: (string | null | undefined)[] = [],
  ): Promise<SuggestionBook> {
    const rows = await this.rules.find({
      where: {
        scope: this.scope,
        isDeleted: false,
        isActive: true,
      } as FindOptionsWhere<TRule>,
    });
    return {
      rules: new Map(
        rows.map((row) => [
          ruleKey(row.direction, row.classificationCode),
          row,
        ]),
      ),
      accounts: await this.loadAccounts(rows, extraAccountIds),
    };
  }

  async loadAccounts(
    rows: BaseAccountClassificationRuleEntity[],
    extraIds: (string | null | undefined)[] = [],
  ): Promise<Map<string, AccountRef>> {
    const ids = [
      ...new Set(
        [
          ...rows.flatMap((r) => [
            r.debitAccountId,
            r.creditAccountId,
            r.vatAccountId,
          ]),
          ...extraIds,
        ].filter((id): id is string => !!id),
      ),
    ];
    if (!ids.length) return new Map();
    const found = await this.accounts.find({
      where: { id: In(ids), isDeleted: false } as FindOptionsWhere<TAccount>,
    });
    return new Map(
      found.map((a) => [
        a.id,
        { id: a.id, code: a.accountCode, name: a.accountName },
      ]),
    );
  }

  toResponse(
    row: TRule,
    accounts: ReadonlyMap<string, AccountRef>,
  ): ClassificationRuleResponseDto {
    const ref = (id: string | null) => (id && accounts.get(id)) || null;
    return {
      id: row.id,
      scope: row.scope,
      direction: row.direction,
      classificationCode: row.classificationCode,
      debitAccount: ref(row.debitAccountId),
      creditAccount: ref(row.creditAccountId),
      vatAccount: ref(row.vatAccountId),
      note: row.note ?? null,
      isActive: row.isActive,
      extraData: row.extraData ?? {},
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }
}
