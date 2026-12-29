import { BadRequestException, ConflictException } from '@nestjs/common';
import { DataSource, DeepPartial, EntityManager, EntityTarget } from 'typeorm';
import { nextDocumentNo } from '@/common/numbering/document-numbering';
import { saveWithTypedNo } from '@/common/numbering/document-no-conflict';
import { ApprovalEventRecorder } from '@/v2/core/engines/approval/approval-event.recorder';
import { runInOptionalTransaction } from '@/v2/core/platform/base/helpers/run-in-optional-transaction.util';
import {
  assertValidExtraData,
  mergeExtraData,
} from '@/v2/core/platform/base/helpers/extra-data.util';
import {
  StockDirection,
  StockInvoiceFlag,
  StockLedgerConfig,
  StockTransactionType,
  StockVoucherAction,
} from '../contracts/inventory-movements-core.contract';
import type { BaseCreateStockVoucherLineDto } from '../dto/base-stock-voucher-line.dto';
import { BaseStockVoucherEntity } from '../entities/base-stock-voucher.entity';
import { BaseStockVoucherLineEntity } from '../entities/lines/base-stock-voucher-line.entity';
import {
  fromCreateLineDto,
  toStockMoveLine,
} from '../helpers/stock-voucher.mapper';
import { StockMovementEngineService } from './stock-movement-engine.service';
import {
  AbstractStockVoucherCommandService,
  StockVoucherActor,
} from './abstract-stock-voucher-command.service';

/** Dữ liệu tạo/sửa chứng từ: phần đầu chứng từ và danh sách dòng (tùy chọn khi sửa). */
export interface StockVoucherDraftInput {
  lines?: BaseCreateStockVoucherLineDto[];
  [field: string]: unknown;
}

export interface StockLineVoucherHeader extends BaseStockVoucherEntity {
  voucherNo: string;
  voucherDate: Date;
  branchId?: string | null;
  /** Kho nhận hoặc kho lấy hàng của cả phiếu; trống thì theo kho mặc định của sổ. */
  warehouseId?: string | null;
  totalAmount?: string | null;
}

/**
 * Nền nghiệp vụ chứng từ kho có dòng (nhập, xuất, điều chỉnh) trên lõi inventory-movements-core.
 * Lõi lo khóa header, chuyển trạng thái và nhật ký; lớp này lo dòng chứng từ và gọi engine tồn trong cùng transaction.
 * Module con chỉ khai báo: entity header, entity dòng, loại giao dịch, cấu hình sổ và chiều của dòng khi tạo.
 */
export abstract class AbstractStockLineVoucherCommandService<
  H extends StockLineVoucherHeader,
  L extends BaseStockVoucherLineEntity & { voucherId: string },
> extends AbstractStockVoucherCommandService<H> {
  protected abstract readonly lineEntity: EntityTarget<L>;
  protected abstract readonly transactionType: StockTransactionType;
  /** Sổ tồn mà chứng từ này ghi vào. */
  protected abstract readonly ledger: StockLedgerConfig;
  /** Tiền tố số phiếu, ví dụ `GSR`. */
  protected abstract readonly voucherPrefix: string;
  /** Chiều của một dòng khi tạo: cố định với nhập (IN) và xuất (OUT), lấy từ đầu vào với điều chỉnh. */
  protected abstract resolveDirection(
    dto: BaseCreateStockVoucherLineDto,
  ): StockDirection;

  constructor(
    dataSource: DataSource,
    events: ApprovalEventRecorder,
    protected readonly engine: StockMovementEngineService,
  ) {
    super(dataSource, events);
  }

  /** Tạo nháp: header và dòng trong một transaction. Không gửi `voucherNo` thì số được cấp có khóa ngay trước khi lưu. */
  override async createDraft(
    actor: StockVoucherActor,
    data: object,
    outer?: EntityManager,
  ): Promise<H> {
    const { lines = [], extraData, ...header } = data as StockVoucherDraftInput;
    this.assertExtraData(extraData, lines as BaseCreateStockVoucherLineDto[]);
    return runInOptionalTransaction(this.dataSource, outer, async (manager) => {
      const entity = manager.create(this.headerEntity, {
        ...header,
        branchId: await this.resolveBranchId(
          manager,
          (header.branchId as string | null | undefined) ?? null,
        ),
        status: this.initialStatus,
        createdBy: actor.id,
        isDeleted: false,
        extraData: (extraData as Record<string, unknown> | undefined) ?? {},
      } as DeepPartial<H>);
      await this.prepareHeader(manager, entity);
      const saved = await this.saveNumbered(
        manager,
        entity,
        (header.voucherNo as string | undefined)?.trim(),
      );
      await this.replaceLines(
        manager,
        saved,
        lines as BaseCreateStockVoucherLineDto[],
      );
      return manager.save(this.headerEntity, saved);
    });
  }

  private async saveNumbered(
    manager: EntityManager,
    entity: H,
    typedNo: string | undefined,
  ): Promise<H> {
    if (typedNo) {
      entity.voucherNo = typedNo;
      return saveWithTypedNo('voucher_no', typedNo, () =>
        manager.save(this.headerEntity, entity),
      );
    }
    entity.voucherNo = await nextDocumentNo<StockLineVoucherHeader>(
      manager,
      this.headerEntity,
      'voucherNo',
      this.voucherPrefix,
      entity.voucherDate,
    );
    return manager.save(this.headerEntity, entity);
  }

  /** Sửa nháp: chỉ khi còn DRAFT. Dòng được thay toàn bộ nếu có gửi lên. */
  async updateDraft(
    id: string,
    data: {
      branchId?: string | null;
      warehouseId?: string | null;
      lines?: BaseCreateStockVoucherLineDto[];
      extraData?: Record<string, unknown>;
    } & object,
    outer?: EntityManager,
  ): Promise<H> {
    const { lines, extraData, ...header } = data as StockVoucherDraftInput;
    this.assertExtraData(extraData, lines);
    return runInOptionalTransaction(this.dataSource, outer, async (manager) => {
      const voucher = await this.lockHeader(manager, id);
      if (voucher.status !== 'DRAFT') {
        throw new ConflictException('Chỉ sửa được chứng từ ở trạng thái nháp');
      }
      Object.assign(voucher, header);
      voucher.branchId = await this.resolveBranchId(
        manager,
        voucher.branchId ?? null,
      );
      await this.prepareHeader(manager, voucher);
      if (extraData !== undefined) {
        voucher.extraData = mergeExtraData(
          voucher.extraData,
          extraData as Record<string, unknown>,
        );
      }
      if (lines !== undefined) {
        await this.replaceLines(manager, voucher, lines);
      }
      return saveWithTypedNo('voucher_no', voucher.voucherNo, () =>
        manager.save(this.headerEntity, voucher),
      );
    });
  }

  /** Xóa mềm: chỉ khi còn DRAFT. Chứng từ đã ghi sổ chỉ được hủy bằng transition, không xóa. */
  async softDelete(id: string, outer?: EntityManager): Promise<void> {
    await runInOptionalTransaction(this.dataSource, outer, async (manager) => {
      const voucher = await this.lockHeader(manager, id);
      if (voucher.status !== 'DRAFT') {
        throw new ConflictException('Chỉ xóa được chứng từ ở trạng thái nháp');
      }
      voucher.isDeleted = true;
      await manager.save(this.headerEntity, voucher);
    });
  }

  /** Ghi sổ: cộng/trừ tồn theo dòng. Hủy: đảo đúng các bút toán đã ghi. */
  protected override async beforeTransition(
    manager: EntityManager,
    header: H,
    action: StockVoucherAction,
    actor: StockVoucherActor,
  ): Promise<void> {
    const ctx = {
      branchId: header.branchId ?? null,
      documentType: this.docType,
      documentId: header.id,
      transactionDate: header.voucherDate,
      createdBy: actor.id,
    };

    if (action === 'cancel') {
      await this.engine.reverse(manager, this.ledger, ctx);
      return;
    }

    // Kho có thể đã ngừng dùng từ lúc lưu nháp.
    await this.prepareHeader(manager, header);
    const lines = (await manager.getRepository(this.lineEntity).find({
      where: { voucherId: header.id } as never,
      order: { lineNo: 'ASC' } as never,
    })) as unknown as L[];
    if (lines.length === 0) {
      throw new BadRequestException('Chứng từ chưa có dòng nào');
    }

    const bucketOrder = await this.issueBucketOrder(manager, header);
    const posted = await this.engine.post(
      manager,
      this.ledger,
      ctx,
      lines.map((line) => {
        const move = {
          ...toStockMoveLine(line, this.transactionType),
          ...(header.warehouseId && { warehouseId: header.warehouseId }),
        };
        return bucketOrder && move.direction === 'OUT'
          ? { ...move, bucketOrder }
          : move;
      }),
    );

    let total = 0;
    lines.forEach((line, index) => {
      // Dòng xuất lưu giá vốn đã tính để hiển thị và để đảo sổ đúng giá.
      if (line.direction === 'OUT') {
        line.unitCost = String(posted[index].appliedUnitCost);
        line.amount = String(posted[index].appliedAmount);
      } else {
        line.amount = String(Number(line.qty) * Number(line.unitCost ?? 0));
      }
      total += Number(line.amount);
    });
    await manager.save(this.lineEntity, lines);
    header.totalAmount = String(total);
  }

  /** Kiểm `extraData` của header và các dòng trước khi ghi. Giá trị sai định dạng bị chặn 400. */
  private assertExtraData(
    header: unknown,
    lines: BaseCreateStockVoucherLineDto[] | undefined,
  ): void {
    if (header !== undefined) {
      assertValidExtraData(header);
    }
    lines?.forEach((l) => {
      if (l.extraData !== undefined) assertValidExtraData(l.extraData);
    });
  }

  /** Thứ tự ngăn lấy hàng của các dòng xuất trong chứng từ này; mặc định theo cấu hình sổ. */
  protected issueBucketOrder(
    _manager: EntityManager,
    _header: H,
  ): Promise<readonly StockInvoiceFlag[] | undefined> {
    return Promise.resolve(undefined);
  }

  /**
   * CUSTOM: chuẩn bị dòng trước khi ghi, trong cùng transaction (ví dụ chuẩn hóa mã hàng theo danh mục).
   * Không đổi số lượng hay giá. Mặc định trả nguyên dòng.
   */
  protected prepareLines(
    _manager: EntityManager,
    lines: BaseCreateStockVoucherLineDto[],
  ): Promise<BaseCreateStockVoucherLineDto[]> {
    return Promise.resolve(lines);
  }

  /** CUSTOM: kiểm hoặc bổ sung phần đầu phiếu trước khi lưu nháp và trước khi ghi sổ (ví dụ kho phải thuộc chi nhánh). */
  protected prepareHeader(_manager: EntityManager, _header: H): Promise<void> {
    return Promise.resolve();
  }

  /** CUSTOM: chi nhánh ghi trên chứng từ khi lưu nháp (ví dụ họ có chi nhánh mặc định). Mặc định giữ nguyên. */
  protected resolveBranchId(
    _manager: EntityManager,
    branchId: string | null,
  ): Promise<string | null> {
    return Promise.resolve(branchId);
  }

  /** Thay toàn bộ dòng của phiếu nháp và cập nhật tổng tiền trên header. */
  private async replaceLines(
    manager: EntityManager,
    voucher: H,
    input: BaseCreateStockVoucherLineDto[],
  ): Promise<void> {
    const lines = await this.prepareLines(manager, input);
    const repo = manager.getRepository(this.lineEntity);
    await repo.delete({ voucherId: voucher.id } as never);

    let total = 0;
    let lineNo = 1;
    for (const dto of lines) {
      const direction = this.resolveDirection(dto);
      if (
        direction === 'IN' &&
        (dto.unitCost === undefined || dto.unitCost === null)
      ) {
        throw new BadRequestException(
          `Dòng nhập ${dto.itemCode} thiếu giá nhập`,
        );
      }
      const row = fromCreateLineDto(dto, lineNo++, direction);
      await repo.save(
        repo.create({
          ...row,
          voucherId: voucher.id,
          extraData: dto.extraData ?? {},
        } as never),
      );
      total += Number(row.amount ?? 0);
    }
    voucher.totalAmount = String(total);
  }
}
