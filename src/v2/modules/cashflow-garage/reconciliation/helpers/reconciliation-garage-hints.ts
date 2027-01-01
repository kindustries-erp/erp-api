/** Gợi ý cách sửa cho từng lỗi hoặc cảnh báo khi đối soát PDV, hiện trong drawer xem trước. */
export const RECONCILIATION_GARAGE_HINTS = {
  managementDuplicate:
    'Mỗi phiếu chỉ gắn một Mã sao kê; giữ một dòng, xóa mã ở dòng còn lại',
  management:
    'Kiểm tra mã trên Sổ dòng tiền, hoặc để trống ô Mã sao kê rồi gắn sao kê sau',
  invoiceNotFound:
    'Nhập hoặc đồng bộ hóa đơn vào Hóa đơn V2 rồi làm mới số liệu',
  invoiceAmbiguous: 'Điền MST người bán để chọn đúng hóa đơn',
  invoiceDirection: 'Chiều chỉ nhận "Ra" (bán) hoặc "Vào" (mua)',
  invoiceMissingKey: 'Điền đủ Ký hiệu và Số HĐ như trên hóa đơn',
  invoiceSellerTax: 'Hóa đơn vào cần MST người bán',
  lockedColumn:
    'Thêm phiếu bằng dòng trống dưới PDV, đừng chép hoặc sửa ô khóa của dòng phiếu cũ',
  caseCode: 'Điền đúng Mã PDV có trong kỳ đang đối soát',
  caseCancelled: 'PDV đã hủy hoặc xóa, bỏ dòng này',
  caseRow: 'Ghi phiếu vào dòng ngay dưới dòng PDV, dòng PDV chỉ để xem',
  voucherCode: 'Để trống ô Mã phiếu ở dòng mới; mã do hệ thống cấp',
  rule: 'Sửa Loại, Phương thức hoặc Nội dung theo danh sách chọn',
  workParty:
    'Chọn đúng Hạng mục và chép Đối tượng từ một hàng có sẵn của phiếu dịch vụ',
  workLocked:
    'Giữ nguyên Mã PDV, Hạng mục, Đối tượng của hàng có sẵn; cần khoản khác thì điền ở hàng trống',
  workNewVoucher:
    'Điền đủ Ngày, Số tiền, Phương thức (phiếu mới) và để trống Mã thu chi',
  workStatement:
    'Sao kê gắn vào phiếu thu chi: điền phiếu mới ở cùng hàng, hoặc điền ở hàng đã có Mã thu chi',
  workOver:
    'Kiểm tra lại số tiền; vẫn muốn ghi dư thì tự chọn dòng này khi áp dụng',
  workDebt: 'Khoản nợ đã đổi sau khi lấy số liệu, hãy làm mới số liệu',
  workInvoice:
    'Chọn mã trong sheet HĐ đầu ra (hạng mục thu) hoặc HĐ đầu vào (hạng mục chi)',
  workInvoiceFull:
    'Kiểm tra lại số tiền hóa đơn, hoặc gỡ phần đã cấn trên phiếu dịch vụ trước',
  mismatch:
    'Phiếu có sẵn sửa trên màn hình phiếu; trang đối soát chỉ thêm phiếu mới và gắn, đổi, gỡ chứng từ',
  conflict:
    'PDV đã có thay đổi thu chi sau khi lấy số liệu: làm mới số liệu để tránh tạo trùng',
} as const;

/** Phiếu mới của PDV đã có thay đổi thu chi sau khi lấy số liệu: dễ tạo trùng. */
export const RECONCILIATION_GARAGE_CONFLICT_WARNING =
  'PDV đã có thay đổi thu chi sau khi lấy số liệu';

/** Câu cảnh báo khi phiếu mới vẫn tạo được nhưng không gắn dòng tiền. */
export const reconciliationGarageUnlinkedWarning = (reason: string) =>
  `${reason}. Phiếu sẽ tạo mà không gắn sao kê`;
