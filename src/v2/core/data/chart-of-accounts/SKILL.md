# chart-of-accounts-core

Lõi base-only cho danh mục tài khoản kế toán và quy tắc "phân loại → tài khoản gợi ý". Không có `@Entity`, `@Controller`, bảng hay job.

## Use case

| Use case                                                                                 | Vào lõi                                                                                                                                                              | Riêng module / `extraData`                 |
| :--------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------- |
| Doanh nghiệp thương mại, dịch vụ, garage (TT99/TT200): phân loại hóa đơn mua/bán, sao kê | cây tài khoản (`accountCode`, `accountName`, `accountType`, `parentId`, `isActive`); quy tắc `scope`, `direction`, `classificationCode`, `debit/credit/vatAccountId` | bảng phân loại hóa đơn, mục đích dòng tiền |
| Hộ kinh doanh, bán lẻ, F&B (TT88): thu POS, chi nguyên liệu, phí sàn                     | dùng lại toàn bộ trường lõi                                                                                                                                          | ngành hàng, ngưỡng thuế                    |
| Công ty dự án, xây dựng, phần mềm: chi phí theo công trình, tạm ứng                      | dùng lại toàn bộ trường lõi                                                                                                                                          | mã dự án, trung tâm chi phí                |

## Thành phần

- `BaseChartOfAccountEntity`, `BaseAccountClassificationRuleEntity`.
- `SuggestionBook` do `posting-rules-finance` dựng từ quy tắc hạch toán nhiều dòng (quản lý ở module đó).
- `BaseAccountClassificationRuleEntity` chỉ còn giữ bảng `account_classification_rules` cũ để rollback.
- `suggestAccounting(book, input)`: hàm thuần, nạp `SuggestionBook` một lần cho cả trang.
- `wouldCreateAccountCycle`.

Gợi ý chỉ để hiển thị. Lõi không sinh bút toán và không cấn trừ.
