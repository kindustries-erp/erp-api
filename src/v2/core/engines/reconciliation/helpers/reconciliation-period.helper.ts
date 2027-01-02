export interface ReconciliationPeriod {
  from: string;
  to: string;
}

/** Hóa đơn, sao kê để chọn: từ 01/10 năm trước tới hết năm của kỳ, vì chứng từ hay về khác tháng. */
export const documentPeriod = ({
  from,
  to,
}: ReconciliationPeriod): ReconciliationPeriod => ({
  from: `${Number(from.slice(0, 4)) - 1}-10-01`,
  to: `${to.slice(0, 4)}-12-31`,
});
