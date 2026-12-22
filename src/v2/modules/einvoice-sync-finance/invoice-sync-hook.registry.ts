import { Injectable, Logger } from '@nestjs/common';
import { Subject } from 'rxjs';

import type { GdtDirection } from '@/v2/core/engines/einvoice-gdt';

import type { EinvoiceSyncProgressEvent } from './services/einvoice-sync-progress.service';

export interface InvoiceSyncHookContext {
  /**
   * `range`: lượt theo khoảng ngày; `detail`: một hóa đơn; `bulk`: tải lại hàng loạt;
   * `xml`: hóa đơn mới tạo từ file XML người dùng nhập.
   */
  trigger: 'range' | 'detail' | 'bulk' | 'xml';
  direction: GdtDirection;
  /** Hóa đơn đã tải chi tiết trong lượt này (đã mirror về V1). */
  invoiceIds: string[];
  dateFrom?: string;
  dateTo?: string;
  progress$: Subject<EinvoiceSyncProgressEvent>;
  /** Id lượt đồng bộ: hook phát dòng tiến độ cùng `runId` để hiện trên terminal của lượt. */
  runId?: string;
}

export type InvoiceSyncHook = (ctx: InvoiceSyncHookContext) => Promise<void>;

export interface InvoiceSyncHookOutcome {
  name: string;
  ok: boolean;
  error?: string;
}

/**
 * Việc chạy sau khi lượt đồng bộ đã commit (sổ phụ tùng VinFast, phân loại AI hóa đơn IN...).
 * Module khác đăng ký lúc khởi động; hook chạy tuần tự theo thứ tự đăng ký.
 * Lỗi của hook chỉ ghi log, không làm hỏng kết quả đồng bộ.
 */
@Injectable()
export class InvoiceSyncHookRegistry {
  private readonly logger = new Logger(InvoiceSyncHookRegistry.name);
  private readonly hooks = new Map<
    string,
    { hook: InvoiceSyncHook; order: number; seq: number }
  >();
  private seq = 0;

  /**
   * `order` nhỏ chạy trước (mặc định 0); cùng `order` thì theo thứ tự đăng ký.
   * Hook chậm (tải PDF gốc qua cổng NCC) đặt `order` lớn để chạy sau cùng.
   */
  register(name: string, hook: InvoiceSyncHook, order = 0): void {
    this.hooks.set(name, { hook, order, seq: this.seq++ });
  }

  names(): string[] {
    return this.ordered().map(([name]) => name);
  }

  private ordered() {
    return [...this.hooks.entries()].sort(
      ([, a], [, b]) => a.order - b.order || a.seq - b.seq,
    );
  }

  async run(ctx: InvoiceSyncHookContext): Promise<InvoiceSyncHookOutcome[]> {
    const outcomes: InvoiceSyncHookOutcome[] = [];
    for (const [name, { hook }] of this.ordered()) {
      try {
        await hook(ctx);
        outcomes.push({ name, ok: true });
      } catch (err) {
        const error = (err as Error)?.message ?? String(err);
        this.logger.error(
          `Hook ${name} lỗi sau đồng bộ hóa đơn (${ctx.trigger}): ${error}`,
        );
        outcomes.push({ name, ok: false, error });
      }
    }
    return outcomes;
  }
}
