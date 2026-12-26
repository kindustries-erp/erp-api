/** Tài sản cố định (khấu hao) và công cụ dụng cụ (phân bổ). */
export const ASSET_CLASSES = ['FIXED_ASSET', 'TOOL'] as const;
export type AssetClass = (typeof ASSET_CLASSES)[number];

export const ASSET_STATUSES = ['DRAFT', 'IN_USE', 'DISPOSED'] as const;
export type AssetStatus = (typeof ASSET_STATUSES)[number];

export const ASSET_SOURCES = ['PURCHASE', 'OPENING'] as const;
export type AssetSource = (typeof ASSET_SOURCES)[number];

export const MOVEMENT_TYPES = [
  'TRANSFER',
  'ADJUST',
  'DISPOSAL',
  'LOSS',
] as const;
export type MovementType = (typeof MOVEMENT_TYPES)[number];

export const COUNT_RESULTS = ['FOUND', 'DAMAGED', 'MISSING'] as const;
export type CountResult = (typeof COUNT_RESULTS)[number];

export const ASSET_EVENT_TYPES = [
  'CREATED',
  'IN_USE',
  'BACK_TO_DRAFT',
  'HOLDER_CHANGED',
  'ALLOCATION_CHANGED',
  'TRANSFER',
  'ADJUST',
  'DISPOSAL',
  'LOSS',
  'MOVEMENT_CANCELLED',
] as const;
export type AssetEventType = (typeof ASSET_EVENT_TYPES)[number];

/** Kỳ khấu hao đầu tiên hệ thống tính. Số trước kỳ này nằm ở số đầu kỳ. */
export const FIRST_PERIOD = '2027-01-01';

/** Ngày của số đầu kỳ: ngày cuối trước kỳ đầu tiên. */
export const OPENING_DATE = '2026-12-31';

/** CCDC phân bổ tối đa 36 tháng. */
export const TOOL_MAX_MONTHS = 36;

export const ASSET_CODE_PREFIX: Record<AssetClass, string> = {
  FIXED_ASSET: 'TSCD',
  TOOL: 'CCDC',
};
