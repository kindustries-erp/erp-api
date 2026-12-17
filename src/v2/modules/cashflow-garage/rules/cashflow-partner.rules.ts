/**
 * Chỉ phiếu THU được lấy tên khách của phiếu dịch vụ khi để trống đối tác. Phiếu CHI trả cho nhà cung
 * cấp, nhân viên... nên không bao giờ suy từ khách hàng.
 */
export function defaultGaragePartnerName(
  voucherType: string | null | undefined,
  customerName: string | null | undefined,
): string | undefined {
  return voucherType === 'RECEIPT' ? customerName || undefined : undefined;
}
