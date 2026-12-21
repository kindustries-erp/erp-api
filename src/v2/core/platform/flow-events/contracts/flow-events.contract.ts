/** Nhóm chứng từ mà người nghe quan tâm; thêm nhóm mới khi có người nghe cần. */
export const DOCUMENT_SCOPES = ['CASHFLOW', 'INVOICE', 'STOCK'] as const;
export type DocumentScope = (typeof DOCUMENT_SCOPES)[number];

/** Chứng từ đã thay đổi và đã commit (tạo, sửa, hủy, cấn trừ...). */
export interface DocumentChangedEvent {
  type: 'DOCUMENT_CHANGED';
  scope: DocumentScope;
  ids: string[];
  actorId: string | null;
}

/** Mọi sự kiện chạy trên bus. Thêm loại mới bằng cách nối vào union này. */
export type FlowBusEvent = DocumentChangedEvent;
export type FlowBusEventType = FlowBusEvent['type'];
export type FlowBusEventOf<K extends FlowBusEventType> = Extract<
  FlowBusEvent,
  { type: K }
>;

export type FlowBusHandler<K extends FlowBusEventType> = (
  event: FlowBusEventOf<K>,
) => Promise<void>;
