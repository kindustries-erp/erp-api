# Áp phần tăng tốc CI xuống pipeline greenway/klotus (erp-api + erp-web)

Track: N/A (chỉ sửa workflow CI, không đổi code chạy)
Plane: Story KINDU-5903 (task 5904–5908), module `erp-api-ci-speed`. Trạng thái: DONE
Bản chốt sau OK: `erp/erp-api/.agents/plans/downstream-ci-speed/implementation_plan.md`

## Context
KINDU-5869 đã tăng tốc pipeline `erp-master`. Còn 8 pipeline downstream chạy cấu hình cũ. Em đo lần sync hôm nay:

| Pipeline | Tổng | Chỗ chậm |
| :--- | :--- | :--- |
| API (4 nhánh) | 5m30s–6m40s | build 2 image nối tiếp ~4m30s, deploy ~2m |
| Web (4 nhánh) | ~3m | chỉ build image + deploy, không có test |

Vì vậy phần đáng làm nằm ở pipeline API, cụ thể là cho build 2 image song song. Web hầu như không còn gì để cắt.

Cả 4 file workflow downstream đều có sẵn trên `erp-master`: `.github/workflows/pipeline-erp-{greenway,klotus}-{staging,production}.yml`. Em sẽ sửa trên `erp-master` rồi sync xuống như mọi lần. Mỗi nhánh chỉ chạy file của chính nó, nên sửa trên master không làm pipeline nào chạy sớm.

## Thay đổi

**API, sửa cả 4 file:**
1. Tách job `build-and-push` thành matrix `api` và `migrate` theo đúng mẫu ở `erp-api/.github/workflows/pipeline-erp-master.yml` (job `build-and-push`):
   - Mỗi image một cache scope: `scope=api`, `scope=migrate`.
   - Default branch của repo là `erp-master`, nên lần build đầu ở downstream vẫn đọc được cache của master.
   - `fail-fast: true`. Output `sha` giữ nguyên, nên job deploy không phải sửa.
   - Giữ tên image riêng của từng nhánh (`env.IMAGE_NAME` và `MIGRATE_IMAGE_NAME`) trong `matrix.image.repo`.
2. Thêm path filter bỏ qua thay đổi chỉ có docs: `.agents/**`, `.claude/**`, `.codex/**`, `.trae/**`, `**/*.md`, trừ `.agents/skills/db-migrate/scripts/**`. Viết thành list thường, không dùng anchor. Như vậy một lần sync chỉ có tri thức agent sẽ không deploy lại production.

**Web, sửa cả 4 file:**
- Chỉ thêm path filter như master (`.dockerignore` đã loại `.agents/` và `*.md`).

**Giữ nguyên:**
- Concurrency hiện tại. Run-level đã xếp hàng khi push và không hủy, an toàn cho production.
- Các job test đang comment.
- Toàn bộ các bước deploy, migration gate, secret, host, port.

## Task Breakdown
- [x] **1.1.1 API: sửa 4 workflow downstream** (matrix + path filter)
  - Verification: chạy actionlint qua `docker run --rm -v "$PWD:/repo" -w /repo rhysd/actionlint:latest` trên 4 file.
  - Diff từng file so với bản cũ chỉ được khác phần `on:` và job `build-and-push`.
- [x] **1.1.2 Web: sửa 4 workflow downstream** (path filter)
  - Verification: actionlint như trên.
- [x] **1.2.1 Commit và push `erp-master` cho cả 2 repo** theo `/erp-git-workflow`
  - Verification: CI master xanh. Pipeline master có chạy, vì path `.github/**` không bị lọc.
- [x] **1.2.2 Sync xuống 4 nhánh** bằng `erp/.agents/scripts/sync-branch.sh <branch> --push`, theo thứ tự greenway-staging → greenway-production → klotus-staging → klotus-production
  - Mỗi nhánh phải chờ CI xanh rồi mới sang nhánh tiếp theo.
  - Lần sync này deploy lại production với đúng code đang chạy; chỉ phần workflow thay đổi.
  - Migration gate vẫn chạy, nhưng không còn migration mới.
  - Verification: 8 run xanh. Ghi lại thời gian job build API so với ~4m30s trước đó.
- [x] **1.3.1 Tri thức và Plane**
  - Thêm 1 dòng vào mục CI của skill `erp-api-truth` và `erp-web-truth`, ghi downstream đã có matrix và path filter. Chạy `validate-agent-system.sh` và giữ dưới mức trần byte.
  - Story Done, kèm comment liệt kê commit, run và thời gian.

## Verification end-to-end
- `gh run list --branch <nhánh>`: có 8 run success sau sync.
- `gh run view <id> --json jobs`: thấy 2 job `Build & Push image (api|migrate)` chạy song song.
- Deploy production vẫn qua migration gate rồi verify endpoint (HTTP 401/200).

## Rủi ro
- Build song song có thể chạy lâu hơn một chút ở lần đầu nếu cache master không trùng layer. Từ các lần sau sẽ nhanh.
- Nếu 1.2.2 hỏng giữa chừng, revert commit workflow trên master rồi sync lại. Image và dữ liệu không bị ảnh hưởng.

## Kết quả (2026-12-22)
- erp-master: API `45a823e1` (run 50995428936), web `a3b64a32` (run 50995458526), xanh.
- 8 run downstream xanh. Build API ~60–65s (trước ~4m30s); pipeline API 2m30s–3m45s (trước 5m30s–6m40s); web 1–1.5 phút.

| Nhánh | API commit (run) | Web commit (run) |
| :--- | :--- | :--- |
| greenway-staging | e2d1f1fb (50996641313) | 0f0bad6c (50996697222) |
| greenway-production | 8f82203f (50997195347) | d96806f9 (50997248992) |
| klotus-staging | 410e490d (50997952749) | 50cb9daf (50998005901) |
| klotus-production | 6b5d9dad (50998539049) | 0560d15c (50998595988) |

- AFFiNE: mục mới cuối `[ERP] erp-greenway-cicd-runbook` (`-9BXh7S-zp`).

## ⏸️ Session Checkpoint
- **Active Task**: None (hoàn tất)
