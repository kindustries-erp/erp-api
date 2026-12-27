import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';

import { buildPagination } from '@/common/utils/paginated-result';
import { CashflowSourceAccessService } from '@/v2/modules/cashflow-vouchers-management/services/cashflow-source-access.service';

import type {
  GarageManagementCandidate,
  GarageManagementCandidatesResponse,
  GarageManagementLine,
  GarageManagementLinkView,
  ManagementLineSource,
} from '../dto/garage-management-line.types';
import type { QueryManagementCandidatesDto } from '../dto/query-management-candidates.dto';
import {
  COUNT_MANAGEMENT_CANDIDATES_SQL,
  COUNT_MANAGEMENT_MATCHES_SQL,
  LINKED_MANAGEMENT_LINE_SQL,
  MANAGEMENT_CANDIDATES_SQL,
  managementSearchParams,
} from '../helpers/garage-management-candidates.sql';
import { CashflowVoucherGarageQueryService } from './cashflow-voucher-garage-query.service';

const DEFAULT_PAGE_SIZE = 10;

/**
 * Đọc dòng tiền V2 (sao kê, sổ quỹ) cho phiếu thu chi garage: dòng đang gắn, dòng gợi ý và tìm kiếm.
 * Dữ liệu sao kê chỉ trả theo quyền nguồn của người dùng. Không đọc liên kết V1.
 */
@Injectable()
export class GarageManagementCandidatesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly vouchers: CashflowVoucherGarageQueryService,
    private readonly access: CashflowSourceAccessService,
  ) {}

  async view(
    userId: string,
    branchId: string | undefined,
    voucherId: string,
  ): Promise<GarageManagementLinkView> {
    const voucher = await this.vouchers.findOne(branchId, voucherId);
    const sources = await this.access.allowedSources(userId);
    const managementId = voucher.cashflowManagementId;
    const base = {
      linked: !!managementId,
      sources,
      affectsPosting:
        voucher.voucherType === 'PAYMENT' &&
        voucher.status === 'PAID' &&
        !!voucher.procurementOrderId,
    };
    if (managementId) {
      const line = await this.findLine(voucherId, managementId);
      const visible = !!line && sources.includes(line.sourceType);
      return { ...base, line: visible ? line : null, suggestionCount: 0 };
    }
    const canSuggest = sources.length > 0 && voucher.status !== 'CANCELLED';
    return {
      ...base,
      line: null,
      suggestionCount: canSuggest
        ? await this.count(COUNT_MANAGEMENT_MATCHES_SQL, [
            voucherId,
            branchId ?? null,
            sources,
          ])
        : 0,
    };
  }

  async candidates(
    userId: string,
    branchId: string | undefined,
    voucherId: string,
    query: QueryManagementCandidatesDto,
  ): Promise<GarageManagementCandidatesResponse> {
    // Không có quyền nguồn nào thì 403, trước khi đọc phiếu.
    await this.access.resolveSourceType(userId);
    const sources = await this.access.allowedSources(userId);
    await this.vouchers.findOne(branchId, voucherId);
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? DEFAULT_PAGE_SIZE;
    const params = [
      voucherId,
      branchId ?? null,
      sources,
      ...managementSearchParams(query.search),
    ];
    const [total, items] = await Promise.all([
      this.count(COUNT_MANAGEMENT_CANDIDATES_SQL, params),
      this.dataSource.query<GarageManagementCandidate[]>(
        MANAGEMENT_CANDIDATES_SQL,
        [...params, pageSize, (page - 1) * pageSize],
      ),
    ]);
    return { items, pagination: buildPagination(page, pageSize, total) };
  }

  /** Chặn gắn dòng tiền thuộc nguồn người dùng không được xem. */
  async assertCanLink(
    userId: string,
    voucherId: string,
    managementId: string,
  ): Promise<void> {
    const line = await this.findLine(voucherId, managementId);
    if (!line) throw new NotFoundException('Không tìm thấy dòng tiền');
    await this.access.assertSource(userId, line.sourceType);
  }

  /** Gỡ: như gắn, nhưng dòng tiền đã xóa thì ai có quyền một nguồn bất kỳ cũng gỡ được. */
  async assertCanUnlink(
    userId: string,
    branchId: string | undefined,
    voucherId: string,
  ): Promise<void> {
    const voucher = await this.vouchers.findOne(branchId, voucherId);
    const managementId = voucher.cashflowManagementId;
    const line = managementId
      ? await this.findLine(voucherId, managementId)
      : null;
    if (line) await this.access.assertSource(userId, line.sourceType);
    else await this.access.resolveSourceType(userId);
  }

  private async findLine(
    voucherId: string,
    managementId: string,
  ): Promise<GarageManagementLine | null> {
    const [line] = await this.dataSource.query<GarageManagementLine[]>(
      LINKED_MANAGEMENT_LINE_SQL,
      [voucherId, managementId],
    );
    return line ?? null;
  }

  private async count(
    sql: string,
    params: (string | null | ManagementLineSource[])[],
  ): Promise<number> {
    const [row] = await this.dataSource.query<{ count: number }[]>(sql, params);
    return row?.count ?? 0;
  }
}
