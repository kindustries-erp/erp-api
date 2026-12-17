import {
  adjustRecordedCost,
  getKgaraCommissions,
} from '../utils/kgara-commission.util';
import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, SelectQueryBuilder } from 'typeorm';
import { KgaraCase } from '../entities/kgara_case.entity';
import { KGARA_STATUS_COMPLETED } from '../helpers/kgara-completion-date.helper';
import { GARAGE_DEBT_BASELINE_DATE } from './kgara-customers-debt-query.service';
import { KgaraCaseSettlement } from '../entities/kgara_case_settlement.entity';
import { computeCaseRemaining } from '../helpers/kgara-case-remaining.helper';
import { allocateReceiptsToPayers } from '../helpers/kgara-receipt-payer-allocation.helper';
import { getCaseReceivableDues } from '../helpers/kgara-case-dues.helper';
import { KgaraCaseLinkedInvoice } from '../entities/kgara_case_linked_invoice.entity';
import { KgaraGrossProfit } from '../entities/kgara_gross_profit.entity';
import { ErpInvoice } from '../../erp-invoices-core/entities/erp_invoice.entity';
import {
  getHorizonCaseSqlCondition,
  getHorizonTitle,
} from '../helpers/garage-debts-horizon.helper';
import { buildReceivablesTrendItem } from '../helpers/garage-receivables-classification.helper';
import type {
  MonthlyReceivablesBreakdownResponse,
  MonthlyReceivablesGroupItem,
  MonthlyReceivablesCaseItem,
  MonthlyReceivablesGroupCategorized,
  ReceivablesInvoiceCategory,
  ReceivablesPartnerCategory,
} from '../dto/garage-monthly-receivables-breakdown.dto';
import {
  loadCasePaidExtras,
  paidAdjustmentOf,
} from '../helpers/kgara-case-paid.helper';

@Injectable()
export class GarageMonthlyReceivablesBreakdownService {
  private readonly logger = new Logger(
    GarageMonthlyReceivablesBreakdownService.name,
  );

  constructor(
    @InjectRepository(KgaraCase)
    private readonly caseRepo: Repository<KgaraCase>,
    @InjectRepository(KgaraCaseSettlement)
    private readonly settlementRepo: Repository<KgaraCaseSettlement>,
    @InjectRepository(KgaraCaseLinkedInvoice)
    private readonly linkedInvoiceRepo: Repository<KgaraCaseLinkedInvoice>,
    @InjectRepository(KgaraGrossProfit)
    private readonly grossProfitRepo: Repository<KgaraGrossProfit>,
  ) {}

  private parseMonth(month: string) {
    let y = '';
    let m = '';
    if (month.includes('-')) {
      const parts = month.split('-');
      y = parts[0];
      m = parts[1].padStart(2, '0');
    } else if (month.includes('/')) {
      const parts = month.split('/');
      m = parts[0].padStart(2, '0');
      y = parts[1];
    }
    if (!y || !m || isNaN(Number(y)) || isNaN(Number(m))) {
      const now = new Date();
      y = String(now.getFullYear());
      m = String(now.getMonth() + 1).padStart(2, '0');
    }
    const lastDay = new Date(Number(y), Number(m), 0).getDate();
    return {
      dateFrom: `${y}-${m}-01 00:00:00`,
      dateTo: `${y}-${m}-${String(lastDay).padStart(2, '0')} 23:59:59.999`,
      monthKey: `${y}-${m}`,
      monthLabel: `Tháng ${m}/${y}`,
    };
  }

  private isInsuranceBuyer(name?: string): boolean {
    if (!name) return false;
    const lower = name.toLowerCase();
    return (
      lower.includes('bảo hiểm') ||
      lower.includes('bao hiem') ||
      lower.includes('pvi') ||
      lower.includes('bảo việt') ||
      lower.includes('bao viet') ||
      lower.includes('pti') ||
      lower.includes('pjico') ||
      lower.includes('bic') ||
      lower.includes('mic') ||
      lower.includes('vbi') ||
      lower.includes('bsh') ||
      lower.includes('liberty') ||
      lower.includes('bảo long') ||
      lower.includes('bao long') ||
      lower.includes('aaa') ||
      lower.includes('vietinbank')
    );
  }

  private isEnterprisePartner(
    taxCode?: string | null,
    buyerName?: string | null,
    customerName?: string | null,
  ): boolean {
    if (taxCode && taxCode.trim().length >= 8) return true;
    const name = `${buyerName || ''} ${customerName || ''}`.toLowerCase();
    return (
      name.includes('công ty') ||
      name.includes('cong ty') ||
      name.includes('cty') ||
      name.includes('cổ phần') ||
      name.includes('co phan') ||
      name.includes('cp') ||
      name.includes('tnhh') ||
      name.includes('doanh nghiệp') ||
      name.includes('doanh nghiep') ||
      name.includes('dntn') ||
      name.includes('chi nhánh') ||
      name.includes('chi nhanh') ||
      name.includes('hợp tác xã') ||
      name.includes('hop tac xa') ||
      name.includes('htx') ||
      name.includes('ban quản lý') ||
      name.includes('ban quan ly') ||
      name.includes('tập đoàn') ||
      name.includes('tap doan') ||
      name.includes('viện') ||
      name.includes('trung tâm')
    );
  }

  /**
   * Phạm vi vụ việc của một mốc tuổi nợ: cùng điều kiện với analytics (số trên thẻ)
   * gồm hoàn thành (tình trạng 3), từ mốc đối soát, đúng chi nhánh và đúng khoảng tuổi nợ.
   * `dateTo` đã được chuẩn hóa thành datetime ở nơi gọi.
   */
  private applyHorizonScope(
    qb: SelectQueryBuilder<KgaraCase>,
    horizon: string,
    dateFrom: string,
    dateTo: string,
    branchId?: string,
  ): void {
    const from =
      dateFrom && dateFrom > GARAGE_DEBT_BASELINE_DATE
        ? dateFrom
        : GARAGE_DEBT_BASELINE_DATE;
    qb.andWhere(`c.tinh_trang_dich_vu = ${KGARA_STATUS_COMPLETED}`)
      .andWhere('c.ngay_hoan_thanh_cong_viec >= :horizonFrom', {
        horizonFrom: from,
      })
      .andWhere(getHorizonCaseSqlCondition(horizon, 'c'));
    if (dateTo) {
      qb.andWhere('c.ngay_hoan_thanh_cong_viec <= :horizonTo', {
        horizonTo: dateTo,
      });
    }
    if (branchId) {
      qb.andWhere('c.branch_external_id = :branchId', { branchId });
    }
  }

  async getMonthlyReceivablesBreakdown(
    month?: string,
    branchId?: string,
    horizon?: string,
    customDateFrom?: string,
    customDateTo?: string,
  ): Promise<MonthlyReceivablesBreakdownResponse> {
    let dateFrom = '';
    let dateTo = '';
    let monthKey = '';
    let monthLabel = '';

    if (horizon) {
      monthKey = horizon;
      monthLabel = getHorizonTitle(horizon);
      if (customDateFrom) dateFrom = customDateFrom;
      if (customDateTo) {
        dateTo =
          customDateTo.length === 10
            ? `${customDateTo} 23:59:59.999`
            : customDateTo;
      }
    } else {
      const parsed = this.parseMonth(month || '');
      dateFrom = customDateFrom || parsed.dateFrom;
      dateTo = customDateTo
        ? customDateTo.length === 10
          ? `${customDateTo} 23:59:59.999`
          : customDateTo
        : parsed.dateTo;
      monthKey = parsed.monthKey;
      monthLabel = parsed.monthLabel;
    }

    const emptyCategorized = (): MonthlyReceivablesGroupCategorized => ({
      all: [],
      withInvoice: [],
      pendingInvoice: [],
      noInvoice: [],
      totals: {
        billed: 0,
        paid: 0,
        remaining: 0,
        caseCount: 0,
        partnerCount: 0,
      },
    });

    // 1. Query các vụ việc hoàn thành
    const qb = this.caseRepo
      .createQueryBuilder('c')
      .where('c.kgara_deleted_at IS NULL')
      .andWhere('(c.exclude_from_reports IS NOT TRUE)')
      .andWhere('(c.exclude_from_debt IS NOT TRUE)')
      .andWhere('c.ngay_hoan_thanh_cong_viec IS NOT NULL');

    if (horizon) {
      this.applyHorizonScope(qb, horizon, dateFrom, dateTo, branchId);
    } else {
      qb.andWhere('(c.tinh_trang_dich_vu IS NULL OR c.tinh_trang_dich_vu != 9)')
        .andWhere('c.ngay_hoan_thanh_cong_viec >= :dateFrom', { dateFrom })
        .andWhere('c.ngay_hoan_thanh_cong_viec <= :dateTo', { dateTo });
      if (branchId) {
        qb.andWhere(
          '(c.branch_external_id = :branchId OR c.branch_external_id IS NULL)',
          { branchId },
        );
      }
    }

    const cases = await qb
      .orderBy('c.ngay_hoan_thanh_cong_viec', 'ASC')
      .getMany();

    if (cases.length === 0) {
      return {
        month: monthKey,
        monthLabel,
        horizon,
        trendItem: buildReceivablesTrendItem(monthKey, []),
        summary: {
          totalBilled: 0,
          totalPaid: 0,
          totalRemaining: 0,
          collectionRate: 0,
          caseCount: 0,
          customer: {
            billed: 0,
            paid: 0,
            remaining: 0,
            rate: 0,
            caseCount: 0,
            withInvoiceAmount: 0,
            noInvoiceAmount: 0,
            vatAmount: 0,
            vatWithoutInvoiceAmount: 0,
          },
          insurance: {
            billed: 0,
            paid: 0,
            remaining: 0,
            rate: 0,
            caseCount: 0,
            withInvoiceAmount: 0,
            noInvoiceAmount: 0,
            vatAmount: 0,
            vatWithoutInvoiceAmount: 0,
          },
          warning: {
            hasVatWithoutInvoice: false,
            totalVatWithoutInvoice: 0,
            casesWithVatNoInvoiceCount: 0,
          },
        },
        insuranceCompanies: [],
        customerPartners: [],
        allGroups: [],
        categorized: {
          insurance: emptyCategorized(),
          enterprise: emptyCategorized(),
          individual: emptyCategorized(),
        },
      };
    }

    const caseIds = cases.map((c) => c.id);
    const caseHdIds = cases.map((c) => c.hdPhieuDichVuId).filter(Boolean);
    const caseCodes = cases.map((c) => c.soChungTu).filter(Boolean);

    // 2. Query gross profit để lấy chi_phi thực tế (bảng kgara_cases.chi_phi thường là null)
    const gpCostByCaseId = new Map<string, number>();
    const caseIdByGpId = new Map<string, string>();
    const gpIds: string[] = [];

    const caseIdByHdId = new Map<string, string>();
    const caseIdByCode = new Map<string, string>();
    for (const c of cases) {
      if (c.hdPhieuDichVuId) caseIdByHdId.set(c.hdPhieuDichVuId, c.id);
      if (c.soChungTu) caseIdByCode.set(c.soChungTu, c.id);
    }

    if (caseHdIds.length > 0 || caseCodes.length > 0) {
      const gpQb = this.grossProfitRepo
        .createQueryBuilder('gp')
        .select([
          'gp.id AS "id"',
          'gp.hd_phieu_dich_vu_id AS "hdPhieuDichVuId"',
          'gp.vu_viec_code AS "vuViecCode"',
          'gp.chi_phi AS "chiPhi"',
        ]);

      const orConds: string[] = [];
      const orParams: Record<string, any> = {};
      if (caseHdIds.length > 0) {
        orConds.push('gp.hd_phieu_dich_vu_id IN (:...caseHdIds)');
        orParams.caseHdIds = caseHdIds;
      }
      if (caseCodes.length > 0) {
        orConds.push('gp.vu_viec_code IN (:...caseCodes)');
        orParams.caseCodes = caseCodes;
      }

      const gpRecords = await gpQb
        .where(`(${orConds.join(' OR ')})`, orParams)
        .getRawMany();

      for (const gp of gpRecords) {
        if (gp.id) gpIds.push(gp.id);
        const matchedCaseId =
          (gp.hdPhieuDichVuId && caseIdByHdId.get(gp.hdPhieuDichVuId)) ||
          (gp.vuViecCode && caseIdByCode.get(gp.vuViecCode));
        if (matchedCaseId) {
          gpCostByCaseId.set(matchedCaseId, Number(gp.chiPhi) || 0);
          if (gp.id) caseIdByGpId.set(gp.id, matchedCaseId);
        }
      }
    }

    // 3. Query settlements (Thu tiền RECEIPT & Chi tiền PAYMENT) theo caseId và grossProfitId
    const settlementQb = this.settlementRepo
      .createQueryBuilder('s')
      .select([
        's.case_id AS "caseId"',
        's.gross_profit_id AS "grossProfitId"',
        's.amount AS "amount"',
        's.payer_type AS "payerType"',
        's.settlement_type AS "settlementType"',
      ])
      .where("s.settlement_type IN ('RECEIPT', 'PAYMENT')");

    if (gpIds.length > 0) {
      settlementQb.andWhere(
        '(s.case_id IN (:...caseIds) OR s.gross_profit_id IN (:...gpIds))',
        { caseIds, gpIds },
      );
    } else {
      settlementQb.andWhere('s.case_id IN (:...caseIds)', { caseIds });
    }

    const settlements = await settlementQb.getRawMany();

    const settlementsMap = new Map<
      string,
      {
        kh: number;
        bh: number;
        total: number;
        paidCost: number;
        receipts: { amount: number; payerType: string | null }[];
      }
    >();
    for (const s of settlements) {
      const cId =
        s.caseId ||
        (s.grossProfitId ? caseIdByGpId.get(s.grossProfitId) : null);
      if (!cId) continue;
      const cur = settlementsMap.get(cId) || {
        kh: 0,
        bh: 0,
        total: 0,
        paidCost: 0,
        receipts: [],
      };
      const amt = Number(s.amount) || 0;
      if (s.settlementType === 'PAYMENT') {
        cur.paidCost += amt;
      } else {
        cur.total += amt;
        cur.receipts.push({ amount: amt, payerType: s.payerType ?? null });
        if (s.payerType === 'BH') {
          cur.bh += amt;
        } else {
          cur.kh += amt;
        }
      }
      settlementsMap.set(cId, cur);
    }

    const paidExtras = await loadCasePaidExtras(
      this.settlementRepo.manager,
      caseIds,
    );
    for (const [cId, extras] of paidExtras) {
      const cur = settlementsMap.get(cId) || {
        kh: 0,
        bh: 0,
        total: 0,
        paidCost: 0,
        receipts: [],
      };
      cur.paidCost += paidAdjustmentOf(extras);
      settlementsMap.set(cId, cur);
    }

    // 3. Query linked OUT invoices
    const linkedInvoices = await this.linkedInvoiceRepo
      .createQueryBuilder('l')
      .innerJoin(ErpInvoice, 'i', 'l.invoiceId = i.id')
      .select([
        'l.caseDbId AS "caseId"',
        'i.id AS "invoiceId"',
        'i.invoice_no AS "invoiceNo"',
        'i.serial_no AS "serialNo"',
        'i.buyer_name AS "buyerName"',
        'i.buyer_tax_code AS "buyerTaxCode"',
        'i.total_amount AS "totalAmount"',
        'i.vat_amount AS "vatAmount"',
      ])
      .where('l.caseDbId IN (:...caseIds)', { caseIds })
      .andWhere("l.linkType = 'OUT'")
      .getRawMany();

    const invoicesMap = new Map<
      string,
      Array<{
        invoiceId: string;
        invoiceNo: string;
        serialNo?: string;
        buyerName: string;
        buyerTaxCode: string;
        totalAmount: number;
        vatAmount: number;
      }>
    >();
    for (const inv of linkedInvoices) {
      const list = invoicesMap.get(inv.caseId) || [];
      list.push({
        invoiceId: inv.invoiceId,
        invoiceNo: inv.invoiceNo,
        serialNo: inv.serialNo,
        buyerName: (inv.buyerName || '').trim(),
        buyerTaxCode: (inv.buyerTaxCode || '').trim(),
        totalAmount: Number(inv.totalAmount) || 0,
        vatAmount: Number(inv.vatAmount) || 0,
      });
      invoicesMap.set(inv.caseId, list);
    }

    // 4. Phân rã dữ liệu từng vụ việc
    let totalBilled = 0;
    let totalPaid = 0;
    let totalRemaining = 0;

    let custBilled = 0;
    let custPaid = 0;
    let custRemaining = 0;
    let custWithInv = 0;
    let custNoInv = 0;
    let custVatTotal = 0;
    let custVatNoInv = 0;
    let custCaseCount = 0;

    let insBilled = 0;
    let insPaid = 0;
    let insRemaining = 0;
    let insWithInv = 0;
    let insNoInv = 0;
    let insVatTotal = 0;
    let insVatNoInv = 0;
    let insCaseCount = 0;

    const warnCaseIds = new Set<string>();

    interface RawGroupItem {
      key: string;
      payerType: 'KH' | 'BH';
      partnerCategory: ReceivablesPartnerCategory;
      invoiceCategory: ReceivablesInvoiceCategory;
      title: string;
      subLabel?: string;
      buyerName: string;
      companyName?: string;
      customerName?: string;
      taxCode: string;
      hasInvoice: boolean;
      invoiceNos: Set<string>;
      hasVat: boolean;
      vatAmount: number;
      vatWarning: boolean;
      billed: number;
      paid: number;
      remaining: number;
      cost: number;
      paidCost: number;
      remainingCost: number;
      cases: MonthlyReceivablesCaseItem[];
    }

    const insGroupMap = new Map<string, RawGroupItem>();
    const enterpriseGroupMap = new Map<string, RawGroupItem>();
    const individualGroupMap = new Map<string, RawGroupItem>();

    for (const c of cases) {
      const raw = c.rawData || {};
      const targetRev = Number(c.tienCoThue) || 0;

      // Phải thu KH/BH của phiếu (công thức dùng chung với writer phiếu thu)
      const { dueKH: phaiThuKH, dueBH: phaiThuBH } = getCaseReceivableDues(
        raw,
        targetRev,
      );

      // Thuế VAT từ KGara
      const vatTotal = Number(raw?.TienThue) || 0;
      // Hồ sơ có cả phần BH và phần KH: chi phí chia theo tỷ trọng số tiền để không cộng trùng
      const partTotal = phaiThuBH + phaiThuKH;
      const shareBH = partTotal > 0 ? phaiThuBH / partTotal : 0;
      const shareKH = partTotal > 0 ? phaiThuKH / partTotal : 0;
      const vatKH = Number(raw?.TienThueKH) || (phaiThuBH <= 0 ? vatTotal : 0);
      const vatBH =
        Number(raw?.TienThueBH) ||
        (phaiThuBH > 0 ? Math.max(0, vatTotal - vatKH) : 0);

      // Đã thu (Settlements)
      const setInfo = settlementsMap.get(c.id);
      let daThuKH = 0;
      let daThuBH = 0;
      const hasReceipts = Boolean(setInfo && setInfo.receipts.length > 0);
      if (setInfo && hasReceipts) {
        // Khoản đã gắn payer_type 'BH' giữ nguyên; khoản cũ còn 'KH' mơ hồ thì suy ra theo số tiền
        const alloc = allocateReceiptsToPayers(
          setInfo.receipts,
          phaiThuKH,
          phaiThuBH,
        );
        daThuKH = alloc.kh;
        daThuBH = alloc.bh;
      } else {
        const paidTotal = Number(c.tienDaThanhToan) || 0;
        if (phaiThuBH <= 0) {
          daThuKH = paidTotal;
        } else {
          daThuKH = Math.min(phaiThuKH, paidTotal);
          daThuBH = Math.max(0, paidTotal - daThuKH);
        }
      }

      const conPhaiThuKH = Math.max(0, phaiThuKH - daThuKH);
      const conPhaiThuBH = Math.max(0, phaiThuBH - daThuBH);

      // Tổng theo công thức chung (ròng − đã thu, loại trừ phiếu không tính công nợ).
      // Tách KH/BH bên dưới vẫn theo payer_type như trước.
      const remainingTotal = computeCaseRemaining({
        netRevenue: targetRev,
        storedPaid: c.tienDaThanhToan,
        hasReceipt: hasReceipts,
        receipts: setInfo ? setInfo.kh + setInfo.bh : 0,
        excludeFromDebt: false,
      });
      totalBilled += targetRev;
      totalPaid += remainingTotal.paid;
      totalRemaining += remainingTotal.remaining;

      // Invoices matching
      const invList = invoicesMap.get(c.id) || [];
      let bhInvoice = invList.find((i) => this.isInsuranceBuyer(i.buyerName));
      if (
        !bhInvoice &&
        phaiThuBH > 0 &&
        invList.length === 1 &&
        raw?.XeLamBaoHiem
      ) {
        if (Math.abs(invList[0].totalAmount - phaiThuBH) <= 1000) {
          bhInvoice = invList[0];
        }
      }

      let khInvoice = invList.find(
        (i) => i !== bhInvoice && !this.isInsuranceBuyer(i.buyerName),
      );
      if (!khInvoice && invList.length > 0) {
        khInvoice = invList.find((i) => i !== bhInvoice);
      }

      // ── Xử lý luồng BẢO HIỂM ──
      if (phaiThuBH > 0) {
        insCaseCount++;
        insBilled += phaiThuBH;
        insPaid += daThuBH;
        insRemaining += conPhaiThuBH;
        insVatTotal += vatBH;

        const hasInvoice = Boolean(bhInvoice);
        const vatWarning = vatBH > 0 && !hasInvoice;
        if (hasInvoice) insWithInv += phaiThuBH;
        else insNoInv += phaiThuBH;
        if (vatWarning) {
          insVatNoInv += vatBH;
          warnCaseIds.add(c.id);
        }

        const invoiceCategory: ReceivablesInvoiceCategory = hasInvoice
          ? 'WITH_INVOICE'
          : vatWarning
            ? 'PENDING_INVOICE'
            : 'NO_INVOICE';
        const partnerCategory: ReceivablesPartnerCategory = 'INSURANCE';

        const compName =
          bhInvoice?.buyerName ||
          (vatWarning
            ? 'Bảo hiểm chưa xuất / chưa đính kèm HĐ'
            : 'Bảo hiểm chưa có HĐ');
        const key = bhInvoice?.buyerName
          ? `INS_${invoiceCategory}_${bhInvoice.buyerName}`
          : `INS_${invoiceCategory}__NO_INVOICE__`;

        const existing = insGroupMap.get(key) || {
          key,
          payerType: 'BH',
          partnerCategory,
          invoiceCategory,
          title: compName,
          subLabel: bhInvoice?.buyerTaxCode
            ? `MST: ${bhInvoice.buyerTaxCode}`
            : undefined,
          companyName: compName,
          buyerName: compName,
          customerName: undefined,
          taxCode: bhInvoice?.buyerTaxCode || '',
          hasInvoice,
          invoiceNos: new Set<string>(),
          hasVat: vatBH > 0,
          vatAmount: 0,
          vatWarning: false,
          billed: 0,
          paid: 0,
          remaining: 0,
          cost: 0,
          paidCost: 0,
          remainingCost: 0,
          cases: [],
        };

        const gpCost = gpCostByCaseId.get(c.id);
        const commissions = getKgaraCommissions(c);
        const caseCost =
          adjustRecordedCost(
            Number(gpCost != null && gpCost > 0 ? gpCost : c.chiPhi || 0),
            commissions,
          ) * shareBH;
        const casePaidCost = (setInfo?.paidCost || 0) * shareBH;
        const caseRemainingCost = Math.max(
          0,
          caseCost - commissions.general * shareBH - casePaidCost,
        );

        if (bhInvoice?.invoiceNo) existing.invoiceNos.add(bhInvoice.invoiceNo);
        if (vatWarning) existing.vatWarning = true;
        if (vatBH > 0) existing.hasVat = true;
        existing.vatAmount += vatBH;
        existing.billed += phaiThuBH;
        existing.paid += daThuBH;
        existing.remaining += conPhaiThuBH;
        existing.cost += caseCost;
        existing.paidCost += casePaidCost;
        existing.remainingCost += caseRemainingCost;
        existing.cases.push({
          id: c.id,
          soChungTu: c.soChungTu || '',
          bienSoXe: c.bienSoXe || '',
          khachHangName: c.khachHangName || '',
          khachHangCode: c.khachHangCode,
          amount: phaiThuBH,
          paid: daThuBH,
          remaining: conPhaiThuBH,
          cost: caseCost,
          paidCost: casePaidCost,
          remainingCost: caseRemainingCost,
          vatAmount: vatBH,
          invoiceNo: bhInvoice?.invoiceNo,
          invoiceId: bhInvoice?.invoiceId,
          buyerName: bhInvoice?.buyerName,
          vatWarning,
          ngayHoanThanh: c.ngayHoanThanhCongViec,
        });

        insGroupMap.set(key, existing);
      }

      // ── Xử lý luồng KHÁCH HÀNG ──
      if (phaiThuKH > 0) {
        custCaseCount++;
        custBilled += phaiThuKH;
        custPaid += daThuKH;
        custRemaining += conPhaiThuKH;
        custVatTotal += vatKH;

        const hasInvoice = Boolean(khInvoice);
        const vatWarning = vatKH > 0 && !hasInvoice;
        if (hasInvoice) custWithInv += phaiThuKH;
        else custNoInv += phaiThuKH;
        if (vatWarning) {
          custVatNoInv += vatKH;
          warnCaseIds.add(c.id);
        }

        const invoiceCategory: ReceivablesInvoiceCategory = hasInvoice
          ? 'WITH_INVOICE'
          : vatWarning
            ? 'PENDING_INVOICE'
            : 'NO_INVOICE';

        const isEnterprise = this.isEnterprisePartner(
          khInvoice?.buyerTaxCode,
          khInvoice?.buyerName,
          c.khachHangName,
        );
        const partnerCategory: ReceivablesPartnerCategory = isEnterprise
          ? 'ENTERPRISE'
          : 'INDIVIDUAL';

        const buyerTitle =
          khInvoice?.buyerName ||
          c.khachHangName ||
          (vatWarning
            ? 'Khách hàng chưa xuất / chưa đính kèm HĐ'
            : 'Khách hàng chưa có HĐ');

        const subLabel = isEnterprise
          ? khInvoice?.buyerTaxCode
            ? `MST: ${khInvoice.buyerTaxCode}`
            : c.khachHangName && c.khachHangName !== buyerTitle
              ? c.khachHangName
              : undefined
          : c.khachHangCode
            ? `Mã KH: ${c.khachHangCode}`
            : undefined;

        const key = `${partnerCategory}_${invoiceCategory}_${khInvoice?.buyerTaxCode || khInvoice?.buyerName || c.khachHangName || 'UNKNOWN'}`;
        const targetMap = isEnterprise
          ? enterpriseGroupMap
          : individualGroupMap;

        const existing = targetMap.get(key) || {
          key,
          payerType: 'KH',
          partnerCategory,
          invoiceCategory,
          title: buyerTitle,
          subLabel,
          customerName: c.khachHangName || 'Khách lẻ',
          buyerName: buyerTitle,
          companyName: isEnterprise ? buyerTitle : undefined,
          taxCode: khInvoice?.buyerTaxCode || '',
          hasInvoice,
          invoiceNos: new Set<string>(),
          hasVat: vatKH > 0,
          vatAmount: 0,
          vatWarning: false,
          billed: 0,
          paid: 0,
          remaining: 0,
          cost: 0,
          paidCost: 0,
          remainingCost: 0,
          cases: [],
        };

        const gpCost = gpCostByCaseId.get(c.id);
        const commissions = getKgaraCommissions(c);
        const caseCost =
          adjustRecordedCost(
            Number(gpCost != null && gpCost > 0 ? gpCost : c.chiPhi || 0),
            commissions,
          ) * shareKH;
        const casePaidCost = (setInfo?.paidCost || 0) * shareKH;
        const caseRemainingCost = Math.max(
          0,
          caseCost - commissions.general * shareKH - casePaidCost,
        );

        if (khInvoice?.invoiceNo) existing.invoiceNos.add(khInvoice.invoiceNo);
        if (vatWarning) existing.vatWarning = true;
        if (vatKH > 0) existing.hasVat = true;
        existing.vatAmount += vatKH;
        existing.billed += phaiThuKH;
        existing.paid += daThuKH;
        existing.remaining += conPhaiThuKH;
        existing.cost += caseCost;
        existing.paidCost += casePaidCost;
        existing.remainingCost += caseRemainingCost;
        existing.cases.push({
          id: c.id,
          soChungTu: c.soChungTu || '',
          bienSoXe: c.bienSoXe || '',
          khachHangName: c.khachHangName || '',
          khachHangCode: c.khachHangCode,
          amount: phaiThuKH,
          paid: daThuKH,
          remaining: conPhaiThuKH,
          cost: caseCost,
          paidCost: casePaidCost,
          remainingCost: caseRemainingCost,
          vatAmount: vatKH,
          invoiceNo: khInvoice?.invoiceNo,
          invoiceId: khInvoice?.invoiceId,
          buyerName: khInvoice?.buyerName,
          vatWarning,
          ngayHoanThanh: c.ngayHoanThanhCongViec,
        });

        targetMap.set(key, existing);
      }
    }

    // 5. Chuẩn hóa groups sang Array và tính toán categorized
    const buildCategorizedGroup = (
      map: Map<string, RawGroupItem>,
    ): MonthlyReceivablesGroupCategorized => {
      const items: MonthlyReceivablesGroupItem[] = Array.from(map.values()).map(
        (item) => {
          const rate =
            item.billed > 0
              ? Math.min(100, Math.round((item.paid / item.billed) * 1000) / 10)
              : 0;
          const shareRate =
            totalBilled > 0
              ? Math.round((item.billed / totalBilled) * 1000) / 10
              : 0;
          return {
            key: item.key,
            payerType: item.payerType,
            partnerCategory: item.partnerCategory,
            invoiceCategory: item.invoiceCategory,
            title: item.title,
            subLabel: item.subLabel,
            buyerName: item.buyerName,
            companyName: item.companyName,
            customerName: item.customerName,
            taxCode: item.taxCode || null,
            hasInvoice: item.hasInvoice,
            invoiceNos: Array.from(item.invoiceNos),
            hasVat: item.hasVat,
            vatAmount: item.vatAmount,
            vatWarning: item.vatWarning,
            caseCount: item.cases.length,
            billed: item.billed,
            paid: item.paid,
            remaining: item.remaining,
            cost: item.cost,
            paidCost: item.paidCost,
            remainingCost: item.remainingCost,
            rate,
            shareRate,
            cases: item.cases,
          };
        },
      );

      const all = items.sort((a, b) => b.billed - a.billed);
      const withInvoice = all.filter(
        (i) => i.invoiceCategory === 'WITH_INVOICE',
      );
      const pendingInvoice = all.filter(
        (i) => i.invoiceCategory === 'PENDING_INVOICE',
      );
      const noInvoice = all.filter((i) => i.invoiceCategory === 'NO_INVOICE');

      const totals = all.reduce(
        (acc, cur) => ({
          billed: acc.billed + cur.billed,
          paid: acc.paid + cur.paid,
          remaining: acc.remaining + cur.remaining,
          cost: acc.cost + (cur.cost || 0),
          paidCost: acc.paidCost + (cur.paidCost || 0),
          remainingCost: acc.remainingCost + (cur.remainingCost || 0),
          caseCount: acc.caseCount + cur.caseCount,
          partnerCount: acc.partnerCount + 1,
        }),
        {
          billed: 0,
          paid: 0,
          remaining: 0,
          cost: 0,
          paidCost: 0,
          remainingCost: 0,
          caseCount: 0,
          partnerCount: 0,
        },
      );

      return {
        all,
        withInvoice,
        pendingInvoice,
        noInvoice,
        totals,
      };
    };

    const insuranceCategorized = buildCategorizedGroup(insGroupMap);
    const enterpriseCategorized = buildCategorizedGroup(enterpriseGroupMap);
    const individualCategorized = buildCategorizedGroup(individualGroupMap);

    const insuranceCompanies = insuranceCategorized.all;
    const customerPartners = [
      ...enterpriseCategorized.all,
      ...individualCategorized.all,
    ].sort((a, b) => b.billed - a.billed);

    const allGroups = [...insuranceCompanies, ...customerPartners].sort(
      (a, b) => b.billed - a.billed,
    );

    const collectionRate =
      totalBilled > 0
        ? Math.min(100, Math.round((totalPaid / totalBilled) * 1000) / 10)
        : 0;
    const custRate =
      custBilled > 0
        ? Math.min(100, Math.round((custPaid / custBilled) * 1000) / 10)
        : 0;
    const insRate =
      insBilled > 0
        ? Math.min(100, Math.round((insPaid / insBilled) * 1000) / 10)
        : 0;

    const totalVatWithoutInvoice = custVatNoInv + insVatNoInv;

    const caseHasInvoiceMap = new Map<string, boolean>();
    const paidCostByCaseId = new Map<string, number>();
    for (const [cId, list] of invoicesMap.entries()) {
      if (list.length > 0) caseHasInvoiceMap.set(cId, true);
    }
    for (const [cId, s] of settlementsMap.entries()) {
      if (s.paidCost > 0) paidCostByCaseId.set(cId, s.paidCost);
    }

    const receiptsByCaseId = new Map<string, number>();
    for (const [cId, s] of settlementsMap.entries()) {
      // Có khoản thu RECEIPT là tính "có settlement", kể cả tổng bằng 0 (khớp CASE_PAID_SQL)
      if (s.receipts.length > 0) receiptsByCaseId.set(cId, s.total);
    }
    const trendItem = buildReceivablesTrendItem(
      monthKey,
      cases,
      gpCostByCaseId,
      caseHasInvoiceMap,
      paidCostByCaseId,
      receiptsByCaseId,
    );

    return {
      month: monthKey,
      monthLabel,
      horizon,
      trendItem,
      summary: {
        totalBilled,
        totalPaid,
        totalRemaining,
        collectionRate,
        caseCount: cases.length,
        customer: {
          billed: custBilled,
          paid: custPaid,
          remaining: custRemaining,
          rate: custRate,
          caseCount: custCaseCount,
          withInvoiceAmount: custWithInv,
          noInvoiceAmount: custNoInv,
          vatAmount: custVatTotal,
          vatWithoutInvoiceAmount: custVatNoInv,
        },
        insurance: {
          billed: insBilled,
          paid: insPaid,
          remaining: insRemaining,
          rate: insRate,
          caseCount: insCaseCount,
          withInvoiceAmount: insWithInv,
          noInvoiceAmount: insNoInv,
          vatAmount: insVatTotal,
          vatWithoutInvoiceAmount: insVatNoInv,
        },
        warning: {
          hasVatWithoutInvoice: totalVatWithoutInvoice > 0,
          totalVatWithoutInvoice,
          casesWithVatNoInvoiceCount: warnCaseIds.size,
        },
      },
      insuranceCompanies,
      customerPartners,
      allGroups,
      categorized: {
        insurance: insuranceCategorized,
        enterprise: enterpriseCategorized,
        individual: individualCategorized,
      },
    };
  }
}
