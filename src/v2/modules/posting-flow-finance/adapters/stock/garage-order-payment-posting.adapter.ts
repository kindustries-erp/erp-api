import { Injectable } from '@nestjs/common';
import { EntityManager, In } from 'typeorm';
import type { PostingSource } from '@/v2/core/flows/posting';
import { ChartOfAccount } from '@/v2/modules/chart-of-accounts-management/entities/chart-of-account.entity';
import { PostingRuleReaderService } from '@/v2/modules/posting-rules-finance/services/posting-rule-reader.service';
import { PostingLineBag } from '../../helpers/stock-ledger-lines.helper';
import {
  type StockDocumentHeaderRow,
  StockDocumentPostingBase,
  toStockSource,
} from './stock-document-posting.base';
import { activePartnerSql } from '../../helpers/posting-partner.sql';

export interface GarageOrderPaymentHeaderRow extends StockDocumentHeaderRow {
  amount: string | number;
  payment_method: string | null;
}

/** Tiền mặt Việt Nam; hệ thống tài khoản không mở chi tiết thì dùng 111. */
const CASH_CODES = ['1111', '111'];
const CASH_METHOD = 'Tiền mặt';

/**
 * Phiếu chi Garage đã chi cho đơn mua: Nợ phải trả người bán / Có tiền. Chi tiền mặt ghi Có quỹ tiền mặt;
 * chuyển khoản chưa biết tài khoản ngân hàng nào nên vế Có để tài khoản tạm cho kế toán chọn.
 */
export function toGarageOrderPaymentSource(
  header: GarageOrderPaymentHeaderRow,
  payableId: string,
  cashId: string | null,
): PostingSource | null {
  const bag = new PostingLineBag();
  bag.add('DEBIT', payableId, header.amount, 0);
  if (header.payment_method === CASH_METHOD && cashId) {
    bag.add('CREDIT', cashId, header.amount, 0);
  } else {
    bag.addTemp('CREDIT', header.amount, 0);
  }
  return toStockSource(
    'GARAGE_PAYMENT',
    'OUT',
    header,
    bag,
    'Chi tiền mua hàng theo đơn mua',
  );
}

/**
 * Chỉ phiếu chi gắn đơn mua, đã chi và CHƯA gắn dòng tiền kế toán. Phiếu đã gắn sao kê hoặc sổ quỹ thì
 * dòng tiền kế toán hạch toán, nguồn này tự rút để không ghi hai lần.
 */
@Injectable()
export class GarageOrderPaymentPostingAdapter extends StockDocumentPostingBase<GarageOrderPaymentHeaderRow> {
  readonly sourceType = 'GARAGE_PAYMENT' as const;
  protected readonly headerSql = `
    SELECT v.id, v.voucher_code AS document_no, v.trans_date::text AS entry_date,
           v.partner_name, v.branch_id, v.amount, v.payment_method,
           ${activePartnerSql(
             'coalesce(v.partner_id, (SELECT o.supplier_id FROM proc_orders_garage o WHERE o.id = v.procurement_order_id))',
           )} AS partner_id
      FROM cashflow_vouchers_garage v
     WHERE v.is_deleted = false AND v.voucher_type = 'PAYMENT' AND v.status = 'PAID'
       AND v.procurement_order_id IS NOT NULL
       AND v.cashflow_management_id IS NULL`;

  constructor(private readonly rules: PostingRuleReaderService) {
    super();
  }

  protected async build(
    manager: EntityManager,
    headers: GarageOrderPaymentHeaderRow[],
  ): Promise<(PostingSource | null)[]> {
    const { payableId } = await this.rules.defaults(manager);
    const accounts = await manager.getRepository(ChartOfAccount).find({
      select: { id: true, accountCode: true },
      where: { accountCode: In(CASH_CODES), isDeleted: false, isActive: true },
    });
    const cashId =
      CASH_CODES.map(
        (code) => accounts.find((a) => a.accountCode === code)?.id,
      ).find(Boolean) ?? null;
    return headers.map((h) => toGarageOrderPaymentSource(h, payableId, cashId));
  }
}
