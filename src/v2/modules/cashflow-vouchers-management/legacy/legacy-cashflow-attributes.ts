/**
 * Ranh giới V1: danh mục Phân loại / Mục đích dòng tiền đang nằm ở `bank-transactions-core`.
 * V2 chỉ đọc qua file này để khi tắt V1 chỉ cần chuyển hằng số về đây.
 */
export {
  CASHFLOW_CLASSIFICATIONS,
  CASHFLOW_PURPOSES,
  isPurposeAllowed,
  type CashflowClassification,
  type CashflowPurpose,
} from '@/bank-transactions-core/constants/cashflow-attributes.constants';
