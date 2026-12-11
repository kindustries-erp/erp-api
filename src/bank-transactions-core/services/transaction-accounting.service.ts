import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { ErpBankTransaction } from '../entities/erp_bank_transaction.entity';
import { PostBankTransactionDto } from '../dto/post-bank-transaction.dto';
import { AccountingCoreService } from '../../accounting-core/services/accounting-core.service';
import { splitEvenly } from '../../common/utils/money-split.util';
import { UpdateBankTransactionDto } from '../dto/update-bank-transaction.dto';
import { CreateBankTransactionDto } from '../dto/create-bank-transaction.dto';
import { normalizeBranchColumns } from '../../common/utils/branch-ids.util';
import { BusinessPartnersCoreService } from '@/v2/core/business-partners-core';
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

  /** Danh sách chi nhánh của giao dịch; dữ liệu cũ chỉ có branchId thì coi là 1 phần tử; rỗng = không chi nhánh. */
  private resolveBranchIds(txn: ErpBankTransaction): string[] {
    if (txn.branchIds?.length) return txn.branchIds;
    return txn.branchId ? [txn.branchId] : [];
  }

  async postTransaction(id: string, dto: PostBankTransactionDto) {
    const txn = await this.transactionRepo.findOne({
      where: { id, isDeleted: false },
      relations: ['bankAccount', 'cashBook'],
    });
    if (!txn) {
      throw new NotFoundException(`Transaction ${id} not found`);
    }

    if (!dto.lines || dto.lines.length === 0) {
      throw new BadRequestException('Vui lòng nhập ít nhất 1 dòng hạch toán.');
    }

    const cleanedLines = dto.lines.map((line) => ({
      accountId: line.accountId,
      debit: Number(line.debit || 0),
      credit: Number(line.credit || 0),
      description: (line.description || '').trim(),
    }));

    for (const line of cleanedLines) {
      if (!line.accountId) {
        throw new BadRequestException('Thiếu tài khoản hạch toán.');
      }
      if (line.debit < 0 || line.credit < 0) {
        throw new BadRequestException('Giá trị Nợ/Có không hợp lệ.');
      }
      if (line.debit > 0 && line.credit > 0) {
        throw new BadRequestException(
          'Một dòng hạch toán không thể đồng thời có cả Nợ và Có.',
        );
      }
      if (line.debit <= 0 && line.credit <= 0) {
        throw new BadRequestException(
          'Mỗi dòng hạch toán phải có ít nhất một giá trị Nợ hoặc Có lớn hơn 0.',
        );
      }
    }

    const totalDebit = cleanedLines.reduce((sum, line) => sum + line.debit, 0);
    const totalCredit = cleanedLines.reduce(
      (sum, line) => sum + line.credit,
      0,
    );

    if (Math.abs(totalDebit - totalCredit) >= 0.01) {
      throw new BadRequestException(
        'Hạch toán không cân bằng: Tổng Nợ phải bằng Tổng Có.',
      );
    }

    const uniqueAccountIds = Array.from(
      new Set(cleanedLines.map((line) => line.accountId).filter(Boolean)),
    );
    const accountRows = await this.dataSource.query(
      `SELECT id FROM erp_chart_of_accounts WHERE id = ANY($1::uuid[]) AND is_deleted = false`,
      [uniqueAccountIds],
    );
    if (accountRows.length !== uniqueAccountIds.length) {
      throw new BadRequestException(
        'Có tài khoản không tồn tại hoặc đã bị xóa. Vui lòng kiểm tra lại.',
      );
    }

    await this.accountingCoreService.deleteJournalEntryBySource(
      txn.id,
      txn.sourceType,
    );

    const postingDate = dto.postingDate
      ? new Date(dto.postingDate)
      : txn.transDate;
    const description =
      dto.description?.trim() ||
      txn.note ||
      txn.description ||
      txn.referenceNumber ||
      '';

    // Bút toán nhập tay cũng chia bình quân theo chi nhánh (cùng quy tắc với bút toán tự động)
    await this.accountingCoreService.createJournalEntriesForBranches({
      branchIds: this.resolveBranchIds(txn),
      date: postingDate,
      documentDate: txn.transDate,
      description,
      subjectName: txn.correspondentName || undefined,
      sourceType: txn.sourceType,
      sourceId: txn.id,
      reference: txn.referenceNumber,
      isReceipt: Number(txn.creditAmount || 0) > 0,
      lines: cleanedLines,
    });

    if (dto.categoryId !== undefined) {
      txn.categoryId = dto.categoryId || null;
    }
    // Không ghi dto.description vào note: đó là ghi chú ERP, chỉ sửa ở updateTransaction
    await this.transactionRepo.save(txn);

    return this.getTransactionPosting(id);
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
    const saved = await this.transactionRepo.save(txn);

    await this.refreshJournalEntriesForBankTransaction(saved.id);

    return saved;
  }

  async refreshJournalEntriesForBankTransaction(txnId: string): Promise<void> {
    const txn = await this.transactionRepo.findOne({
      where: { id: txnId, isDeleted: false },
      relations: ['bankAccount', 'cashBook'],
    });
    if (!txn) return;

    const [apAccountRes, arAccountRes, t0001Res] = await Promise.all([
      this.dataSource.query(
        `SELECT id FROM erp_chart_of_accounts WHERE account_code = $1 AND is_deleted = false LIMIT 1`,
        ['331'],
      ),
      this.dataSource.query(
        `SELECT id FROM erp_chart_of_accounts WHERE account_code = $1 AND is_deleted = false LIMIT 1`,
        ['131'],
      ),
      this.dataSource.query(
        `SELECT id FROM erp_chart_of_accounts WHERE account_code IN ('T0001', '0001') AND is_deleted = false ORDER BY account_code DESC LIMIT 1`,
      ),
    ]);
    const apAccountId = apAccountRes.length > 0 ? apAccountRes[0].id : null;
    const arAccountId = arAccountRes.length > 0 ? arAccountRes[0].id : null;
    let t0001AccountId = t0001Res.length > 0 ? t0001Res[0].id : null;

    if (!t0001AccountId) {
      const fallbackRes = await this.dataSource.query(
        `SELECT id FROM erp_chart_of_accounts WHERE account_code IN ('T000', '000') AND is_deleted = false ORDER BY account_code DESC LIMIT 1`,
      );
      if (fallbackRes.length > 0) t0001AccountId = fallbackRes[0].id;
    }

    let defaultAccountId: string | null = null;
    if (txn.sourceType === 'BANK') {
      defaultAccountId = txn.bankAccount?.accountingAccountId || null;
      if (!defaultAccountId) {
        const res = await this.dataSource.query(
          `SELECT id FROM erp_chart_of_accounts WHERE account_code = $1 AND is_deleted = false LIMIT 1`,
          ['1121'],
        );
        if (res && res.length > 0) defaultAccountId = res[0].id;
      }
    } else if (txn.sourceType === 'CASH') {
      defaultAccountId = txn.cashBook?.accountingAccountId || null;
      if (!defaultAccountId) {
        const res = await this.dataSource.query(
          `SELECT id FROM erp_chart_of_accounts WHERE account_code = $1 AND is_deleted = false LIMIT 1`,
          ['1111'],
        );
        if (res && res.length > 0) defaultAccountId = res[0].id;
      }
    }
    if (!defaultAccountId) return;

    const netOffRows: any[] = await this.dataSource.query(
      `SELECT n.id, n.net_off_amount, i.direction, i.seller_name, i.buyer_name, i.invoice_no, i.serial_no, i.branch_id, i.description as invoice_desc
       FROM erp_invoice_voucher_netoff n
       JOIN erp_invoices i ON i.id = n.invoice_id AND i.is_deleted = false
       WHERE n.bank_transaction_id = $1
       ORDER BY n.created_at ASC`,
      [txnId],
    );

    const totalAmount =
      Number(txn.creditAmount) > 0
        ? Number(txn.creditAmount)
        : Number(txn.debitAmount);
    const isReceipt = Number(txn.creditAmount) > 0;
    const baseDescription = txn.note || txn.description || '';

    type Group = {
      subject: string | null;
      amount: number;
      counterpartAccountId: string | null;
      branchId: string | null;
      description: string;
    };
    const groups: Group[] = [];

    const defaultCounterpart =
      txn.correspondentAccountingAccountId || t0001AccountId;
    // Phần tiền chưa cấn trừ hóa đơn: có đối tượng thì ghi 131 (thu) / 331 (chi), không thì giữ T0001
    const isIncoming = Number(txn.creditAmount) > 0;
    const unallocatedCounterpart =
      txn.correspondentAccountingAccountId ||
      (txn.partnerId
        ? (isIncoming ? arAccountId : apAccountId) || t0001AccountId
        : t0001AccountId);

    if (netOffRows.length === 0) {
      groups.push({
        subject: txn.correspondentName || null,
        amount: totalAmount,
        counterpartAccountId: unallocatedCounterpart,
        branchId: txn.branchId,
        description: baseDescription,
      });
    } else {
      const groupMap = new Map<string, Group>();

      for (const row of netOffRows) {
        const subject: string | null =
          row.direction === 'IN'
            ? row.seller_name || null
            : row.buyer_name || null;

        let counterpartAccountId = defaultCounterpart;
        if (row.direction === 'IN' && apAccountId) {
          counterpartAccountId = apAccountId;
        } else if (row.direction === 'OUT' && arAccountId) {
          counterpartAccountId = arAccountId;
        }

        const branchId = txn.branchId;

        const key = `${subject || ''}_${counterpartAccountId}_${branchId}`;
        if (!groupMap.has(key)) {
          const invoiceRef = row.serial_no
            ? `${row.invoice_no}-${row.serial_no}`
            : row.invoice_no;
          const desc = row.invoice_desc
            ? `${invoiceRef}_${baseDescription} - ${row.invoice_desc}`
            : `${invoiceRef}_${baseDescription}`;
          groupMap.set(key, {
            subject: subject || null,
            amount: 0,
            counterpartAccountId,
            branchId,
            description: desc,
          });
        }
        groupMap.get(key)!.amount += Number(row.net_off_amount);
      }

      const netOffTotal = netOffRows.reduce(
        (sum: number, r: any) => sum + Number(r.net_off_amount),
        0,
      );

      for (const group of groupMap.values()) {
        groups.push(group);
      }

      const remaining = Math.round((totalAmount - netOffTotal) * 100) / 100;
      if (remaining > 0.01) {
        groups.push({
          subject: txn.correspondentName || null,
          amount: remaining,
          counterpartAccountId: unallocatedCounterpart,
          branchId: txn.branchId,
          description: baseDescription,
        });
      }
    }

    // Chia bình quân từng nhóm cho các chi nhánh của giao dịch (phần dư đồng/xu dồn vào các phần đầu)
    const resolvedBranchIds = this.resolveBranchIds(txn);
    const targetBranchIds: (string | null)[] = resolvedBranchIds.length
      ? resolvedBranchIds
      : [null];
    const expandedGroups = groups.flatMap((group) => {
      const parts = splitEvenly(group.amount, targetBranchIds.length, 2);
      return targetBranchIds
        .map((branchId, i) => ({ ...group, branchId, amount: parts[i] }))
        .filter((g) => g.amount !== 0);
    });

    const existingEntries = await this.dataSource.query(
      `SELECT date FROM erp_journal_entries WHERE source_id = $1 AND source_type = $2 AND is_deleted = false LIMIT 1`,
      [txn.id, txn.sourceType],
    );

    // GUARD: Nếu chưa bật live auto-posting và chưa từng có bút toán trước đó, bỏ qua việc tự sinh
    if (
      process.env.ENABLE_LIVE_AUTO_POSTING !== 'true' &&
      existingEntries.length === 0
    ) {
      return;
    }

    const postingDate =
      existingEntries.length > 0 ? existingEntries[0].date : txn.transDate;

    await this.accountingCoreService.deleteJournalEntryBySource(
      txn.id,
      txn.sourceType,
    );

    const baseEntryNo = await this.accountingCoreService.generateEntryNo(
      txn.sourceType === 'BANK' ? 'BANK' : 'CASH',
      txn.transDate,
      txn.branchId,
      isReceipt,
    );

    const validGroups = expandedGroups.filter((g) => g.counterpartAccountId);
    for (let i = 0; i < validGroups.length; i++) {
      const group = validGroups[i];
      const entryNo =
        validGroups.length === 1
          ? baseEntryNo
          : `${baseEntryNo}${String.fromCharCode(97 + i)}`;

      const counterpartAccountId = group.counterpartAccountId as string;
      const debitAccount = isReceipt ? defaultAccountId : counterpartAccountId;
      const creditAccount = isReceipt ? counterpartAccountId : defaultAccountId;

      await this.accountingCoreService.createJournalEntry({
        entryNo,
        branchId: group.branchId,
        date: postingDate,
        documentDate: txn.transDate,
        description: group.description,
        subjectName: group.subject || undefined,
        sourceType: txn.sourceType,
        sourceId: txn.id,
        reference: txn.referenceNumber,
        isReceipt,
        lines: [
          {
            accountId: debitAccount,
            debit: group.amount,
            credit: 0,
            description: group.description,
          },
          {
            accountId: creditAccount,
            debit: 0,
            credit: group.amount,
            description: group.description,
          },
        ],
      });
    }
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

    // Refresh journal entries if needed
    try {
      await this.refreshJournalEntriesForBankTransaction(txnId);
    } catch {
      // Non-blocking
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

    // Refresh journal entries if needed
    try {
      await this.refreshJournalEntriesForBankTransaction(txnId);
    } catch {
      // Non-blocking
    }

    return { message: 'Đã gỡ liên kết hóa đơn thành công' };
  }
}
