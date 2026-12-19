import { Injectable, Logger } from '@nestjs/common';

import type {
  FlowBusEvent,
  FlowBusEventType,
  FlowBusHandler,
} from '../contracts/flow-events.contract';

interface Subscription {
  name: string;
  handler: FlowBusHandler<FlowBusEventType>;
}

/** Gộp sự kiện cùng loại, nhóm chứng từ và người làm; bỏ id trùng và sự kiện không có id. */
function merge(events: FlowBusEvent[]): FlowBusEvent[] {
  const groups = new Map<string, FlowBusEvent>();
  for (const event of events) {
    const key = JSON.stringify([event.type, event.scope, event.actorId]);
    const ids = [...(groups.get(key)?.ids ?? []), ...event.ids];
    groups.set(key, { ...event, ids: [...new Set(ids)] });
  }
  return [...groups.values()].filter((event) => event.ids.length);
}

/**
 * Bus sự kiện nội bộ: module này báo chứng từ đã đổi, module khác tự phản ứng mà hai bên không
 * import nhau. Chạy trong tiến trình, không lưu lại: tiến trình chết giữa chừng thì sự kiện mất,
 * nên người nghe phải có cách dựng lại dữ liệu (vd. nút tạo bút toán).
 * Chỉ gọi `publish` SAU khi transaction đã commit.
 */
@Injectable()
export class FlowEventBus {
  private readonly logger = new Logger(FlowEventBus.name);
  private readonly subscriptions = new Map<FlowBusEventType, Subscription[]>();

  /** Đăng ký trong `onModuleInit`. `name` dùng để ghi log và chặn đăng ký hai lần. */
  subscribe<K extends FlowBusEventType>(
    type: K,
    name: string,
    handler: FlowBusHandler<K>,
  ): void {
    const current = this.subscriptions.get(type) ?? [];
    if (current.some((s) => s.name === name)) {
      throw new Error(`"${name}" đã đăng ký nghe ${type}`);
    }
    // Danh sách lưu theo `type` nên handler luôn nhận đúng loại sự kiện nó đăng ký.
    this.subscriptions.set(type, [
      ...current,
      { name, handler: handler as unknown as Subscription['handler'] },
    ]);
  }

  /**
   * Chờ mọi người nghe chạy xong (lần lượt theo thứ tự đăng ký) để dữ liệu phụ thuộc đã mới khi
   * API trả lời. Người nghe lỗi thì chỉ ghi log, người khác vẫn chạy; hàm này không ném lỗi.
   */
  async publish(events: FlowBusEvent[]): Promise<void> {
    for (const event of merge(events)) {
      for (const { name, handler } of this.subscriptions.get(event.type) ??
        []) {
        try {
          await handler(event);
        } catch (error) {
          this.logger.warn(
            `${name} lỗi khi xử lý ${event.type} ${event.scope} (${event.ids.length} chứng từ): ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        }
      }
    }
  }
}
