import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { FindOptionsWhere, IsNull, Repository } from 'typeorm';
import { branchWhere } from '@/v2/core/platform/branches';
import type { CaseCustomerCasesResponse } from '../dto/case-customer.types';
import { CaseGarage } from '../entities/case-garage.entity';
import { summarizeCustomerDebt } from '../helpers/case-customer-debt.helper';
import { CaseListEnrichmentService } from './case-list-enrichment.service';
import {
  CaseCustomerScope,
  CaseListFilter,
  CaseListQueryService,
} from './case-list-query.service';

export type CustomerTableFilter = Omit<
  CaseListFilter,
  'branchId' | 'customerScope' | 'includeDeleted'
>;

/**
 * Tab Khách hàng của drawer: bảng mọi phiếu của khách (cùng truy vấn với danh sách chính) và thẻ tổng.
 * Khách suy ra từ phiếu đang mở. Bộ lọc của bảng không ảnh hưởng thẻ tổng.
 */
@Injectable()
export class CaseCustomerQueryService {
  constructor(
    @InjectRepository(CaseGarage)
    private readonly cases: Repository<CaseGarage>,
    private readonly list: CaseListQueryService,
    private readonly enrichment: CaseListEnrichmentService,
  ) {}

  async findByCase(
    branchId: string | undefined,
    id: string,
    table: CustomerTableFilter,
    now: Date = new Date(),
  ): Promise<CaseCustomerCasesResponse> {
    const current = await this.cases.findOne({
      select: {
        id: true,
        accountKey: true,
        customerCode: true,
        customerName: true,
      },
      where: {
        id,
        ...branchWhere(branchId),
        isDeleted: false,
        externalDeletedAt: IsNull(),
      } as FindOptionsWhere<CaseGarage>,
    });
    if (!current) throw new NotFoundException('Không tìm thấy vụ việc.');

    const customerCode = current.customerCode?.trim()
      ? current.customerCode
      : null;
    const customerScope: CaseCustomerScope = customerCode
      ? { accountKey: current.accountKey, customerCode }
      : { caseId: current.id };
    return this.buildResponse(
      branchId,
      customerScope,
      {
        accountKey: current.accountKey,
        code: customerCode,
        name: current.customerName ?? null,
      },
      table,
      now,
    );
  }

  /**
   * Trang Khách hàng garage: mọi phiếu đã gắn `customer_id` (mọi chi nhánh, vì khách dùng chung) và thẻ công nợ.
   * Cùng dạng response với `findByCase` để web dùng lại bảng và thẻ tổng.
   */
  findByGarageCustomer(
    customer: { id: string; code: string; name: string },
    table: CustomerTableFilter,
    now: Date = new Date(),
  ): Promise<CaseCustomerCasesResponse> {
    return this.buildResponse(
      undefined,
      { garageCustomerId: customer.id },
      { accountKey: '', code: customer.code, name: customer.name },
      table,
      now,
    );
  }

  private async buildResponse(
    branchId: string | undefined,
    customerScope: CaseCustomerScope,
    customer: { accountKey: string; code: string | null; name: string | null },
    table: CustomerTableFilter,
    now: Date,
  ): Promise<CaseCustomerCasesResponse> {
    const [page, all] = await Promise.all([
      this.list.findPage({ ...table, branchId, customerScope }),
      this.list
        .baseQuery({ branchId, customerScope })
        .select([
          'c.id',
          'c.status',
          'c.completedAt',
          'c.totalAmountWithTax',
          'c.excludeFromDebt',
          'c.excludeFromReports',
        ])
        .getMany(),
    ]);
    const sums = await this.enrichment.settlementSums(all.map((c) => c.id));

    return {
      ...page,
      extraData: {
        customer: { ...customer, caseCount: all.length },
        debt: summarizeCustomerDebt(
          all.map((c) => ({
            status: c.status,
            completedAt: c.completedAt,
            totalAmountWithTax: c.totalAmountWithTax,
            excludeFromDebt: c.excludeFromDebt,
            excludeFromReports: c.excludeFromReports,
            receipts: sums.get(c.id)?.receipts ?? 0,
            ledger: sums.get(c.id)?.ledger,
          })),
          now,
        ),
      },
    };
  }
}
