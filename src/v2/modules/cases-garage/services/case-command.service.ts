import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { DataSource, EntityManager, IsNull } from 'typeorm';
import { branchWhere } from '@/v2/core/platform/branches';
import { resolveGarageBranch } from '@/v2/modules/branches-management/helpers/garage-branch.helper';
import {
  assertOjClassificationEdit,
  findOjCategoryId,
  isOjAccount,
} from '../helpers/case-oj-classification.helper';
import { GarageCustomerResolverService } from '@/v2/modules/customers-garage/services/garage-customer-resolver.service';
import { assertValidExtraData } from '@/v2/core/platform/base/helpers/extra-data.util';
import { runInOptionalTransaction } from '@/v2/core/platform/base/helpers/run-in-optional-transaction.util';
import type { CreateCaseDto, UpdateCaseDto } from '../dto/case-write.dto';
import { CaseGarage } from '../entities/case-garage.entity';
import {
  CaseOrigin,
  CaseStatus,
  DEFAULT_CASE_ACCOUNT_KEY,
} from '../entities/case-garage.enums';
import { assertHeaderPatchAllowed } from '../helpers/case-origin.guard';
import {
  isOjCaseInput,
  nextGarageCaseCode,
} from '../helpers/garage-case-code.helper';
import { normalizeCompletionNote } from '../helpers/case-erp-field.helper';
import { markOverrides } from '../helpers/case-override.helper';
import { CASE_OVERRIDABLE_KEYS } from '../helpers/case-override.keys';
import { syncStageOnStatusChange } from '../helpers/case-progress-stage.closer';
import { canTransition, statusToKgaraCode } from '../helpers/kgara-status.map';
import { resolveCaseCustomer } from '../helpers/case-customer.sync';
import { mergeNativeQuote } from '../helpers/case-native-quote.helper';
import { syncCaseStockIssue } from '../helpers/case-stock-issue.notify';
import {
  assertNativeQuoteEditable,
  syncNativeCaseDebt,
} from '../helpers/native-case-debt.notify';
import {
  isQuoteMoneyChange,
  recomputeSyncedCaseTotals,
} from '../helpers/synced-case-totals.helper';
import { refreshCaseDebts } from '../ports/case-debts-refresher.port';
import { assertInvoiceLinesMatched } from '../helpers/case-invoice-lines.helper';
import { loadInvoiceLinesSummary } from '../helpers/case-invoice-lines.store';
import { CaseLineWriter } from './case-line-writer.service';
import { CaseProjectorService } from './case-projector.service';

const DATE_KEYS = [
  'issuedAt',
  'receivedAt',
  'startedAt',
  'expectedCompletionAt',
  'completedAt',
  'deliveredAt',
];

/** Chuyển chuỗi ngày ISO của DTO thành Date; bỏ `services` và `quote` (xử lý riêng). */
function headerFields(dto: Record<string, unknown>): Partial<CaseGarage> {
  const { services: _s, quote: _q, ...rest } = dto;
  for (const k of DATE_KEYS) {
    if (typeof rest[k] === 'string') rest[k] = new Date(rest[k] as string);
  }
  return rest as Partial<CaseGarage>;
}

function rethrowUnique(e: unknown): never {
  if ((e as { code?: string })?.code === '23505') {
    throw new ConflictException('Số chứng từ đã tồn tại.');
  }
  throw e;
}

/**
 * Ghi header vụ việc v2. `branchId` là chi nhánh ERP đang chọn (không bắt buộc): có thì chỉ thao tác trên
 * vụ việc của chi nhánh đó, không có thì mọi chi nhánh. Không dùng UUID KGara (GR/GN dùng chung UUID).
 */
@Injectable()
export class CaseCommandService {
  private readonly logger = new Logger(CaseCommandService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly lines: CaseLineWriter,
    private readonly projector: CaseProjectorService,
    private readonly customers: GarageCustomerResolverService,
    private readonly moduleRef?: ModuleRef,
  ) {}

  /**
   * Gọi sau mọi lệnh ghi làm đổi status: doanh thu, chi phí, lãi, còn thu phụ thuộc status.
   * Phiếu đồng bộ tính từ nguồn KGara, phiếu nhập tay tính từ dòng.
   */
  async refreshAmounts(
    m: EntityManager,
    current: Pick<CaseGarage, 'id' | 'origin'>,
  ): Promise<void> {
    if (current.origin === CaseOrigin.KGARA_SYNC) {
      await this.projector.recomputeAmounts(m, current.id);
    } else {
      await this.lines.recompute(m, current.id);
    }
  }

  /** Tìm vụ việc đang hoạt động; có chọn chi nhánh thì khác chi nhánh coi như không tồn tại. */
  async findOwned(
    manager: EntityManager,
    branchId: string | undefined,
    id: string,
    lock = false,
  ): Promise<CaseGarage> {
    const found = await manager.findOne(CaseGarage, {
      where: {
        id,
        ...branchWhere(branchId),
        isDeleted: false,
        externalDeletedAt: IsNull(),
      },
      ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    });
    if (!found) throw new NotFoundException('Không tìm thấy vụ việc.');
    return found;
  }

  /**
   * Tạo phiếu NATIVE. Mặc định bắt đầu ở Báo giá; Tiến độ xưởng ("thêm xe mới") truyền `INTAKE`
   * để giữ luồng tiếp nhận rồi mới chuyển trạng thái.
   * `branchId` là chi nhánh ghi trên phiếu do form chọn, trống thì chi nhánh mặc định của garage;
   * KHÔNG phải chi nhánh đang chọn để lọc trên thanh trên cùng.
   */
  async create(
    branchId: string | undefined,
    dto: CreateCaseDto,
    actorId: string,
    outer?: EntityManager,
    initialStatus: CaseStatus = CaseStatus.QUOTED,
  ): Promise<CaseGarage> {
    if (dto.extraData !== undefined) assertValidExtraData(dto.extraData);
    return runInOptionalTransaction(this.dataSource, outer, async (m) => {
      const branch = await resolveGarageBranch(m, branchId);
      // Mã chuẩn KGara: GR-PDVYYMM-XXXX (xe ngoài OJ: OJ-PDVYYMM-XXXX), nhân bản cũng lấy số kế tiếp.
      const caseCode =
        dto.caseCode?.trim() ||
        (await nextGarageCaseCode(m, await isOjCaseInput(m, dto)));
      const customer = await resolveCaseCustomer(
        m,
        this.customers,
        dto,
        null,
        actorId,
      );
      const fields = headerFields(dto as unknown as Record<string, unknown>);
      const header = m.create(CaseGarage, {
        ...fields,
        ...customer?.fields,
        // Ngày phiếu (Ngày BG) mặc định lúc tạo như KGara: không có thì phiếu mới bị xếp cuối danh sách
        // khi sắp theo ngày phiếu (NULLS LAST) và không lọc được theo khoảng ngày.
        issuedAt: fields.issuedAt ?? new Date(),
        caseCode,
        branchId: branch.branchId,
        branchExternalId: null,
        accountKey: DEFAULT_CASE_ACCOUNT_KEY,
        origin: CaseOrigin.NATIVE,
        status: initialStatus,
        kgaraStatusCode: statusToKgaraCode(initialStatus),
        // Phiếu mới tự lên bảng Tiến độ xưởng; trạng thái hai bên là cùng cột `status`.
        workshopTrackedAt: new Date(),
        workshopTrackedBy: actorId || null,
        createdBy: actorId || null,
        extraData: dto.extraData ?? {},
        quoteDetail: mergeNativeQuote(null, dto.quote),
      });
      try {
        const saved = await m.save(CaseGarage, header);
        if (dto.services?.length) {
          await this.lines.replaceAll(
            m,
            saved,
            dto.services,
            Boolean(dto.quote),
          );
        } else if (dto.quote) {
          // Không có dòng vẫn phải điền số tự tính của báo giá.
          await this.lines.recompute(m, saved.id, true);
        }
        return await this.reload(m, saved.id);
      } catch (e) {
        return rethrowUnique(e);
      }
    });
  }

  async update(
    branchId: string | undefined,
    id: string,
    dto: UpdateCaseDto,
    outer?: EntityManager,
  ): Promise<CaseGarage> {
    if (dto.extraData !== undefined) assertValidExtraData(dto.extraData);
    const saved = await runInOptionalTransaction(
      this.dataSource,
      outer,
      async (m) => {
        const current = await this.findOwned(m, branchId, id, true);
        const patch = dto as unknown as Record<string, unknown>;
        assertHeaderPatchAllowed(current.origin, patch);
        if (isOjAccount(current.accountKey)) {
          assertOjClassificationEdit(
            current.accountKey,
            patch,
            await findOjCategoryId(m),
          );
        }
        const customer = await resolveCaseCustomer(
          m,
          this.customers,
          dto,
          current,
        );
        const fields = { ...headerFields(patch), ...customer?.fields };
        if (dto.services !== undefined || dto.quote !== undefined)
          await assertNativeQuoteEditable(this.moduleRef, m, current);
        try {
          if (current.origin === CaseOrigin.KGARA_SYNC) {
            if (dto.quote !== undefined)
              fields.quoteDetail = mergeNativeQuote(
                current.quoteDetail,
                dto.quote,
              );
            // Sửa đè ở v2: ghi cột hiệu lực + `overrides`, không ghi ngược `kgara_*`.
            const overrides = markOverrides(
              fields as Record<string, unknown>,
              current.sourceSnapshot,
              current.overrides,
              CASE_OVERRIDABLE_KEYS,
            );
            await m.update(CaseGarage, { id }, {
              ...fields,
              overrides,
            } as never);
            // Chiết khấu, bảo hiểm, chế tài... đổi: tổng, thuế và phần chia BH/khách tính lại từ dòng.
            if (isQuoteMoneyChange(dto.quote)) {
              await recomputeSyncedCaseTotals(m, id, {
                keepCost: true,
                previousGeneral: Number(
                  current.quoteDetail?.generalCommissionAmount ?? 0,
                ),
              });
              await this.refreshAmounts(m, current);
            }
          } else {
            if (dto.quote !== undefined)
              fields.quoteDetail = mergeNativeQuote(
                current.quoteDetail,
                dto.quote,
              );
            await m.update(CaseGarage, { id }, fields as never);
            if (dto.services !== undefined) {
              await this.lines.replaceAll(
                m,
                current,
                dto.services,
                dto.quote !== undefined,
              );
            } else if (
              dto.quote !== undefined ||
              'customerPhone' in fields ||
              'completedAt' in fields
            ) {
              // Báo giá, SĐT hoặc ngày hoàn thành (mức VAT mặc định theo ngày) đổi: tính lại số tự tính và cột báo giá (sai luật thì 400, rollback).
              await this.lines.recompute(m, id, dto.quote !== undefined);
            }
          }
        } catch (e) {
          rethrowUnique(e);
        }
        // Phiếu tiếp nhận đã nối RO này nhận cùng khách; đang gắn khách khác thì 400.
        if (customer) await this.customers.linkCase(m, id, customer.customer);
        if (current.status === CaseStatus.COMPLETED)
          await syncNativeCaseDebt(this.moduleRef, m, current);
        // Dòng phụ tùng đổi: phiếu xuất kho khớp lại theo dòng mới.
        if (dto.services !== undefined)
          await syncCaseStockIssue(this.moduleRef, m, id);
        return this.reload(m, id);
      },
    );
    // Có transaction ngoài thì người gọi tự gọi sau khi commit.
    if (!outer && isQuoteMoneyChange(dto.quote))
      await this.refreshSyncedDebts(saved);
    return saved;
  }

  /** Phiếu KGara đã Hoàn thành vừa đổi tiền: dựng lại sổ nợ. Chỉ gọi SAU khi commit. */
  async refreshSyncedDebts(
    saved: Pick<CaseGarage, 'id' | 'origin' | 'status'>,
  ): Promise<void> {
    if (saved.origin !== CaseOrigin.KGARA_SYNC) return;
    if (saved.status !== CaseStatus.COMPLETED) return;
    await refreshCaseDebts(this.moduleRef, this.logger, saved.id);
  }

  async updateStatus(
    branchId: string | undefined,
    id: string,
    status: CaseStatus,
    actorId = '',
    outer?: EntityManager,
    completionNote?: string | null,
  ): Promise<CaseGarage> {
    return runInOptionalTransaction(this.dataSource, outer, async (m) => {
      const current = await this.findOwned(m, branchId, id, true);
      if (!canTransition(current.status, status, current.origin)) {
        throw new BadRequestException(
          `Không chuyển được trạng thái ${current.status} → ${status}.`,
        );
      }
      // Xe ERP rời Hoàn thành thì bỏ mốc xong cũ; xe KGara giữ giá trị nguồn (mapper chỉ dùng khi đang Hoàn thành).
      const completed =
        status === CaseStatus.COMPLETED
          ? { completedAt: new Date() }
          : current.origin !== CaseOrigin.KGARA_SYNC && current.completedAt
            ? { completedAt: null }
            : {};
      // Ghi chú sửa chữa là field chỉ V2 có: ghi thẳng ở mọi nguồn phiếu, chỉ khi chuyển sang Hoàn thành.
      if (status === CaseStatus.COMPLETED && completionNote !== undefined) {
        await m.update(CaseGarage, { id }, {
          completionNote: normalizeCompletionNote(completionNote),
        } as never);
      }
      if (current.origin === CaseOrigin.KGARA_SYNC) {
        // Trạng thái KGara giữ ở snapshot; v2 đổi trạng thái hiệu lực và đánh dấu override.
        const overrides = markOverrides(
          { status, ...completed },
          current.sourceSnapshot,
          current.overrides,
          CASE_OVERRIDABLE_KEYS,
        );
        await m.update(CaseGarage, { id }, {
          status,
          ...completed,
          overrides,
        } as never);
      } else {
        await m.update(CaseGarage, { id }, {
          status,
          kgaraStatusCode: statusToKgaraCode(status),
          ...completed,
        } as never);
      }
      await this.refreshAmounts(m, current);
      // Bật xuất hóa đơn riêng: chỉ Hoàn thành khi dòng hóa đơn khớp tổng phiếu (tổng đọc sau khi tính lại).
      if (status === CaseStatus.COMPLETED && current.separateInvoiceLines) {
        const fresh = await m.findOneOrFail(CaseGarage, { where: { id } });
        assertInvoiceLinesMatched(
          await loadInvoiceLinesSummary(m, fresh),
          'Chưa hoàn thành được phiếu. ',
        );
      }
      // Status nhỏ thuộc status cũ: đóng công đoạn đang mở, bỏ mã không còn hợp lệ.
      await syncStageOnStatusChange(m, current, status, actorId);
      if ([current.status, status].includes(CaseStatus.COMPLETED))
        await syncNativeCaseDebt(this.moduleRef, m, current, actorId);
      // Vào Đang sửa thì trừ kho, hủy phiếu thì hoàn kho (tắt khi chưa đặt ngày bật).
      await syncCaseStockIssue(this.moduleRef, m, id, actorId);
      return this.reload(m, id);
    });
  }

  async softDelete(branchId: string | undefined, id: string): Promise<void> {
    await this.dataSource.transaction(async (m) => {
      const current = await this.findOwned(m, branchId, id, true);
      await m.update(CaseGarage, { id }, { isDeleted: true } as never);
      await syncNativeCaseDebt(this.moduleRef, m, current);
      await syncCaseStockIssue(this.moduleRef, m, id);
    });
  }

  reload(m: EntityManager, id: string): Promise<CaseGarage> {
    return m.findOneOrFail(CaseGarage, {
      where: { id },
      relations: ['services'],
    });
  }
}
