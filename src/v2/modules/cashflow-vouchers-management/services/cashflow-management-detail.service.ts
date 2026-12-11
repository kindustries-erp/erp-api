import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';

import { applyVoucherBranchScope } from '@/v2/core/cashflow-vouchers-core';
import type { CashflowManagementDetail } from '../dto/cashflow-management-response.dto';
import { CashflowVoucherManagement } from '../entities/cashflow-voucher-management.entity';
import {
  LINKED_GARAGE_VOUCHERS_SQL,
  LINKED_INVOICES_SQL,
  toLinkedGarageVoucherRow,
  toLinkedInvoiceRow,
  type LinkedGarageVoucherSqlRow,
  type LinkedInvoiceSqlRow,
} from '../helpers/cashflow-management-links.sql';
import { toCashflowManagementRow } from '../helpers/cashflow-management.mapper';
import { CashflowManagementQueryService } from './cashflow-management-query.service';

/**
 * Chi tiết một dòng tiền v2: dòng chính + hóa đơn liên kết (link tra cứu ∪ cấn trừ V1, có `kind`)
 * + phiếu thu chi garage đã nối. Dòng khác chi nhánh đang chọn coi như không tồn tại.
 */
@Injectable()
export class CashflowManagementDetailService {
  constructor(
    @InjectRepository(CashflowVoucherManagement)
    private readonly vouchers: Repository<CashflowVoucherManagement>,
    private readonly query: CashflowManagementQueryService,
  ) {}

  async findOne(
    branchId: string | undefined,
    id: string,
  ): Promise<CashflowManagementDetail> {
    const qb = this.vouchers
      .createQueryBuilder('v')
      .where('v.id = :id AND v.is_deleted = false', { id });
    applyVoucherBranchScope(qb, 'v', { branchId }, 'cfmBranch');
    const entity = await qb.getOne();
    if (!entity) throw new NotFoundException('Không có dòng tiền');

    const db = this.vouchers.manager;
    const [[row], invoices, garage] = await Promise.all([
      this.query.withAccountNames([toCashflowManagementRow(entity)]),
      db.query(LINKED_INVOICES_SQL, [id]) as Promise<LinkedInvoiceSqlRow[]>,
      db.query(LINKED_GARAGE_VOUCHERS_SQL, [id]) as Promise<
        LinkedGarageVoucherSqlRow[]
      >,
    ]);
    const [named] = await this.query.withPartnerNames([row]);
    return {
      ...named,
      linkedInvoices: invoices.map(toLinkedInvoiceRow),
      linkedGarageVouchers: garage.map(toLinkedGarageVoucherRow),
    };
  }
}
