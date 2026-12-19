import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { ErpBankTransaction } from '../entities/erp_bank_transaction.entity';
import { AccountingCoreService } from '../../accounting-core/services/accounting-core.service';
import { UpdateBankTransactionDto } from '../dto/update-bank-transaction.dto';
import { CreateBankTransactionDto } from '../dto/create-bank-transaction.dto';
import { normalizeBranchColumns } from '../../common/utils/branch-ids.util';
import { BusinessPartnersCoreService } from '@/v2/core/data/business-partners';
import type {
  CashflowClassification,
  CashflowPurpose,
} from '../constants/cashflow-attributes.constants';
import { isPurposeAllowed } from '../constants/cashflow-attributes.constants';
import { assertNetoffChangeAllowed } from '@/erp-invoices-core/helpers/invoice-tax-status.helper';

@Injectable()
export class TransactionAccountingService {
  constructor(
    @InjectRepository(ErpBankTransaction)
    private readonly transactionRepo: Repository<ErpBankTransaction>,
    private readonly dataSource: DataSource,
    private readonly accountingCoreService: AccountingCoreService,
    private readonly partners: BusinessPartnersCoreService,
  ) {}

  private assertCashflowPair(
    classification: CashflowClassification | null | undefined,
    purpose: CashflowPurpose | null | undefined,
  ): void {
    if (!isPurposeAllowed(classification, purpose)) {
      throw new BadRequestException('Mục đích không thuộc Phân loại đã chọn.');
    }
  }

  /** Chặn id chi nhánh không tồn tại, tránh lỗi FK 500 từ DB. */
  private async assertBranchesExist(branchIds: string[]): Promise<void> {
    if (branchIds.length === 0) return;
    const rows: { id: string }[] = await this.dataSource.query(
      'SELECT id FROM branches_management WHERE id = ANY($1) AND is_deleted = false',
      [branchIds],
    );
    const found = new Set(rows.map((row) => row.id));
    const missing = branchIds.filter((id) => !found.has(id));
    if (missing.length > 0) {
      throw new BadRequestException(
        `Chi nhánh không tồn tại: ${missing.join(', ')}`,
      );
    }
  }

  async createManualTransaction(dto: CreateBankTransactionDto) {
    if (!dto.bankAccountId && !dto.cashBookId) {
      throw new BadRequestException(
        'Must provide either bankAccountId or cashBookId',
      );
    }
    this.assertCashflowPair(dto.cashflowClassification, dto.cashflowPurpose);
    const createData = { ...dto };
    delete (createData as any).attributes;
    // Chuẩn hóa hai cột chi nhánh để branch_ids luôn là nguồn chuẩn
    const branchColumns = normalizeBranchColumns({
      branchIds: dto.branchIds,
      branchId: dto.branchId,
    });
    await this.assertBranchesExist(branchColumns.branchIds);
    Object.assign(createData, branchColumns);
    const txn = this.transactionRepo.create(createData);
    return this.transactionRepo.save(txn);
  }

  async getTransactionPosting(id: string) {
    const txn = await this.transactionRepo.findOne({
      where: { id, isDeleted: false },
    });
    if (!txn) {
      throw new NotFoundException(`Transaction ${id} not found`);
    }

    const entries = await this.accountingCoreService.getJournalEntriesBySource(
      txn.id,
      txn.sourceType,
    );

    if (entries.length === 0) {
      return {
        postingStatus: 'UNPOSTED',
        journalEntryId: null,
        postingDate: null,
        description: txn.note || txn.description || null,
        lines: [],
        totalDebit: 0,
        totalCredit: 0,
        isBalanced: true,
      };
    }

    const latest = entries[0];
    const lineMap = new Map<
      string,
      {
        id: string;
        accountId: string;
        debit: number;
        credit: number;
        description: string;
      }
    >();

    for (const entry of entries) {
      for (const line of entry.lines || []) {
        const accountId = line.accountId;
        const key = accountId || line.id;
        if (!lineMap.has(key)) {
          lineMap.set(key, {
            id: line.id,
            accountId,
            debit: 0,
            credit: 0,
            description: line.description || entry.description || '',
          });
        }
        const item = lineMap.get(key)!;
        item.debit += Number(line.debit) || 0;
        item.credit += Number(line.credit) || 0;
      }
    }

    const lines = Array.from(lineMap.values());
    const totalDebit = lines.reduce((sum, l) => sum + (l.debit || 0), 0);
    const totalCredit = lines.reduce((sum, l) => sum + (l.credit || 0), 0);

    return {
      postingStatus: 'POSTED',
      journalEntryId: entries.length === 1 ? latest.id : null,
      postingDate: latest.date ? latest.date.toISOString().slice(0, 10) : null,
      description: latest.description || txn.note || null,
      lines,
      totalDebit,
      totalCredit,
      isBalanced: Math.abs(totalDebit - totalCredit) < 0.01,
    };
  }

  async unpostTransaction(id: string) {
    const txn = await this.transactionRepo.findOne({
      where: { id, isDeleted: false },
    });
    if (!txn) {
      throw new NotFoundException(`Transaction ${id} not found`);
    }

    await this.accountingCoreService.deleteJournalEntryBySource(
      txn.id,
      txn.sourceType,
    );

    return this.getTransactionPosting(id);
  }

  async updateTransaction(id: string, dto: UpdateBankTransactionDto) {
    const txn = await this.transactionRepo.findOne({
      where: { id, isDeleted: false },
      relations: ['bankAccount', 'cashBook'],
    });
    if (!txn) {
      throw new NotFoundException(`Transaction ${id} not found`);
    }
    this.assertCashflowPair(
      dto.cashflowClassification !== undefined
        ? dto.cashflowClassification
        : txn.cashflowClassification,
      dto.cashflowPurpose !== undefined
        ? dto.cashflowPurpose
        : txn.cashflowPurpose,
    );
    const { invoicePartner, ...rest } = dto;
    const updateData = { ...rest };
    delete (updateData as any).attributes;
    // Diễn giải ngân hàng (description) là chỉ đọc, không ghi đè qua update
    delete (updateData as any).description;
    Object.assign(txn, updateData);
    if (invoicePartner) {
      txn.partnerId = await this.partners.ensurePartnerForInvoiceKey({
        taxCode: invoicePartner.taxCode ?? null,
        name: invoicePartner.name,
        partnerType: invoicePartner.partnerType,
      });
    }
    // Đồng bộ branch_id (chi nhánh chính) với branch_ids
    if (dto.branchIds !== undefined) {
      await this.assertBranchesExist(dto.branchIds);
      txn.branchIds = dto.branchIds;
      txn.branchId = dto.branchIds[0] ?? null;
    } else if (dto.branchId !== undefined) {
      await this.assertBranchesExist(dto.branchId ? [dto.branchId] : []);
      txn.branchIds = dto.branchId ? [dto.branchId] : [];
      txn.branchId = dto.branchId ?? null;
    }
    return this.transactionRepo.save(txn);
  }

  async linkInvoiceToTransaction(
    txnId: string,
    payload: { invoiceId: string; netOffAmount?: number },
  ) {
    const txn = await this.transactionRepo.findOne({
      where: { id: txnId, isDeleted: false },
    });
    if (!txn) {
      throw new NotFoundException(`Transaction ${txnId} not found`);
    }

    const invoice = await this.dataSource.query(
      `SELECT id, branch_id, direction, buyer_name, seller_name, invoice_no, serial_no, tax_invoice_status FROM erp_invoices WHERE id = $1 AND is_deleted = false LIMIT 1`,
      [payload.invoiceId],
    );
    if (!invoice || invoice.length === 0) {
      throw new NotFoundException(`Invoice ${payload.invoiceId} not found`);
    }
    const invRow = invoice[0];

    const existing = await this.dataSource.query(
      `SELECT id, net_off_amount FROM erp_invoice_voucher_netoff WHERE invoice_id = $1 AND bank_transaction_id = $2 LIMIT 1`,
      [payload.invoiceId, txnId],
    );

    const netOffAmount =
      payload.netOffAmount ?? Number(txn.creditAmount || txn.debitAmount || 0);

    assertNetoffChangeAllowed(
      invRow.tax_invoice_status,
      Number(existing?.[0]?.net_off_amount ?? 0),
      Number(netOffAmount),
      `${invRow.serial_no ?? ''}-${invRow.invoice_no} `,
    );

    if (existing && existing.length > 0) {
      await this.dataSource.query(
        `UPDATE erp_invoice_voucher_netoff SET net_off_amount = $1, updated_at = now() WHERE id = $2`,
        [netOffAmount, existing[0].id],
      );
    } else {
      await this.dataSource.query(
        `INSERT INTO erp_invoice_voucher_netoff (id, invoice_id, bank_transaction_id, net_off_amount, created_at, updated_at)
         VALUES (gen_random_uuid(), $1, $2, $3, now(), now())`,
        [payload.invoiceId, txnId, netOffAmount],
      );
    }

    return { message: 'Đã liên kết hóa đơn thành công' };
  }

  async removeInvoiceFromTransaction(
    txnId: string,
    invoiceIdOrNetOffId: string,
  ) {
    // 1. Tìm các invoice_id bị ảnh hưởng trước khi xóa netoff
    const affectedNetOffs = await this.dataSource.query(
      `SELECT id, invoice_id FROM erp_invoice_voucher_netoff
       WHERE bank_transaction_id = $1 AND (invoice_id = $2 OR id = $2)`,
      [txnId, invoiceIdOrNetOffId],
    );

    const affectedInvoiceIds: string[] = Array.from(
      new Set(
        affectedNetOffs
          .map((r: any) => (r.invoice_id ? String(r.invoice_id) : ''))
          .filter(Boolean),
      ),
    );

    // 2. Xóa bản ghi net-off
    await this.dataSource.query(
      `DELETE FROM erp_invoice_voucher_netoff
       WHERE bank_transaction_id = $1 AND (invoice_id = $2 OR id = $2)`,
      [txnId, invoiceIdOrNetOffId],
    );

    return { message: 'Đã gỡ liên kết hóa đơn thành công' };
  }
}
