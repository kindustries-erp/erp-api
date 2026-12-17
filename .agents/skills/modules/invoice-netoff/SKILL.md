---
name: invoice-netoff
description: Module tri thức Quản lý Cấn trừ Hóa đơn & Chứng từ Thanh toán (Smart Net-Off Engine / Invoice-Voucher Net-Off) trong ERP (erp-invoices-core & bank-transactions-core). Chứa toàn bộ database schema, entities, topologies đối soát 1-1 / N-1 / 1-N, thuật toán Subset-Sum, xử lý bù trừ HĐ điều chỉnh giảm, xử lý HĐ bị thay thế, bóc tách khấu trừ bảo hiểm 500k, quy tắc an toàn số dư không âm và bộ công cụ scripts cấn trừ cho cả hóa đơn Mua vào (IN) và Bán ra (OUT).
---

# 📦 Module Tri Thức: Quản Lý Cấn Trừ Hóa Đơn & Chứng Từ Thanh Toán (Smart Net-Off Engine) - Backend (`erp-api`)

## 1. Tổng quan Nghiệp vụ

Hệ thống **Cấn Trừ Hóa Đơn & Chứng Từ Thanh Toán (Smart Net-Off Engine)** trong ERP là hạt nhân quản lý vòng đời thanh toán và quyết toán công nợ giữa:
- **Hóa đơn đầu ra (`direction = 'OUT'`)** $\leftrightarrow$ **Giao dịch ngân hàng thu tiền (`credit_amount > 0`)** hoặc **Sổ quỹ tiền mặt thu (`cashflow_vouchers`)**.
- **Hóa đơn đầu vào (`direction = 'IN'`)** $\leftrightarrow$ **Giao dịch ngân hàng chi tiền (`debit_amount > 0` / Ủy nhiệm chi UNC)** hoặc **Phiếu chi tiền mặt (`payment_vouchers`)**.

```mermaid
graph LR
    subgraph "Hóa Đơn (erp_invoices)"
        IN_OUT["Hóa Đơn Đầu Vào (IN)<br/>Hóa Đơn Đầu Ra (OUT)"]
    end
    
    subgraph "Bảng Cấn Trừ Trung Gian"
        NETOFF["erp_invoice_voucher_netoff<br/>(Liên kết N:N đa chiều)"]
    end
    
    subgraph "Dòng Tiền Thanh Toán"
        BANK["Sao Kê Ngân Hàng<br/>(erp_bank_transactions)"]
        CASH["Sổ Quỹ / Phiếu Chi<br/>(cashflow / payment vouchers)"]
    end

    IN_OUT <-->|net_off_amount| NETOFF
    NETOFF <--> BANK
    NETOFF <--> CASH
```

---

## 2. Database Schema & Quan hệ Dữ liệu

### 2.1. Bảng Cấn Trừ Trung Gian: `erp_invoice_voucher_netoff`

| Tên Cột | Kiểu Dữ Liệu | Nullable | Default | Ràng Buộc / Mô Tả |
| :--- | :--- | :---: | :---: | :--- |
| `id` | `uuid` | NO | `gen_random_uuid()` | Khóa chính (PK) |
| `invoice_id` | `uuid` | NO | — | **FK** tham chiếu `erp_invoices.id` (`ON DELETE CASCADE`) |
| `bank_transaction_id` | `uuid` | NO | — | **FK** tham chiếu `erp_bank_transactions.id` (`ON DELETE CASCADE`) |
| `net_off_amount` | `numeric(18,2)` | NO | `0` | Số tiền cấn trừ (VNĐ). Luôn dương ($> 0$). |
| `created_at` | `timestamptz` | NO | `now()` | Thời điểm tạo bản ghi |
| `updated_at` | `timestamptz` | NO | `now()` | Thời điểm cập nhật cuối |

### 2.2. Quan Hệ Với Bảng Hóa Đơn (`erp_invoices`)
- **Dư nợ còn lại của Hóa đơn**:
  $$\text{invoice\_remaining} = \text{total\_amount} - \sum(\text{net\_off\_amount})$$
- **Ràng buộc an toàn số dư**: Luôn bảo đảm $\text{invoice\_remaining} \ge 0$.
- **Trường bù trừ hóa đơn gốc**:
  + `related_invoice_no`: Số hóa đơn gốc liên quan (khi là HĐ Điều chỉnh giảm hoặc Thay thế).
  + `related_serial_no`: Ký hiệu hóa đơn gốc liên quan.
  + `tax_invoice_status`: Trạng thái thuế từ GDT:
    * `1`: Hóa đơn gốc hợp lệ.
    * `2`: Hóa đơn thay thế mới.
    * `3`: Hóa đơn điều chỉnh giảm (âm tiền).
    * `4`: Hóa đơn đã bị thay thế (vô hiệu).
    * `5`: Hóa đơn đã bị điều chỉnh.

### 2.3. Quan Hệ Với Bảng Sao Kê Ngân Hàng (`erp_bank_transactions`)
- **Dư tiền còn lại của Giao dịch**:
  + **Đối với Giao dịch Thu tiền (`credit_amount > 0`)**:
    $$\text{txn\_credit\_remaining} = \text{credit\_amount} - \sum(\text{net\_off\_amount})$$
  + **Đối với Giao dịch Chi tiền (`debit_amount > 0`)**:
    $$\text{txn\_debit\_remaining} = \text{debit\_amount} - \sum(\text{net\_off\_amount})$$
- **Ràng buộc an toàn**: Luôn bảo đảm $\text{txn\_remaining} \ge 0$.

---

## 3. Topologies Đối Soát & Thuật Toán Cấn Trừ Chuẩn Mực

```mermaid
graph TD
    T1["1. TOPOLOGY_1_1<br/>1 HĐ = 1 GD (Khớp 100%)"]
    T2["2. TOPOLOGY_N_1<br/>Nhiều HĐ = 1 GD Gộp (Subset-Sum)"]
    T3["3. TOPOLOGY_1_N<br/>1 HĐ = Nhiều Đợt Trả"]
    T4["4. TOPOLOGY_ADJUSTMENT<br/>Bù trừ HĐ Điều Chỉnh Giảm"]
    T5["5. TOPOLOGY_DEDUCTION<br/>Bóc tách Khấu Trừ Bảo Hiểm 500k"]
```

### 🔹 Topology 1: `TOPOLOGY_1_1` (Khớp 1-1 Tuyệt Đối)
- **Điều kiện**:
  1. $|\text{invoice\_remaining} - \text{txn\_remaining}| < 1.0\text{ VNĐ}$.
  2. Khớp ít nhất 1 thông tin định danh: Biển số xe (`license_plate`), Số HĐ (`invoice_no` trong trích yếu), Lệnh sửa chữa (`settlement_order` / RO), hoặc Mã số thuế (`buyer_tax_code` / `seller_tax_code`).
- **Hành động**: Insert 1 bản ghi vào `erp_invoice_voucher_netoff` với `net_off_amount = invoice_remaining`.

### 🔹 Topology 2: `TOPOLOGY_N_1` (Lô Gộp Nhiều Hóa Đơn = 1 Giao Dịch)
- **Áp dụng cho**:
  + Các hãng bảo hiểm chuyển tiền theo Bảng kê bồi thường (PJICO Hà Nội/Bến Thành, Bảo Việt, BSH, DBV, MIC,...).
  + Khách hàng doanh nghiệp B2B thanh toán gộp nhiều xe / nhiều hóa đơn trong kỳ.
  + Giao dịch POS quẹt thẻ gộp nhiều hóa đơn của cùng một chủ xe.
- **Thuật toán giải quyết (Subset-Sum Algorithm)**:
  ```typescript
  function findSubsetSum(candidates: InvoiceRecord[], targetAmount: number): InvoiceRecord[] | null {
    const n = candidates.length;
    if (n === 0) return null;
    for (let r = 1; r <= Math.min(n, 12); r++) {
      const combos = getCombinations(candidates, r);
      for (const combo of combos) {
        const sum = combo.reduce((acc, inv) => acc + inv.remaining_amount, 0);
        if (Math.abs(sum - targetAmount) < 1.0) {
          return combo;
        }
      }
    }
    return null;
  }
  ```
- **Hành động**: Lần lượt insert $N$ bản ghi vào `erp_invoice_voucher_netoff` với số tiền tương ứng từng HĐ.

### 🔹 Topology 3: `TOPOLOGY_1_N` (1 Hóa Đơn Thanh Toán Làm Nhiều Đợt)
- **Áp dụng cho**: Khách hàng đặt cọc trước và thanh toán nốt phần còn lại, hoặc doanh nghiệp trả góp/trả chậm nhiều đợt.
- **Hành động**: Mỗi lần nhận được giao dịch sao kê, cấn trừ dần theo số tiền thực nhận cho đến khi $\text{invoice\_remaining} = 0$.

### 🔹 Topology 4: `TOPOLOGY_ADJUSTMENT` (Bù Trừ Hóa Đơn Điều Chỉnh Giảm)
- **Nguyên tắc kỹ thuật cốt lõi**:
  + Bảng `erp_invoice_voucher_netoff` có ràng buộc `bank_transaction_id NOT NULL`, chỉ dùng cho cấn trừ giữa Hóa đơn và Ngân hàng/Sổ quỹ.
  + **Hóa đơn Điều chỉnh Giảm (`tax_invoice_status = 3`, tổng tiền âm)** được quản lý bù trừ trực tiếp qua các trường quan hệ:
    * `related_invoice_no` / `related_serial_no`.
    * Hoặc cùng `license_plate` và $|\text{total\_amount\_adj} + \text{total\_amount\_orig}| < 1.0$.
  + Hệ thống Invoice Dashboard và Drawer Traceability Graph tự động tính toán bù trừ hiển thị mạng lưới chứng từ.

### 🔹 Topology 5: `TOPOLOGY_DEDUCTION` (Bóc Tách Mức Miễn Thường Bảo Hiểm 500k/Vụ)
- **Nghiệp vụ**:
  + Hãng bảo hiểm khấu trừ 500,000 đ mức miễn thường theo quy định (chủ xe phải trả trực tiếp cho garage qua POS hoặc tiền mặt).
  + Hóa đơn xuất cho Bảo hiểm: Tổng tiền = $X$ đ.
  + Bảo hiểm chuyển khoản: $X - 500,000$ đ.
  + Chủ xe trả POS/Tiền mặt: $500,000$ đ.
- **Cơ chế cấn trừ**:
  + Cấn trừ 1: Gán giao dịch POS/Sổ quỹ 500,000 đ vào HĐ $\to$ Dư nợ còn $X - 500,000$ đ.
  + Cấn trừ 2: Gán giao dịch sao kê Bảo hiểm $X - 500,000$ đ vào HĐ $\to$ Hóa đơn tất toán $100\%$.

---

## 4. Năm Nguyên Tắc An Toàn Cốt Tử (Safety Guardrails)

> [!CAUTION]
> Bất kỳ Agent hoặc Developer nào thực thi cấn trừ đều bắt buộc tuân thủ 5 nguyên tắc sau:

1. **Tuyệt đối KHÔNG cấn trừ HĐ Bị Thay Thế (`status = 4`) hoặc Bị Hủy (`status = 'CANCELLED'`)**:
   - Trước khi insert/update netoff, luôn kiểm tra:
     ```sql
     SELECT tax_invoice_status, status FROM erp_invoices WHERE id = $1;
     -- Bắt buộc: tax_invoice_status IN (1, 2) AND status != 'CANCELLED' AND is_deleted = false
     ```
2. **Dọn dẹp & Chuyển đổi HĐ Bị Thay Thế Sang HĐ Mới**:
   - Khi phát hiện HĐ cũ bị thay thế (`status = 4`) có bản ghi trong `erp_invoice_voucher_netoff`, phải dò tìm HĐ thay thế hợp lệ mới (`related_invoice_no` hoặc cùng biển số + số tiền + `status = 2`) và UPDATE `invoice_id` sang HĐ mới.
3. **Kiểm toán Số dư Không Âm (Zero Over-Allocation Audit)**:
   - Sau mỗi đợt commit, bắt buộc chạy query audit:
     ```sql
     -- 1. Kiểm tra Hóa đơn bị âm:
     SELECT id, invoice_no, total_amount, SUM(net_off_amount)
     FROM erp_invoices JOIN erp_invoice_voucher_netoff ON invoice_id = id
     GROUP BY id HAVING (total_amount - SUM(net_off_amount)) < -0.01;

     -- 2. Kiểm tra Sao kê bị âm:
     SELECT id, credit_amount, SUM(net_off_amount)
     FROM erp_bank_transactions JOIN erp_invoice_voucher_netoff ON bank_transaction_id = id
     GROUP BY id HAVING (credit_amount - SUM(net_off_amount)) < -0.01;
     ```
4. **Cấu Hình `SET synchronous_commit = off` Khi Chạy Batch Lớn**:
   - Khi kết nối qua PgBouncer/pooler hoặc remote server có độ trễ I/O, lệnh `COMMIT` dễ bị kẹt `LWLock: WALWrite`. Khắc phục bằng cách chạy `SET synchronous_commit = off;` ngay trước `BEGIN`.
5. **Không Tự Động Đổi `posting_status` hoặc Sinh `JournalEntry`**:
   - Chỉ tạo bản ghi cấn trừ trong `erp_invoice_voucher_netoff`. Giữ nguyên trạng thái `posting_status = 'UNPOSTED'` trừ khi có chỉ đạo tường minh từ Kế toán trưởng/User.

---

## 5. Quy Trình Cấn Trừ Cho Hóa Đơn Mua Vào (Chi Tiền - `direction = 'IN'`)

Quy trình cấn trừ hóa đơn đầu vào (`direction = 'IN'`) tuân theo cùng một kiến trúc đối soát đối ứng:

| Tiêu Chí | Hóa Đơn Đầu Ra (`OUT`) | Hóa Đơn Đầu Vào (`IN`) |
| :--- | :--- | :--- |
| **Chiều hóa đơn** | `direction = 'OUT'` | `direction = 'IN'` |
| **Bên đối tác** | `buyer_name`, `buyer_tax_code` (Khách hàng) | `seller_name`, `seller_tax_code` (Nhà cung cấp) |
| **Giao dịch ngân hàng** | `credit_amount > 0` (Tiền về) | `debit_amount > 0` (Ủy nhiệm chi UNC / Tiền đi) |
| **Sổ quỹ tiền mặt** | `cashflow_vouchers` (Phiếu thu) | `payment_vouchers` (Phiếu chi) |
| **Đối tác trọng tâm** | GSM, Bảo hiểm (PJICO, BV,...), B2B, Khách lẻ | VinFast, NCC Phụ tùng, Thuê mặt bằng, Dịch vụ ngoài |
| **Bảng kê cấn trừ** | `erp_invoice_voucher_netoff` | `erp_invoice_voucher_netoff` |

---

## 6. Bộ Công Cụ & Scripts Tái Sử Dụng Chuẩn Mực

### 6.1. Helper Chuẩn Hóa Biển Số Xe (Xử lý Wrap-Text Ngân Hàng)
```typescript
export function cleanPlate(p: string | null | undefined): string {
  if (!p) return '';
  return p.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
}

export function extractPlatesFromText(text: string): string[] {
  if (!text) return [];
  // Xử lý lỗi ngân hàng ngắt dòng chèn khoảng trắng giữa các chữ số: "50H-410.4 7" -> "50H-410.47"
  const normalized = text.replace(/([0-9]{2}[A-Z]{1,2}[-.\s]?[0-9]{3}[-.]?[0-9])\s+([0-9])\b/gi, '$1$2');
  const results: string[] = [];
  const tokens = normalized.split(/[\s,;:\/|()\-]+/);
  for (const token of tokens) {
    const cleaned = cleanPlate(token);
    if (/^[0-9]{2}[A-Z]{1,2}[0-9]{4,5}$/.test(cleaned)) {
      results.push(cleaned);
    }
  }
  for (let i = 0; i < tokens.length - 1; i++) {
    const combined = cleanPlate(tokens[i] + tokens[i+1]);
    if (/^[0-9]{2}[A-Z]{1,2}[0-9]{4,5}$/.test(combined)) {
      results.push(combined);
    }
  }
  return Array.from(new Set(results));
}
```

### 6.2. Quy Trình Thực Thi Chuẩn 4 Bước
1. **Bước 1 (Research & Dry-Run)**: Quét dữ liệu DB $\to$ Tìm kiếm các ứng viên khớp theo Topology $\to$ Xuất file CSV Preview vào `brain/<conv-id>/scratch/`.
2. **Bước 2 (Lập Plan & Chờ Duyệt)**: Cập nhật `implementation_plan.md` $\to$ Đính kèm danh sách bảng kê $\to$ Dừng chờ User phê duyệt (`OK` / `Confirm`).
3. **Bước 3 (Thực Thi Atomic Commit)**: Mở DB Transaction $\to$ `SET synchronous_commit = off;` $\to$ `BEGIN` $\to$ Validate $\to$ Insert `erp_invoice_voucher_netoff` $\to$ `COMMIT`.
4. **Bước 4 (Kiểm Toán Toàn Diện)**: Chạy script verify kiểm tra 0 over-allocation $\to$ Cập nhật `walkthrough.md`.

---

## 7. Tích Hợp API & Frontend UI

### 7.1. API Endpoints Backend
- `POST /api/v1/erp-invoices/smart-net-off-suggestions`: Gợi ý cấn trừ sao kê ngân hàng thông minh (6 cấp độ `badge` giữ nguyên để tương thích; từ v2 mỗi gợi ý có `score.score` = độ tin cậy 0-100, `reasons[]` = lý do cộng/trừ điểm, và chỉ trả gợi ý đạt `MIN_SUGGESTION_CONFIDENCE` = 40).
  - Quy tắc v2 (`invoice-smart-netoff.service.ts`): từ khóa đối tác chia `strong`/`weak` (`WEAK_PARTNER_WORDS`: bảo hiểm, ngân hàng, địa danh...). Từ yếu **không** tính là khớp đối tác; khớp dùng ranh giới từ (`matchesWord`) nên `4567` không khớp trong `14567`; số HĐ rút gọn (≤5 chữ số, ví dụ 1821) cần đối tác/MST hoặc số tiền khớp chính xác (đo trên 300 hóa đơn production: 97% gợi ý đúng, trúng top 5 ở 88% hóa đơn).
  - Bắt buộc có tín hiệu đặc hiệu (số HĐ/ký hiệu, biển số, lệnh, MST hoặc từ khóa đối tác mạnh); chỉ khớp số tiền bị loại.
  - SQL chỉ lấy ứng viên theo tín hiệu mạnh, sắp theo gần ngày hóa đơn, `LIMIT` 300.
  - Trừ điểm: giao dịch lệch ngày quá xa (`DATE_FAR`), cùng số tiền với nhiều giao dịch khác không có mã (`AMBIGUOUS_AMOUNT`).
- `POST /api/v1/erp-invoices/:id/net-off-vouchers`: Gán liên kết cấn trừ giữa HĐ và giao dịch ngân hàng.
- `DELETE /api/v1/erp-invoices/:id/net-off-vouchers/:voucherId`: Hủy liên kết cấn trừ.
- `POST /api/v1/erp-invoices/bulk-net-offs`: Lấy thông tin cấn trừ hàng loạt cho danh sách HĐ.

### 7.2. Frontend Components (`erp-web`)
- **`DrawerDocumentTraceability`**: Hiển thị đồ thị đa tầng liên kết giữa Hóa đơn $\leftrightarrow$ Sao kê ngân hàng $\leftrightarrow$ Phiếu kho $\leftrightarrow$ Sổ cái kế toán $\leftrightarrow$ Vụ việc Garage.
- **`DrawerNetOffVoucher`**: Drawer thao tác ghép nối và gỡ liên kết cấn trừ trực quan.
- **`InvoiceColumns`**: Cột hiển thị trạng thái thanh toán, số tiền đã cấn trừ và số dư nợ còn lại.

## 11. Cấn trừ theo công nợ đối tác

Ngoài cấn trừ theo từng hóa đơn (`POST /erp-invoices/:id/net-off-vouchers`), có luồng phân bổ một khoản chưa phân bổ vào nhiều hóa đơn còn mở của cùng đối tác: `POST /erp-invoices/debts/:taxCode/net-off`. Chi tiết và quy tắc kiểm tra xem skill `invoice-debts` mục 10.

## 12. Cấn trừ khoản thu tiền mặt từ sheet

Luồng nhập tiền mặt từ sheet và cấn trừ 1-1 với hóa đơn bán ra cùng biển số (script và quy tắc ghép) được mô tả trong skill `bank-statement`, mục "Thu tiền mặt từ sheet Cash-2026". Các bản ghi tạo bởi script có `reference_number` dạng `CASH2026-R<n>`; dùng để truy vết và gỡ.

## 13. Chặn cấn trừ vào hóa đơn bị thay thế/bị hủy

- Mã `tax_invoice_status` (cùng mã `tthai` cổng thuế): 1 mới, 2 thay thế, 3 điều chỉnh, 4 bị thay thế, 5 bị điều chỉnh, 6 bị hủy. Helper: `erp-invoices-core/helpers/invoice-tax-status.helper.ts` (`TAX_INVOICE_STATUS`).
- `assertNetoffChangeAllowed(status, trước, sau)` chặn thêm hoặc tăng cấn trừ vào HĐ trạng thái 4 và 6 (400, gợi ý cấn trừ vào hóa đơn thay thế). Giảm hoặc gỡ vẫn được để dọn dữ liệu cũ. HĐ thay thế (2), điều chỉnh (3) và bị điều chỉnh (5) vẫn còn hiệu lực nên được cấn trừ.
- Đã gắn ở 3 đường ghi: `InvoiceLifecycleService` (cấn trừ theo HĐ), `TransactionAccountingService.linkInvoiceToTransaction` (liên kết từ sao kê), `InvoiceDebtsNetOffService` (công nợ đối tác, loại trạng thái 4 và 6 khi khóa HĐ).
- Script SQL không đi qua các guard này; script Cấn trừ đợt 2 tự chặn trạng thái 4/6 trong `garage-invoice-netoff-fix.plan.ts`.
