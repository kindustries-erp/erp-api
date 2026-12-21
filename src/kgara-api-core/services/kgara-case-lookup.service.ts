import {
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { notifyCaseProjector } from '../hub/case-projector.port';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import { KgaraCase } from '../entities/kgara_case.entity';
import { KgaraCaseService } from '../entities/kgara_case_service.entity';
import { KgaraCaseSettlement } from '../entities/kgara_case_settlement.entity';
import { KgaraGrossProfit } from '../entities/kgara_gross_profit.entity';
import { KgaraClientService } from '../kgara-client.service';
import { isKgaraApiEnabled } from '../helpers/kgara-availability.helper';
import { KgaraAccountKey } from '../enums/kgara-account.enum';
import { extractNetPayableAmount } from '../utils/kgara-parser.util';
import { EntityCustomFieldsHelper } from '../../module-config/helpers/entity-custom-fields.helper';
import { KgaraCostEnricherHelper } from '../helpers/kgara-cost-enricher.helper';
import { KgaraCaseFinancialParserHelper } from '../helpers/kgara-case-financial-parser.helper';
import { presentGrossProfitMoney } from '../helpers/kgara-case-money.presenter';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Tài khoản KGara của phiếu (mặc định MAIN) để gọi chi tiết đúng tài khoản. */
const toKgaraAccountKey = (value?: string | null): KgaraAccountKey =>
  String(value ?? '').toUpperCase() === String(KgaraAccountKey.OJ)
    ? KgaraAccountKey.OJ
    : KgaraAccountKey.MAIN;

@Injectable()
export class KgaraCaseLookupService {
  private readonly logger = new Logger(KgaraCaseLookupService.name);

  constructor(
    @InjectRepository(KgaraCase)
    private readonly caseRepo: Repository<KgaraCase>,
    @InjectRepository(KgaraCaseService)
    private readonly caseServiceRepo: Repository<KgaraCaseService>,
    @InjectRepository(KgaraCaseSettlement)
    private readonly settlementRepo: Repository<KgaraCaseSettlement>,
    @InjectRepository(KgaraGrossProfit)
    private readonly grossProfitRepo: Repository<KgaraGrossProfit>,
    private readonly client: KgaraClientService,
    private readonly dataSource: DataSource,
    @Optional()
    private readonly moduleRef?: ModuleRef,
  ) {}

  /**
   * Tra cứu chi tiết vụ việc theo Mã chứng từ (soChungTu), UUID nội bộ (id), hoặc ID KGara (hdPhieuDichVuId)
   */
  async findCaseByCodeOrId(codeOrId: string): Promise<KgaraCase> {
    const isUuid = UUID_REGEX.test(codeOrId);
    const whereConditions = isUuid
      ? [
          { id: codeOrId },
          { soChungTu: codeOrId },
          { hdPhieuDichVuId: codeOrId },
        ]
      : [{ soChungTu: codeOrId }, { hdPhieuDichVuId: codeOrId }];

    const caseData = await this.caseRepo.findOne({
      where: whereConditions,
      relations: ['category'],
    });

    if (!caseData) {
      throw new NotFoundException(`Case with code ${codeOrId} not found`);
    }

    // KGara đã ngừng: phiếu chưa tải chi tiết vẫn mở bằng dữ liệu đang có.
    if (
      isKgaraApiEnabled(caseData.accountKey) &&
      !caseData.rawData?.ListPhieuDichVuChiTiet &&
      !caseData.rawData?.HoaDonChiTiet
    ) {
      const freshData = await this.client.getCaseDetail(
        caseData.hdPhieuDichVuId,
        caseData.branchExternalId!,
        toKgaraAccountKey(caseData.accountKey),
      );
      if (freshData) {
        const payload = freshData.data || freshData;
        caseData.rawData = { ...caseData.rawData, ...payload };
        const netPayable = extractNetPayableAmount(payload);
        if (netPayable > 0) {
          caseData.tienCoThue = netPayable;
          const settlements = await this.settlementRepo.find({
            where: { caseId: caseData.id },
          });
          const totalReceipts = settlements
            .filter((s) => s.settlementType === 'RECEIPT')
            .reduce((sum, s) => sum + Number(s.amount || 0), 0);
          caseData.tienDaThanhToan = totalReceipts;
          caseData.tienConPhaiThanhToan = Math.max(
            0,
            netPayable - totalReceipts,
          );
        }
        await this.caseRepo.save(caseData);
      }
    }

    await EntityCustomFieldsHelper.enrichOne(
      this.dataSource,
      'GARAGE_CASE',
      caseData,
    );

    await this.enrichCostForCase(caseData);

    if (caseData.rawData) {
      caseData.rawData.financialSummary =
        KgaraCaseFinancialParserHelper.parseFinancialSummary(caseData.rawData);
    }

    return caseData;
  }

  /**
   * Tra cứu chi tiết vụ việc theo externalId (hdPhieuDichVuId hoặc UUID). Chỉ đọc DB;
   * phiếu chưa có thì 404 (phiếu mới vào qua đồng bộ, không gọi KGara theo chi nhánh ở đây).
   */
  async findCaseByExternalId(externalId: string): Promise<KgaraCase> {
    const isUuid = UUID_REGEX.test(externalId);
    const whereConditions = isUuid
      ? [{ id: externalId }, { hdPhieuDichVuId: externalId }]
      : [{ hdPhieuDichVuId: externalId }, { soChungTu: externalId }];

    const caseData = await this.caseRepo.findOne({
      where: whereConditions,
      relations: ['category'],
    });
    if (!caseData) {
      throw new NotFoundException(
        `Case with externalId ${externalId} not found`,
      );
    }
    await EntityCustomFieldsHelper.enrichOne(
      this.dataSource,
      'GARAGE_CASE',
      caseData,
    );
    await this.enrichCostForCase(caseData);
    return caseData;
  }

  /**
   * Tra cứu nhanh Lãi gộp theo Mã chứng từ (vuViecCode / soChungTu) hoặc UUID nội bộ (id)
   */
  async findGrossProfitByCodeOrId(codeOrId: string): Promise<any> {
    const isUuid = UUID_REGEX.test(codeOrId);
    let grossProfit: KgaraGrossProfit | null = null;
    let targetCase: KgaraCase | null = null;

    if (isUuid) {
      targetCase = await this.caseRepo.findOne({
        where: [
          { id: codeOrId },
          { soChungTu: codeOrId },
          { hdPhieuDichVuId: codeOrId },
        ],
      });
      if (targetCase) {
        const gpConditions: Array<{
          vuViecCode?: string;
          hdPhieuDichVuId?: string;
        }> = [];
        if (targetCase.soChungTu) {
          gpConditions.push({ vuViecCode: targetCase.soChungTu });
        }
        if (targetCase.hdPhieuDichVuId) {
          gpConditions.push({ hdPhieuDichVuId: targetCase.hdPhieuDichVuId });
        }
        if (gpConditions.length > 0) {
          grossProfit = await this.grossProfitRepo.findOne({
            where: gpConditions,
          });
        }
      }
    } else {
      grossProfit = await this.grossProfitRepo.findOne({
        where: { vuViecCode: codeOrId },
      });
      if (!grossProfit) {
        targetCase = await this.caseRepo.findOne({
          where: { soChungTu: codeOrId },
        });
      }
    }

    if (!grossProfit) {
      if (targetCase) {
        const rev = Number(
          targetCase.doanhThu ?? targetCase.rawData?.DoanhThu ?? 0,
        );
        const cost = Number(
          targetCase.chiPhi ?? targetCase.rawData?.ChiPhi ?? 0,
        );
        const profit = Number(
          targetCase.loiNhuan ?? targetCase.rawData?.LoiNhuan ?? rev - cost,
        );
        const margin = rev > 0 ? Number(((profit / rev) * 100).toFixed(1)) : 0;
        const view = {
          id: null,
          DoanhThu: rev,
          ChiPhi: cost,
          LoiNhuan: profit,
          BienLoiNhuan: margin,
          VuViecCode: targetCase.soChungTu || codeOrId,
          VuViecName: null,
          VuViecID: targetCase.hdPhieuDichVuId,
          costBreakdown: {
            warehousePartsCost: 0,
            outsourceCost: 0,
            commissionCost: 0,
            discountCost: 0,
            otherCost: 0,
            totalCost: cost,
          },
          ...(targetCase.rawData as object),
        };
        return presentGrossProfitMoney(view, targetCase);
      }
      return {
        id: null,
        DoanhThu: 0,
        ChiPhi: 0,
        LoiNhuan: 0,
        BienLoiNhuan: 0,
        VuViecCode: codeOrId,
        VuViecName: null,
        VuViecID: null,
        costBreakdown: {
          warehousePartsCost: 0,
          outsourceCost: 0,
          commissionCost: 0,
          discountCost: 0,
          otherCost: 0,
          totalCost: 0,
        },
      };
    }

    const rev = Number(grossProfit.doanhThu) || 0;
    const cost = Number(grossProfit.chiPhi) || 0;
    const profit = Number(grossProfit.loiNhuan) || rev - cost;
    const journalItems = (grossProfit.rawData as any)?.journal_items || [];
    const costBreakdown =
      KgaraCaseFinancialParserHelper.parseJournalCostBreakdown(journalItems);

    // Chiết khấu (TK 521) là giảm trừ doanh thu: biên tính trên doanh thu thuần.
    // ChiPhi/LoiNhuan giữ số thô của KGara (ChiPhi thô đã gồm 521).
    const netRevenue = rev - costBreakdown.discountCost;
    const margin =
      netRevenue > 0 ? Number(((profit / netRevenue) * 100).toFixed(1)) : 0;

    targetCase ??= await this.findCaseOfGrossProfit(grossProfit);

    const view = {
      id: grossProfit.id,
      createdAt: grossProfit.createdAt,
      updatedAt: grossProfit.updatedAt,
      DoanhThu: rev,
      ChiPhi: cost,
      LoiNhuan: profit,
      VuViecCode: grossProfit.vuViecCode,
      VuViecName: grossProfit.vuViecName,
      TenKhachHang: grossProfit.tenKhachHang,
      VuViecID: grossProfit.hdPhieuDichVuId,
      ...(grossProfit.rawData as object),
      // Đặt sau rawData để payload KGara không ghi đè số đã tính lại (doanh thu thuần, biên, cơ cấu chi phí).
      DoanhThuThuan: netRevenue,
      BienLoiNhuan: margin,
      costBreakdown,
    };
    return presentGrossProfitMoney(view, targetCase);
  }

  private findCaseOfGrossProfit(
    grossProfit: KgaraGrossProfit,
  ): Promise<KgaraCase | null> {
    const where = [
      ...(grossProfit.hdPhieuDichVuId
        ? [{ hdPhieuDichVuId: grossProfit.hdPhieuDichVuId }]
        : []),
      ...(grossProfit.vuViecCode
        ? [{ soChungTu: grossProfit.vuViecCode }]
        : []),
    ];
    return where.length
      ? this.caseRepo.findOne({ where })
      : Promise.resolve(null);
  }

  /**
   * Tự động làm giàu đơn giá vốn & tổng vốn cho các dòng phụ tùng từ Sổ nhật ký chi phí (TK 1541)
   */
  /**
   * Làm giàu giá vốn từng dòng từ journal TK 1541.
   * - Mặc định bỏ qua phiếu đã làm giàu, trừ khi tổng TK 1541 trong journal đã lưu khác
   *   costBreakdown.warehousePartsCost (xuất kho hạch toán sau lần làm giàu trước).
   * - `force`: luôn làm lại. `skipRemote`: chỉ dùng journal đã lưu, không gọi KGara.
   * - `notifyProjector` (mặc định true): chiếu lại sang V2 sau khi ghi.
   * Trả true nếu đã ghi giá vốn mới.
   */
  /** Giá vốn đổi thì chiếu lại vụ việc v2; cổng chiếu dựng luôn sổ nợ (dòng phải trả lấy giá vốn). */
  private async projectToV2(caseId: string): Promise<void> {
    await notifyCaseProjector(this.moduleRef, this.logger, caseId);
  }

  async enrichCostForCase(
    caseData: KgaraCase,
    opts: {
      force?: boolean;
      skipRemote?: boolean;
      notifyProjector?: boolean;
    } = {},
  ): Promise<boolean> {
    const rawLines =
      caseData.rawData?.ListPhieuDichVuChiTiet ||
      caseData.rawData?.PhieuDichVuChiTiet;
    if (!rawLines || !Array.isArray(rawLines) || rawLines.length === 0) {
      return false;
    }

    const alreadyEnriched = !!(
      caseData.rawData?.costEnriched && caseData.rawData?.costBreakdown
    );

    try {
      const gpConditions: Array<{
        vuViecCode?: string;
        hdPhieuDichVuId?: string;
      }> = [];
      if (caseData.soChungTu) {
        gpConditions.push({ vuViecCode: caseData.soChungTu });
      }
      if (caseData.hdPhieuDichVuId) {
        gpConditions.push({ hdPhieuDichVuId: caseData.hdPhieuDichVuId });
      }

      const grossProfit =
        gpConditions.length > 0
          ? await this.grossProfitRepo.findOne({ where: gpConditions })
          : null;

      let journalItems = grossProfit?.rawData?.journal_items;

      if (alreadyEnriched && !opts.force) {
        if (!Array.isArray(journalItems)) return false;
        const journalCost =
          KgaraCostEnricherHelper.sumWarehouseCost(journalItems);
        const lastCost = Number(
          caseData.rawData.costBreakdown?.warehousePartsCost ?? 0,
        );
        if (journalCost === lastCost) {
          // Giá vốn V1 đã đúng; vẫn chiếu lại V2 khi caller yêu cầu rõ (sync), vì V2 có thể chưa từng được chiếu.
          if (opts.notifyProjector === true) {
            await this.projectToV2(caseData.id);
          }
          return false;
        }
      }

      if (
        !journalItems &&
        !opts.skipRemote &&
        isKgaraApiEnabled(caseData.accountKey) &&
        caseData.branchExternalId
      ) {
        let fromStr = grossProfit?.reportFrom
          ? String(grossProfit.reportFrom).slice(0, 10)
          : null;
        let toStr = grossProfit?.reportTo
          ? String(grossProfit.reportTo).slice(0, 10)
          : null;

        if (!fromStr || !toStr) {
          const date = caseData.ngayPhatSinh
            ? new Date(caseData.ngayPhatSinh)
            : new Date();
          const y = date.getFullYear();
          const m = String(date.getMonth() + 1).padStart(2, '0');
          fromStr = `${y}-${m}-01`;
          const lastDay = new Date(y, date.getMonth() + 1, 0).getDate();
          toStr = `${y}-${m}-${String(lastDay).padStart(2, '0')}`;
        }

        const vuViecID =
          grossProfit?.rawData?.VuViecID || caseData.hdPhieuDichVuId;

        const journalRes = await this.client.getGrossProfitJournal(
          caseData.branchExternalId,
          fromStr,
          toStr,
          vuViecID,
          toKgaraAccountKey(caseData.accountKey),
        );

        const vuViecs = journalRes?.results?.VuViecs || [];
        const matchedVuViec =
          vuViecs.find(
            (v: any) =>
              v.VuViecCode === caseData.soChungTu ||
              v.VuViecID === vuViecID ||
              v.VuViecID === caseData.hdPhieuDichVuId,
          ) || vuViecs[0];

        if (matchedVuViec?.Items) {
          journalItems = matchedVuViec.Items;
          if (grossProfit) {
            grossProfit.rawData = {
              ...(grossProfit.rawData || {}),
              journal_items: journalItems,
            };
            await this.grossProfitRepo.save(grossProfit);
          }
        }
      }

      if (!journalItems || !Array.isArray(journalItems)) return false;

      const detailIdOf = (line: any) =>
        line.HdPhieuDichVuChiTietID || line.HdPhieuDichVuChiTietId || line.Id;
      // Dòng lần trước được gán giá vốn xuất kho: nếu lần này không khớp thì phải ghi về 0
      const previouslyIssued = new Set(
        rawLines
          .filter(
            (l: any) =>
              String(l.CostAllocationType ?? l.costAllocationType ?? '') ===
              'WAREHOUSE_ISSUE',
          )
          .map(detailIdOf)
          .filter(Boolean),
      );
      const enriched = KgaraCostEnricherHelper.enrichCaseLines(
        rawLines,
        journalItems,
      );
      caseData.rawData.ListPhieuDichVuChiTiet = enriched.lines;
      caseData.rawData.costBreakdown = enriched.costBreakdown;
      caseData.rawData.costEnriched = true;

      await this.caseRepo.save(caseData);

      for (const line of enriched.lines) {
        const detailId = detailIdOf(line);
        if (
          detailId &&
          (line.GiaVonPhuTung > 0 || previouslyIssued.has(detailId))
        ) {
          await this.caseServiceRepo.update(
            { hdPhieuDichVuChiTietId: detailId },
            { giaVonPhuTung: line.GiaVonPhuTung },
          );
        }
      }

      if (opts.notifyProjector !== false) {
        await this.projectToV2(caseData.id);
      }
      return true;
    } catch (err: any) {
      this.logger.warn(
        `enrichCostForCase failed for ${caseData.soChungTu || caseData.id}: ${err?.message || err}`,
      );
      return false;
    }
  }

  /**
   * Cập nhật giá vốn thủ công cho các dòng phụ tùng trên ERP
   */
  async updateCaseLinesCost(
    caseIdOrCode: string,
    linesCost: Array<{ detailId: string; giaVonPhuTung: number }>,
  ): Promise<KgaraCase> {
    const caseData = await this.findCaseByCodeOrId(caseIdOrCode);
    const rawLines =
      caseData.rawData?.ListPhieuDichVuChiTiet ||
      caseData.rawData?.PhieuDichVuChiTiet ||
      [];

    for (const item of linesCost) {
      const targetLine = rawLines.find(
        (l: any) =>
          (l.HdPhieuDichVuChiTietID || l.HdPhieuDichVuChiTietId || l.Id) ===
          item.detailId,
      );
      if (targetLine) {
        const unitCost = Number(item.giaVonPhuTung || 0);
        targetLine.GiaVonPhuTung = unitCost;
        targetLine.giaVonPhuTung = unitCost;
        const qty = Math.max(1, Number(targetLine.SoLuongHoaDon || 1));
        targetLine.TongVon = unitCost * qty;
        targetLine.tongVon = targetLine.TongVon;
        targetLine.CostAllocationType = 'MANUAL_ERP';
        targetLine.costAllocationType = 'MANUAL_ERP';

        await this.caseServiceRepo.update(
          { hdPhieuDichVuChiTietId: item.detailId },
          { giaVonPhuTung: unitCost },
        );
      }
    }

    caseData.rawData.ListPhieuDichVuChiTiet = rawLines;
    caseData.rawData.costEnriched = true;
    await this.caseRepo.save(caseData);
    await this.projectToV2(caseData.id);
    return caseData;
  }
}
