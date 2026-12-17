# Migrate dữ liệu garage từ V1 sang V2 (erp-api)

Track: T2 · Structure: N/A (script một lần + sửa nhỏ sổ nợ) · Thứ tự DB: `erp_demo` → staging → production, mỗi DB OK riêng.
Plane: Story KINDU-4961 (module `v2-standalone-garage`, cycle 04/01–08/01/2027), task KINDU-4962..4977. KINDU-4959 gộp vào 0.1.1.
Consistency Check: đạt. Anh `OK` 2026-12-17 theo đề xuất: (1) chỉ xóa bảng tiền V2 garage, giữ `cases_garage`, phiếu NATIVE, khách, tiếp nhận, mua hàng, kho; (2) xóa cứng, có `pg_dump` ngay trước; (3) chuyển cả 850 phiếu V1 (kể cả hủy, dự thu); (4) chép lại field ERP vụ việc (phân loại, danh mục, cờ loại trừ, ghi chú) từ `kgara_cases` một lần.

## Hiện trạng `erp_demo` (2026-12-17, chỉ đọc)
| V1 | Dòng | V2 | Dòng |
| :-- | --: | :-- | --: |
| `kgara_cashflow_vouchers` | 850 (104 gắn sao kê) | `cashflow_vouchers_garage` | 886 (811 LEGACY, 75 MANUAL) |
| `kgara_case_settlements` | 384 (101 sao kê, 142 thủ công, 0 không phiếu) | `debts_garage` / `debt_allocations_garage` | 549 / 568 |
| `kgara_operating_expenses` | 143 | `operating_expenses_garage` | 195 (153 KGARA_V1, 42 NATIVE) |
| `kgara_case_linked_invoice` | 159 (0 có ở `finance_invoices`) | `case_invoice_links_garage` | 0 |
| `kgara_cases` | 771 | `cases_garage` | 793 (771 sync, 22 NATIVE) |
- Id `erp_bank_transactions` = id `cashflow_vouchers_management` (2.231/2.231): liên kết sao kê chuyển thẳng.
- Bảng tiền V2 sẽ xóa: `cashflow_vouchers_garage`, `cashflow_voucher_case_splits_garage`, `cashflow_partners_garage`, `debts_garage`, `debt_allocations_garage`, `operating_expenses_garage`, `commission_settlements_garage`, `case_invoice_links_garage` (+ bảng đính kèm phiếu nếu có, xác nhận ở 0.2.1).

## Spec
- AC-1: trước migrate, bảng tiền V2 garage trên DB đích trống, có backup.
- AC-2: trên V2 trống, 8 smoke garage + E2E web garage V2 pass; lỗi sổ nợ KINDU-4959 đã sửa.
- AC-3: script dry-run mặc định, ghi khi `--apply --confirm=<db>`, chạy lại không đổi.
- AC-4: sau migrate, số phiếu và tổng tiền theo loại/trạng thái khớp V1; công nợ từng vụ việc khớp V1 trừ nguyên nhân đã biết (chiết khấu TK521, trả dư, NATIVE), báo cáo từng chỗ lệch.
- AC-5: sau migrate smoke + E2E pass; anh xem trên web demo.
- Ngoài phạm vi: liên kết hóa đơn (chờ migrate hóa đơn V2), KINDU-4960, gỡ 4 file đọc `kgara_cases`, sửa V1.

## Task
- [x] 0.1.1 (KINDU-4962) Sổ nợ đảo phân bổ khi hủy dòng nợ còn số đã trả.
- [x] 0.2.1 (KINDU-4977) Bước `wipe` (+spec), dry-run đếm dòng.
- [x] 0.2.2 (KINDU-4963) Backup + `wipe` trên `erp_demo` (OK riêng).
- [x] 0.3.1 (KINDU-4964) Smoke + E2E web garage V2 pass trên V2 trống (nhóm thu chi, công nợ, chi phí).
- [x] 0.3.2 (KINDU-4978) E2E phiếu dịch vụ, truy vết, dashboard (tách riêng). erp-web `50f54f36`.
- [x] 2.1.1 (KINDU-4965) Khung script `scripts/migrate-garage-v1-to-v2.ts`.
- [x] 2.2.1 (KINDU-4966) Quy đổi phiếu, dòng chia, sao kê (hàm thuần + spec).
- [x] 2.2.2 (KINDU-4967) Bước `vouchers`.
- [x] 2.3.1 (KINDU-4968) Bước `opex`.
- [x] 2.4.1 (KINDU-4969) Bước `ledger` + field ERP vụ việc.
- [x] 2.5.1 (KINDU-4970) Bước `verify`.
- [x] 3.1.1 (KINDU-4971) tsc, eslint, jest.
- [x] 3.2.1 (KINDU-4972) Migrate `erp_demo` (OK riêng).
- [x] 3.2.2 (KINDU-4973) Smoke + E2E sau migrate, anh kiểm web.
- [x] 3.3.1 (KINDU-4974) Skill, commit, push, CI.
- [x] 3.2.3 (KINDU-4982) Mục lục drawer phiếu giật về mục cũ (E2E H15) trên dữ liệu đã migrate.
- [x] 4.1.1 (KINDU-4975) Staging (OK từng bước).
- [x] 4.2.1 (KINDU-4976) Production (runbook, diễn tập khôi phục, OK từng bước).

## Kết quả Phase 0 (đang làm)
- 0.1.1: `GarageAllocationSyncService.syncCase` chỉ nạp phân bổ của dòng nợ chưa VOID nên tiền kẹt trên dòng VOID. Thêm `releaseVoidLines`: LEGACY trên dòng VOID thường thì đảo (`void-reverse:`), NATIVE thì đảo cả phiếu rồi chia lại vào dòng còn hiệu lực; dòng hoa hồng giữ cách cũ. Service nhận thêm `GarageVoucherAllocationService`. Spec `garage-allocation-sync.void-lines.integration.spec.ts` (3/4 lỗi trước khi sửa, 4/4 sau); jest cashflow-garage 544 pass; tsc, eslint sạch.
- 0.2.1: `migration/v1-migration.wipe.ts` (+spec) và `scripts/migrate-garage-v1-to-v2.ts --step=wipe`. Ghi cần `--apply --confirm=<db>` ở mọi DB. Dry-run `erp_demo`: xóa 886 phiếu, 32 dòng chia, 568 phân bổ, 549 dòng nợ, 195 chi phí, 17 đối tác, 15 file; dựng lại 775 vụ việc: 538 dòng nợ, số dư 3.761.838.021, đã trừ 0.
- 0.2.2 (2026-12-17, anh OK): backup `backups/garage-migration/erp_demo-before-wipe-20261217-085024.dump` (24,7 MB, `pg_restore -l` có đủ bảng); `--step=wipe --apply --confirm=erp_demo` ĐÃ COMMIT, số khớp dry-run.
- Deploy greenway: pipeline có "migration gate" tự chạy migration schema (không xóa dữ liệu tiền). Production còn thiếu 11 commit, gồm tách hóa đơn/sao kê `finance_*` (`4fce7652`, migration chép danh mục ngân hàng, sổ quỹ) và gỡ cầu netoff V1 (`10a744da`); phải theo thứ tự phát hành đã chốt cho netoff. Merge code KHÔNG xóa dữ liệu; xóa + migrate chạy tay bằng script ở 4.1.1/4.2.1.
- Backup: `liouni-db` cần sudo có mật khẩu; dùng `pg_dump -Fc` theo `DATABASE_URL` vào `backups/garage-migration/` (gitignored).

## Kết quả 0.3.1 (xong, 2026-12-17, `erp_demo` sau wipe, API 10003 + web 5173)
- 8 smoke garage pass trên V2 trống.
- E2E web: helper `e2e/v2-table-helpers.mjs` (`focusTableSearch`: Ctrl+F rồi gõ vào ô đang focus, vì placeholder ô tìm kiếm mỗi bảng khác nhau từ `ff7d4d82`). Đã sửa `garage-cashflow-v2` (38/38: Ctrl+F, A1 route `/api/v2/cashflow-garage/overview`, G3 V1 không có phiếu), `garage-cashflow-splits` (8/8: Ctrl+F, I1d V1 không có settlement), `garage-debts-v2` và `operating-expenses-garage` (Ctrl+F).
- Pass sẵn: cashflow-rules 10/10, cashflow-forecast 6/6, cases-v2-print 9/9, cases-bulk-voucher 6/6, cases-clone 17/17, plate-suggest 9/9, customer-name-suggest 9/9.
- Nhóm công nợ (anh chốt sửa trước): debts-v2 14/14 (nút "Xem theo" gộp nhóm + phạm vi; ô tìm kiếm sheet mobile lấy theo mục "Tìm kiếm"), debts-v2-groupby 11/11 (`/analytics` → `/overview`), debts-v2-selection 5/5 (popover hiện "Tổng phải thu"), payment-progress 16/16 (sổ trống thì tự tạo phiếu thu 1.000đ rồi hủy), operating-expenses-garage 10/10.
- Chuyển sang 0.3.2 (KINDU-4978): cases-v2-entry, cases-v2-writes, cases-v2-status, dashboard C1, traceability. Ngoài cổng V2: `garage-cashflow-qr` (trang V1), `garage-kanban` (cần `E2E_SYNC_BRANCH`).

## Kết quả Phase 2 (2026-12-17, dry-run `erp_demo`, ROLLBACK)
- Script `scripts/migrate-garage-v1-to-v2.ts --step=wipe|vouchers|opex|ledger|verify|all`; code ở `migration/`: `v1-migration.source.ts` (SQL đọc `kgara_*`), `.mapper.ts` (quy đổi thuần), `.steps.ts`, `.verify.ts`, `.wipe.ts`. Spec 20/20; jest cashflow-garage + cases-garage + opex + netoff-flow-finance 1894 pass; tsc, eslint sạch.
- Quy đổi: giữ id, mã, ngày tạo; trạng thái trống của V1 = PAID; bên trả theo settlement V1, chưa có thì theo nội dung "BH thanh toán"; sao kê `erp_bank_transaction_id` → `cashflow_management_id` (104); nguồn `LEGACY` ("Từ V1"); chi nhánh theo vụ việc, không có thì `PQ` (`GARAGE_MIGRATION_BRANCH_CODE`). Chi phí nhập tay chép cùng id (`KGARA_V1`), chi phí từ phiếu chi do `syncOpexFromGarageVoucher` dựng lại. Danh bạ đối tượng ghi như lúc lưu phiếu (`PARTNER_UPSERT_SQL`).
- Ledger: chép field ERP vụ việc từ `kgara_cases` (demo: 0 đổi), rồi `syncCase` mọi vụ việc.
- Wipe giữ file đính kèm của phiếu có id V1. Lần wipe 0.2.2 đã xóa 5 dòng file của phiếu V1 (file S3 còn): khôi phục từ backup ở 3.2.1 (OK riêng).
- Dry-run `--step=all`: 850 phiếu, khớp 100% số phiếu và tiền theo loại/trạng thái; chi phí 143 (122 chép + 21 dựng lại); 538 dòng nợ, đã trừ 2.383.907.624, số dư 1.552.558.998, 333 phân bổ. Chạy lại hai lần trong một transaction: dữ liệu giống hệt.
- Lệch đã trừ theo vụ việc (117 dòng, đều có nguyên nhân): `KHONG_THEO_DOI_NO` 80 (71 vụ loại khỏi công nợ/báo giá/hủy, V2 không có dòng nợ), `CHIA_KH_BH` 34 (17 vụ, tổng thu khớp, tiền KH vượt dòng KH sang dòng BH), `KHONG_CO_PHAI_TRA` 3 (GR-PDV2609-0025, GR-PDV2611-0032, GR-PDV2607-0007: V1 trừ phiếu chi, V2 không có dòng phải trả).
- 3.2.1 (2026-12-17, anh OK): backup `backups/garage-migration/erp_demo-before-migrate-20261217-093913.dump` (24,6 MB); `--step=all --apply --confirm=erp_demo` ĐÃ COMMIT, số khớp dry-run (850 phiếu, 143 chi phí, 538 dòng nợ, 333 phân bổ, 117 lệch đều có nguyên nhân; CSV `verify-erp_demo-all-20261217T023926-apply.csv`). Khôi phục 15 file đính kèm (5 phiếu V1) từ backup trước wipe.
- 3.2.2 (2026-12-17, sau migrate): 8 smoke garage pass (cashflow-v2 28, rules 23, opex 22, standalone 4, debts-v2 48, qr 12, cases-v2 33, dashboard 0 lỗi). E2E web 13/14 bộ pass; `garage-cashflow-v2` 37/38, H15 lỗi 3/3 lần (mục lục drawer phiếu: info>note>partner>note), trước migrate pass → task 3.2.3. Còn chờ anh kiểm web demo.
- Lưu ý chạy thật: phiếu nhập ở V1 sau lần migrate không tự sang V2; V1 và V2 sinh mã `PT/PC-GARA-yymmdd-NNN` độc lập (V2 bỏ qua mã đã có khi sinh mã).

## Kết quả 0.3.2 (2026-12-17, erp_demo, erp-web `50f54f36`)
- 5 bộ E2E pass: cases-v2-entry 22/22, cases-v2-writes 22/22 (B2-B8 bỏ qua vì V2 chưa có hóa đơn), cases-v2-status 7/7, traceability 23/23, dashboard 11/11.
- 3 lỗi thật đã sửa ở web: (1) sơ đồ Chứng từ liên kết V1 ẩn hóa đơn backend tìm theo số đơn (không có dòng liên kết); (2) hộp "Chọn hóa đơn" bị drawer Chứng từ liên kết che (z 50 < 60); (3) xe bảo hiểm phiếu ERP không gửi `wantsInvoice` nên server không tính thuế phần chia, số sau khi lưu lệch số lúc nhập.
- Còn lại là test cũ theo drawer mới (nút chân drawer, aria-label, menu Thao tác, bảng tổng báo giá) và tài khoản theo guard (`/cases-garage` chỉ mở cho ai-test-admin).

## Kết quả 4.1.1 (xong, 2026-12-17, `erp_greenway_staging`)
- Code: staging thiếu 3 commit API (`64136a7c`, `13f75a25`, `7091b730`: tắt rồi gỡ cron KGara, docs) và 2 commit web; script migrate và sửa sổ nợ đã có trên staging.
- Dry-run `--step=all` (ROLLBACK): wipe 932 phiếu, 43 dòng chia, 625 phân bổ, 564 dòng nợ, 15 hoa hồng, 143 chi phí, 205 đối tác, 0 file. Chép 915 phiếu V1, khớp 100% số phiếu và tiền theo loại/trạng thái; chi phí 143 (122 chép + 21 dựng lại); 784 vụ việc, 536 dòng nợ, đã trừ 2.371.167.845, số dư 1.567.505.177,5, 333 phân bổ. Lệch 208 dòng, đều thuộc nguyên nhân đã biết (`KHONG_THEO_DOI_NO` 168, `CHIA_KH_BH` 38, `KHONG_CO_PHAI_TRA` 2). CSV `verify-erp_greenway_staging-all-20261217T061235-dry.csv`.
- Phiếu V2 không có ở V1 sẽ bị wipe: 15 CANCELLED và 2 MANUAL PAID (`PT-GARA-261215-001` 7.000đ, `PT-GARA-261215-002` 2.000.000đ, tạo 15/12).
- Apply (2026-12-17, anh OK): backup `backups/garage-migration/erp_greenway_staging-before-migrate-20261217-132038.dump` (17,6 MB); `--step=all --apply --confirm=erp_greenway_staging` ĐÃ COMMIT, số khớp dry-run (915 phiếu LEGACY, 143 chi phí, 536 dòng nợ, 333 phân bổ, 208 lệch có nguyên nhân; CSV `verify-erp_greenway_staging-all-20261217T062057-apply.csv`).
- Sync code staging: erp-api `788bb154`, erp-web `8cadc62d`, pipeline success. Smoke trên API staging (`100.75.67.115:10013`): cashflow-v2 28, rules 23, opex 22, standalone 4, debts-v2 48, qr 12, cases-v2 50 pass; `garage-dashboard-v1-v2` dừng ở "thiếu phễu tháng 2026-12" vì V1 staging không có vụ việc tháng 12 (KGara sync cuối 27/11), không do migrate.

## Kết quả 4.2.1 (xong, 2026-12-17, `erp_greenway_production`)
- Code: erp-api production đã có mọi commit cần (`4ebe1ebd`, migration `CreateCaseInvoiceLinksGarage` đã chạy); erp-web production chưa sync (anh chốt chỉ sync API).
- Backup `backups/garage-migration/erp_greenway_production-before-migrate-20261217-133319.dump` (16,9 MB, `pg_dump` 16.16, server 16.10).
- Diễn tập trên container tạm `postgres:16.10-alpine` (RAM, 127.0.0.1, đã xóa): restore 175 bảng OK; `--step=all --apply`: wipe 921 phiếu, 655 dòng nợ, 686 phân bổ, 67 chi phí, 225 đối tác, 15 hoa hồng; chép 934 phiếu V1 khớp 100% theo loại/trạng thái; chi phí 169 (122 chép + 47 dựng lại); 833 vụ việc, 644 dòng nợ, đã trừ 2.818.924.379, số dư 1.699.039.927, 347 phân bổ; lệch 180 dòng đều có nguyên nhân (`KHONG_THEO_DOI_NO` 174, `CHIA_KH_BH` 4, `KHONG_CO_PHAI_TRA` 2).
- Migrate đổi 7 bảng: 6 bảng tiền V2 + `cases_garage`. Khôi phục: nạp 9 bảng từ dump vào schema `garage_mig_bak`, trong một transaction `session_replication_role=replica` thay toàn bộ bảng tiền, `cases_garage` UPDATE theo id; diễn tập xong hash 173/173 bảng khớp bản gốc. Script: `src/v2/modules/cashflow-garage/scripts/restore-garage-migration.sh <dump> <tham số psql>`.
- Dry-run production lỗi kết nối Node: `.env.greenway-production` có `DB_SSL=false` nhưng URL `sslmode=require`, `data-source.ts` giữ `sslmode` nên `pg` kiểm chứng chỉ (tự ký) và từ chối. Anh cho phép: chạy bằng bản sao env trong scratchpad bỏ dòng `DB_SSL` (TLS không kiểm chứng chỉ, như app).
- Dry-run lần 1 (13:37–13:40): lệch trạng thái phiếu thu và 2 vụ `V2_TRU_THIEU` do kế toán nhập 3 phiếu thu V1 và job dự thu V1 đổi 2 phiếu ngay trong lúc chạy (READ COMMITTED đọc V1 ở nhiều thời điểm). Sửa: transaction `REPEATABLE READ`.
- Dry-run lần 2 (`REPEATABLE READ`): 937 phiếu khớp 100% theo loại/trạng thái; chi phí 169; 644 dòng nợ, đã trừ 2.822.029.379, số dư 1.695.934.927, 349 phân bổ; lệch 181 dòng đều có nguyên nhân. Chạy 2 phút 44 giây. CSV `verify-erp_greenway_production-all-20261217T064146-dry.csv`.
- Apply (2026-12-17 13:55, anh OK): backup `erp_greenway_production-before-apply-20261217-135501.dump` (16,9 MB); `--step=all --apply --confirm=erp_greenway_production` ĐÃ COMMIT: 939 phiếu LEGACY khớp 100%, chi phí 169, 644 dòng nợ, đã trừ 2.882.289.279, số dư 1.635.675.027, 352 phân bổ, 183 lệch đều có nguyên nhân. CSV `verify-erp_greenway_production-all-20261217T065515-apply.csv`.
- Phiếu nhập ở V1 sau 13:55 không tự sang V2; muốn cập nhật thì chạy lại `--step=all` (chỉ khi chưa ai nhập phiếu trên V2).

## ⏸️ Session Checkpoint
- Active Task: None (Story KINDU-4961 xong).
- Còn mở: erp-web production chưa sync (anh chốt chỉ sync API); smoke `garage-dashboard-v1-v2` trên staging cần dữ liệu V1 tháng hiện tại.
