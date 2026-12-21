/**
 * Mã `actionType` audit của đối chiếu. Giá trị đã lưu trong log nên không đổi:
 * sao kê dùng tiền tố `NETOFF_` (`NETOFF_RECONCILIATION_APPLY`), garage không tiền tố
 * (`RECONCILIATION_APPLY`).
 */
export function reconciliationAudit(prefix = '') {
  const code = (action: string) => `${prefix}RECONCILIATION_${action}`;
  return {
    EXPORT: code('EXPORT'),
    PREVIEW: code('PREVIEW'),
    APPLY: code('APPLY'),
    REVERT: code('REVERT'),
    DISCARD: code('DISCARD'),
  } as const;
}
