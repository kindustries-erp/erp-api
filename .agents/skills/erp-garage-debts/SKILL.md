---
name: erp-garage-debts
description: Rule nghiệp vụ công nợ, thu chi, hóa đơn và sao kê của phiếu dịch vụ garage (GR-PDV...). Đọc khi kiểm tra "sao còn công nợ", thu dư, chiết khấu, hoa hồng, gắn sao kê, cấn trừ hóa đơn, hoặc sửa dữ liệu thu chi garage.
---

# Công nợ garage

Skill này giữ rule nghiệp vụ. Đối soát theo tháng và xuất trang HTML: skill `erp-garage-debt-reconciliation`. Cách code chạy: `modules/debts-flow-garage`, `modules/debts-garage`, `modules/cases-garage`, `modules/garage-cashflow`.

## 1. Phân loại phiếu dịch vụ trước khi làm

| Loại | Thu chi garage | Gắn hóa đơn | Cấn trừ sao kê |
|---|---|---|---|
| Có xuất hóa đơn | Có. Thu KH, thu BH, hoặc cả hai | Có | Có |
| Không xuất hóa đơn | Chỉ ghi nhận thu chi | Không | Không |

- Xác định "có hóa đơn": `cases_garage.source_snapshot.quoteDetail.hasVatInvoice`, đối chiếu `erp_invoices.settlement_order` VÀ `kgara_case_linked_invoice` (`caseDbId`, `invoiceId`); thiếu một nguồn là sót hóa đơn. Hai nguồn lệch nhau thì hỏi kế toán, không tự chọn.
- Phiếu không xuất hóa đơn: thấy dòng sao kê trùng số tiền cũng không gắn.

## 2. Bên trả

- Xác định theo người chuyển tiền, không theo chữ "bảo hiểm" trong nội dung (khách trả mức khấu trừ thường ghi "thanh toan xe bao hiem").
- Nợ sai do ghi nhầm bên trả: sửa dữ liệu, không đổi cách phân bổ.

### Trừ vào khoản nào (KINDU-6519)

- Người lập phiếu tick khoản nào thì trừ đúng khoản đó: phiếu thu là Khách hàng, Bảo hiểm; phiếu chi là vật tư kho, từng NCC, hoa hồng. Không tick (phiếu cũ, phiếu đối chiếu file, modal trong phiếu dịch vụ) thì hệ thống tự chia.
- File Excel "Đối soát thu chi & hóa đơn" (KINDU-6942): mỗi hàng là một khoản, phiếu mới điền ở hàng nào thì trừ đúng khoản của hàng đó. Chi tiết: `modules/garage-cashflow` mục "Đối soát thu chi và hóa đơn".
- Trả quá số còn nợ thì vẫn ghi vào khoản đó, phần dư là Thu dư hoặc Chi dư; không chuyển sang Khác. Hoa hồng không được chi quá.
- Còn phải thu và Thu dư của phiếu dịch vụ tính riêng khách, bảo hiểm rồi cộng: tiền dư của bên này không trừ vào nợ của bên kia (KINDU-6550).
- Tiền không trừ nợ nhưng thuộc một phiếu dịch vụ: ghi ở "Khác của phiếu này" kèm lý do. Phiếu chi thì phần này vào Giá vốn của kỳ, phiếu thu chỉ ghi nhận tiền.
- Tiền không thuộc phiếu dịch vụ nào: ghi ở ô Khác chung kèm lý do, không trừ nợ, không tự ghi chi phí.
- Hoa hồng lập phiếu riêng, không chung phiếu với NCC.

## 3. Chiết khấu

- Số phải thu đã là số sau chiết khấu. Không ghi chiết khấu thành phiếu thu.
- Chiết khấu (TK521) giảm doanh thu, không phải chi phí. Không ghi thành phiếu chi.
- Dấu hiệu sai: thu dư (hoặc chi vượt phải trả) đúng bằng `quoteDetail.discountAmount`. Kiểm cả hai phía.

## 4. Hoa hồng

- Phiếu chi hoa hồng không cấn vào công nợ phải thu, không sinh settlement thu.
- `6.1` môi giới, `6.2` giám định viên, `6.3` HH chung, `12` chi ngoài: bắt buộc gắn phiếu dịch vụ.
- `6.1`, `6.2` trừ vào dòng phải trả hoa hồng; không có dòng riêng thì vào dòng NCC. `6.3`, `12` không trừ dòng nào.
- HH chung (`quoteDetail.generalCommissionAmount`), dò 7 phiếu hoàn thành từ 07/2026 (2026-12-08): cả 7 có hóa đơn và tổng hóa đơn = số phải thu, tức HH chung nằm trong số đã xuất, không bị trừ ra.
  - Chỉ `GR-PDV2610-0004` có hóa đơn riêng đúng bằng HH chung. Không được mặc định có hóa đơn riêng như vậy.
  - HH chung đang tạm đứng ngoài phải trả và chưa chia cho KH/BH, chờ kế toán. Không tự quyết.
  - Từ 2026-12-31 (KINDU-6928) khoản này là "Nội bộ thanh toán": phiếu có `quote_detail.internalPaymentApplied` thì đã trừ vào phần khách trả, công nợ khách lấy thẳng `customer_receivable_amount`, không trừ thêm. Phiếu chưa có cờ thì theo các dòng trên.

### Tiền công (chốt 2026-12-29)

- Chỉ công **gia công ngoài** (thuê thợ sơn, thợ tháo lắp, gia công mâm, bọc ghế…) mới có giá vốn, khoản phải trả và phiếu chi.
- Công thường do nhân viên công ty làm: không ghi thanh toán, không tạo khoản phải trả, giá vốn dòng công bằng 0. Lương không ghi vào phiếu dịch vụ.
- Thấy dòng công không có giá vốn, không có phiếu chi: đúng, không báo thiếu. Thấy phiếu chi hoặc khoản phải trả cho công thường: hỏi lại.

### Chi phí của phiếu không xuất hóa đơn (chốt 2026-12-30)

- Phiếu dịch vụ không xuất hóa đơn thì chi phí của phiếu (phụ tùng, gia công ngoài, hoa hồng) cũng không có hóa đơn đầu vào. Không báo thiếu, không đi tìm và không cấn hóa đơn đầu vào cho các khoản này.
- Hóa đơn mua của VinFast không thuộc garage: bỏ qua khi tìm hoặc cấn hóa đơn đầu vào cho phiếu dịch vụ.
- Phụ tùng và gia công ngoài là hai phiếu chi riêng, không gộp.

### Phương thức của phiếu chi không qua tài khoản công ty (chốt 2026-12-29)

| Trường hợp | Phương thức |
|---|---|
| Tiền đã trả thẳng cho người nhận từ tài khoản ngoài (hoa hồng môi giới, nhà cung cấp phụ tùng…) | `Chuyển khoản khác` |
| Nhân viên ứng tiền trả trước, gồm cả khoản công ty chưa trả mà nhân viên đã ứng | `Khác` |
| Cấn trừ: người nhận tự giữ lại từ tiền khách trả, công ty không chuyển tiền | `Khác`, ghi chú bắt đầu bằng `Cấn trừ:` |

- `Khác` chỉ dùng cho hai trường hợp trên, không dùng cho khoản chi ngoài tài khoản công ty nói chung.
- Hoa hồng cấn trừ giữ loại hoa hồng (`5.`, `6.x`). Không chọn loại `8. Cấn trừ`, vì loại đó trừ vào khoản phải trả nhà cung cấp.
- Cả ba trường hợp không gắn sao kê công ty.
- Phiếu nhân viên ứng: loại `7. Ứng trước`, ghi chú nêu tên người ứng và công ty cần hoàn lại. Người dùng xác nhận khoản nào do nhân viên ứng, không tự suy ra từ tên khoản.
- Khi công ty hoàn tiền cho nhân viên: lập phiếu chi riêng, không gắn phiếu dịch vụ, vì phiếu ứng đã trừ khoản phải trả. Trước khi hoàn, đối chiếu các lần tạm ứng và hoàn ứng của người đó để không trả hai lần.
- Hoa hồng luôn có phiếu chi riêng, không gộp với tiền nhà cung cấp.

## 5. Sao kê (chỉ phiếu có hóa đơn)

- Chỉ gắn dòng tiền thật từ KH/BH. Bỏ dòng "Chuyển vốn nội bộ" (kể cả khi nội dung ghi số HĐ, biển số); gắn dòng gốc ở tài khoản khách chuyển vào.
- Trùng số tiền chưa đủ: cần thêm số phiếu, số HĐ, biển số hoặc tên người trả. Thiếu thì hỏi.
- Dò đủ mọi tài khoản công ty (BIDV và các tài khoản TCB). Kiểm ngày sao kê mới nhất trước khi kết luận "chưa có tiền".
- Một dòng sao kê dùng chung nhiều hóa đơn: tổng cấn trừ không vượt số tiền của dòng.
- Tổng phiếu garage còn hiệu lực gắn vào một dòng sao kê không vượt số tiền của dòng (thu so với `credit_amount`, chi so với `debit_amount`). Sau mỗi lần dọn hoặc gắn sao kê chạy `check-garage-bank-link-invariants.ts` (chỉ đọc), kỳ vọng `OVERLINK 0` và `ON_CANCELLED_CASE 0`.
- Không tự ghi "đã thu" khi không có bằng chứng. Phiếu tự sinh (Auto Forecast) PAID không có sao kê thì mở lại nợ.
- Guard "khoản đã thu phải gắn sao kê" đã gỡ (commit `1fe72ddc`, 14/12/2026). App cho lưu đã thu không sao kê, nên người làm phải tự giữ rule trên.

### Đã thu nhưng tiền chưa vào đúng tài khoản công ty

Chỉ ghi khi người dùng xác nhận. Không gắn sao kê, không cấn trừ HĐ; ghi chú rõ tiền đang ở đâu.

| Trường hợp | Phương thức | Ghi chú |
|---|---|---|
| Thu qua tài khoản cá nhân | `Chuyển khoản khác` | `Đã thu qua TK <tên> -> cần chuyển vào tài khoản công ty vì có xuất HĐ` |
| Khách chuyển nhầm tài khoản không có trong ERP | `Chuyển khoản` | Số tài khoản nhận, mã giao dịch, nội dung CK, và `cần chuyển vào tài khoản công ty vì có xuất HĐ` |

Khi có sao kê chuyển về thì gắn và cấn trừ sau.

Tài khoản cá nhân tên "Vương Ngọc Quí" (chốt 2026-12-30): "anh Quí", "a Vương", "VUONG NGOC QUI" trong ghi chú hay sao kê là cùng một người. Khi ghi chú và báo cáo, thống nhất ghi "anh Vương": `Đã thu qua TK anh Vương -> cần chuyển vào tài khoản công ty vì có xuất HĐ`.

Phiếu thu kiểu này từng bị hủy vì không có sao kê (đợt 2026-12-09, KINDU-3911) thì phải thu của khách hiện lại dù khách đã trả. Người dùng xác nhận tiền vào tài khoản cá nhân thì ghi nhận lại theo bảng trên. Người giữ tiền chuyển về một lần cho nhiều phiếu thu: gắn cùng dòng sao kê đó cho các phiếu, tổng không vượt số tiền của dòng.

## 6. Gắn sao kê và cấn trừ hóa đơn (V2)

- Phiếu gắn sao kê bằng `cashflow_vouchers_garage.cashflow_management_id` → `cashflow_vouchers_management`. Cột `erp_bank_transaction_id` đã bị xóa. Dịch vụ: `GarageVoucherManagementLinkService.link`.
- Cấn trừ HĐ: `NetoffFlowCommandService.apply`, ghi `finance_netoff_allocations`. Không ghi `erp_invoice_voucher_netoff`, nên trang V1 không thấy.
- Từ bản production `4ebe1ebd` (2026-12-17) netoff đọc hóa đơn ở `finance_invoices`. Kiểm bảng này trước khi cấn trừ (greenway production có 5169 dòng ngày 2026-12-28); trống thì báo anh, không ghi vòng vào bảng cũ.
- Ghi chú phiếu dịch vụ là `cases_garage.internal_notes`; chép ghi chú từ phiếu thu sang qua `CaseConfigCommandService`.
- Nhập sao kê V2: `CashflowImportService` (tự bỏ dòng trùng, chỉ ghi V2).
- Từ `4ebe1ebd` V2 không còn tự chép sang V1. Khi anh cần cả hai bên: phiếu thu cùng ID vào `kgara_cashflow_vouchers` kèm `kgara_case_settlements`, ghi chú vào `kgara_cases.erp_notes`, liên kết sao kê ở cả `erp_bank_transaction_id` (V1) và `cashflow_management_id` (V2). Sau đó đọc lại cả hai bên.
- Ghi phiếu: `GarageDebtsFlowService` (`recordVoucher`, `updateVoucher`, `changeVoucherStatus`).
- Dự thu tự sinh khớp số tiền: đổi nội dung `1. KH thanh toán` hoặc `3. BH thanh toán`, lấy ngày sao kê, gắn sao kê, rồi chuyển `PAID`.
- Nhập sao kê V1 đã bị chặn. Ứng dụng đọc dòng tiền ở `cashflow_vouchers_management`; nếu người dùng cần cả trang V1 thì ghi cùng ID vào `erp_bank_transactions` và đối số dư cả hai bên với sao kê.
- Script `link-garage-receipts-to-bank-and-invoices.ts` và bộ `--set` không còn dùng (đã xóa ở `erp-master`; bản còn trên nhánh production đọc cột đã xóa).

### Thanh toán theo khoản trong phiếu dịch vụ (KINDU-6622)

Tab Tài chính có một phần "Thanh toán theo khoản". Mỗi khoản hiện Tiền, Sao kê, Hóa đơn và một nút theo việc còn thiếu: Thu tiền, Chi tiền, Bổ sung. Một lần Lưu ghi phiếu, gắn sao kê, cấn hóa đơn và cấn sao kê với hóa đơn, đủ hết hoặc không ghi gì. Gỡ và hủy phiếu cũng ở đây, có danh sách ảnh hưởng trước khi xác nhận. Trang Thu chi, Sao kê, Hóa đơn dùng khi làm hàng loạt. Chi tiết: `modules/case-settlement-process-garage`.

### Cấn hóa đơn theo từng khoản (KINDU-6605)

Thu khách, thu bảo hiểm và chi thợ ngoài cấn được với hóa đơn theo số tiền. Việc này chỉ cho biết khoản nào đã có hóa đơn, không làm giảm công nợ và không thay cấn trừ sao kê. Vật tư kho theo dõi ở đơn mua, hoa hồng không cấn. Chi tiết: `modules/debt-invoices-garage`.

Thu, sửa, gỡ sao kê, hủy phiếu ở trang Thu chi cho cùng kết quả với tab Tài chính (KINDU-6640): sao kê tự cấn với hóa đơn của khoản mà phiếu trả, hủy hoặc gỡ thì phần cấn đi theo. Ở tab Tài chính, nút "Khoản khác" chỉ lập phiếu chi không trừ nợ; phiếu chưa có khoản phải thu thì vẫn thu tạm ứng ở đó. Thu dư lập ở trang Thu chi.

## 7. Sửa dữ liệu

1. Đọc trước, `SELECT current_database();`, báo anh tên DB.
2. Phiếu `LEGACY` KGara: không sửa tay qua UI. Nếu đi qua service thì phải chạy thử và so công nợ trước, sau để loại trường hợp nợ bị tính trùng.
3. Chạy bằng đúng code của nhánh đang deploy trên DB đích (ví dụ worktree của `erp-greenway-production`), không dùng `erp-master` khi schema lệch.
4. Chạy thử trọn luồng trong một transaction rồi rollback, chặn sự kiện sau commit; anh duyệt bảng trước, sau rồi mới ghi thật.
5. Sau khi ghi: so nợ phải thu trên `debts_garage` và chạy kiểm bất biến sao kê.

## 8. Phiếu dịch vụ Copy và phiếu đã hủy (2026-12-11, KINDU-4109)

- Phiếu dịch vụ bị hủy rồi tách thành `-CopyN`: khoản thu chỉ nằm ở bản copy. Phiếu thu còn PAID trên phiếu gốc đã hủy là thừa (nó làm dòng sao kê bị gắn vượt và báo cáo thu tiền cao hơn thực tế); hủy phiếu đó, giữ phiếu ở bản copy.
- Hai phiếu dịch vụ giống nhau (cùng khách, biển số, số tiền) cùng đòi một dòng sao kê: so số KGara ghi đã thu và hóa đơn đã cấn trừ trước khi chọn phiếu giữ; nhờ kế toán xác nhận.
- Hủy phiếu thu thừa: thêm vào `helpers/garage-duplicate-receipts.targets.ts` (`keepInOtherCase: true` khi phiếu giữ nằm ở phiếu dịch vụ khác) rồi chạy `cancel-duplicate-garage-receipts.ts` (dry-run, anh duyệt, `--apply --confirm=<DB>`).
- Trước khi chạy trên DB production, kiểm các migration cashflow V2 đã áp dụng (`migration:show` với `DATABASE_URL` của DB đích); thiếu thì `changeVoucherStatus` lỗi `column v.branch_ids does not exist`.
