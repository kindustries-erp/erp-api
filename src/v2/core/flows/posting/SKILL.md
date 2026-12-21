# posting-flow-core

Lõi base-only cho hạch toán tự động chờ duyệt. Không có `@Entity`, `@Controller`, bảng hay job.

## Use case

| Use case                                                                     | Vào lõi                                                                                                             | Riêng module / `extraData`                                |
| :--------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------ | :-------------------------------------------------------- |
| Doanh nghiệp thương mại, dịch vụ, garage: hóa đơn mua/bán, thu chi ngân hàng | nguồn (chiều, mã phân loại, tổng, trước thuế, thuế, tài khoản tiền, ngày), quy tắc nhiều dòng, trạng thái chờ duyệt | bảng phân loại hóa đơn, mục đích dòng tiền                |
| Kho: nhập, xuất, điều chỉnh tồn                                              | dùng lại quy tắc và vòng đời bút toán                                                                               | giá vốn, nhóm hàng (thêm `amount_base`, `account_source`) |
| Công ty dự án, xây dựng: chi phí theo công trình, tạm ứng                    | dùng lại toàn bộ                                                                                                    | mã dự án, trung tâm chi phí                               |

## Thành phần

- `buildPosting`, `fingerprintSource`, `isBalanced`: hàm thuần.
- `AbstractPostingFlowService` (kế thừa `AbstractFlow`, trả `FlowResult`): `sync`, `approve`, `reject`, `cancel` trên ba cổng `PostingSourcePort`, `PostingRulePort`, `PostingJournalPort`.
- `sync` chạy lại được: trigger mới (sự kiện sau commit, `ScheduledJob`) chỉ cần gọi nó.
