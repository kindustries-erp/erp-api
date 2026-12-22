import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { applyMultiKeywordMultiFieldFilter } from '@/common/utils/query-builder.util';
import {
  applyTableFilters,
  applyTableSort,
  emptyOptionsPage,
  findTableColumnOptions,
  parseFilterRecord,
  parseListFilterPayload,
  resolveTableColumn,
  TableFilterPayload,
  TableOptionsPage,
} from '@/common/utils/table-query';
import { QueryGarageCustomerDto } from '../dto/garage-customer.dto';
import { GarageCustomer } from '../entities/garage-customer.entity';
import type { GarageCustomerType } from '../enums/garage-customer-type.enum';
import {
  GARAGE_CUSTOMER_SEARCH_COLUMNS,
  GARAGE_CUSTOMER_TABLE_COLUMNS,
} from '../helpers/garage-customer.columns';
import {
  normalizeVnPhone,
  phoneLocalDigits,
  toNameSearch,
} from '../helpers/garage-customer-phone';

/** Đọc khách garage: danh sách, gợi ý cột, gợi ý theo SĐT/tên, tra đúng SĐT. Bỏ khách đã xóa mềm. */
@Injectable()
export class GarageCustomerQueryService {
  constructor(
    @InjectRepository(GarageCustomer)
    private readonly repo: Repository<GarageCustomer>,
  ) {}

  async findAll(query: QueryGarageCustomerDto) {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.max(1, Math.min(200, Number(query.pageSize) || 20));
    const qb = this.baseQuery();
    const keyword = query.search?.trim();
    if (keyword) {
      applyMultiKeywordMultiFieldFilter(
        qb,
        GARAGE_CUSTOMER_SEARCH_COLUMNS,
        keyword,
        'global_search',
      );
    }
    applyTableFilters(
      qb,
      parseListFilterPayload(query),
      GARAGE_CUSTOMER_TABLE_COLUMNS,
      'filter',
    );
    applyTableSort(
      qb,
      query.sort,
      GARAGE_CUSTOMER_TABLE_COLUMNS,
      { sql: 'c.createdAt', direction: 'DESC' },
      'c.id',
    );
    const [items, total] = await qb
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getManyAndCount();
    return { items, total, page, pageSize };
  }

  async findColumnOptions(
    column: string,
    search: string | undefined,
    page: number,
    pageSize: number,
    filters: unknown,
  ): Promise<TableOptionsPage> {
    const def = resolveTableColumn(GARAGE_CUSTOMER_TABLE_COLUMNS, column);
    if (!def) return emptyOptionsPage(page, pageSize);
    const qb = this.baseQuery();
    applyTableFilters(
      qb,
      toPayload(filters),
      GARAGE_CUSTOMER_TABLE_COLUMNS,
      'col_opt',
      column,
    );
    return findTableColumnOptions(qb, def, search, page, pageSize);
  }

  /**
   * Gợi ý khi gõ: chuỗi chỉ gồm số (từ 3 chữ số) thì tìm SĐT theo phần đầu số thuê bao (`0912`, `912` → `84912%`);
   * có chữ thì tìm tên bỏ dấu (từ 2 ký tự). Có `customerType` thì chỉ gợi ý khách loại đó, và chưa gõ
   * đủ ký tự thì trả các khách đầu tiên của loại đó (dropdown chọn bên bảo hiểm).
   */
  suggest(
    q: string,
    limit = 8,
    customerType?: GarageCustomerType,
  ): Promise<GarageCustomer[]> {
    const isPhone = /^[\d\s+().-]+$/.test(q);
    const local = phoneLocalDigits(q);
    const name = toNameSearch(q);
    const tooShort = isPhone ? local.length < 3 : name.length < 2;
    // Có loại khách (dropdown): chưa gõ đủ thì trả danh sách theo tên của loại đó.
    if (tooShort && !customerType) return Promise.resolve([]);

    const qb = this.baseQuery().take(limit);
    if (!tooShort && isPhone)
      qb.andWhere('c.phone LIKE :phone', { phone: `84${local}%` });
    else if (!tooShort)
      qb.andWhere('c.nameSearch LIKE :name', { name: `%${name}%` });
    if (customerType)
      qb.andWhere('c.customerType = :customerType', { customerType });
    return qb.orderBy('c.name', 'ASC').addOrderBy('c.id', 'ASC').getMany();
  }

  lookup(phone: string): Promise<GarageCustomer | null> {
    const normalized = normalizeVnPhone(phone);
    if (!normalized) return Promise.resolve(null);
    return this.repo.findOne({
      where: { phone: normalized, isDeleted: false },
    });
  }

  async findOne(id: string): Promise<GarageCustomer> {
    const found = await this.repo.findOne({ where: { id, isDeleted: false } });
    if (!found) throw new NotFoundException('Không tìm thấy khách hàng');
    return found;
  }

  private baseQuery() {
    return this.repo.createQueryBuilder('c').where('c.isDeleted = false');
  }
}

/** Nhận cả payload đầy đủ lẫn dạng rút gọn `{ cột: [giá trị] }` từ bảng V2. */
function toPayload(raw: unknown): TableFilterPayload {
  const parsed = parseFilterRecord<
    TableFilterPayload & Record<string, unknown>
  >(raw);
  if (!parsed) return {};
  const hasEnvelope = [
    'columnFilters',
    'columnSearch',
    'columnOperators',
    'dateRanges',
  ].some((key) => key in parsed);
  return hasEnvelope
    ? parsed
    : { columnFilters: parsed as Record<string, string[]> };
}
