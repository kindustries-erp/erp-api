---
description: Quy trình Git chuẩn Master-First & Branch Sync (Audit Guard, Test-First Guard, Knowledge Sync Guard, Push erp-master, Downstream Sync) trong ERP
---

# 🐙 ERP Git Workflow (`/erp-git-workflow`)

Workflow này hướng dẫn quy trình chuẩn và an toàn tuyệt đối cho mọi thao tác Git (Commit, Pull, Rebase, Push, Master-First Modification, Conflict Resolution, và Downstream Branch Sync) trong workspace ERP (`erp-api` và `erp-web`).

---

## 🛡️ Nguyên Tắc Cốt Lõi & Guardrails Bắt Buộc

1. **🌟 Master-First Modification Mandate (BẮT BUỘC MỌI THAY ĐỔI LÀM TRÊN `erp-master` TRƯỚC)**:
   - Mọi chỉnh sửa mã nguồn (tính năng mới, sửa lỗi / bugfix, refactoring, cấu hình) **BẮT BUỘC** phải được checkout, phát triển, kiểm thử và commit/push trên nhánh **`erp-master`** TRƯỚC TIÊN.
   - Tuyệt đối **NGHIÊM CẤM** sửa code trực tiếp hoặc commit trực tiếp trên các nhánh môi trường/khách hàng (`erp-greenway-production`, `erp-greenway-staging`, `erp-klotus-production`, `erp-klotus-staging`) mà không xuất phát từ `erp-master`.
2. **Sử dụng đường dẫn tương đối — Tuyệt đối KHÔNG chạy Git ở root workspace**:
   - Luôn `cd` vào repo con: `./erp-api` (Backend) hoặc `./erp-web` (Frontend).
3. **🛡️ Test-First Guard (Kiểm Thử Phân Tầng & Chống Chạy Lặp)**:
   - **Khi Commit**: Husky `pre-commit` tự động chạy `lint-staged` (< 2s). Chỉ test scoped các file thay đổi (`--findRelatedTests`), TUYỆT ĐỐI KHÔNG chạy full test suite cho mỗi commit nhỏ.
   - **Khi Push `erp-master`**: `pre-push` chạy `bun run type:check` (bypass: `SKIP_TESTS=1`). Full test/build/check:ci chạy trên GitHub CI (job `check`, `test`, `build`); CI của commit cuối phải xanh. Nếu chạy check CI ở local trước khi push, dùng `bun run check:ci:local` (giới hạn CPU/RAM qua `systemd-run` + `flock` + `nice`/`ionice`) thay vì `bun run check:ci`. `bun run verify:final` là lệnh local tùy chọn.
4. **🛡️ Module Knowledge Sync Guard**:
   - Khi có thay đổi DB Schema, DTOs, API Endpoints, Permissions hoặc Business Logic của module, **BẮT BUỘC** rà soát và cập nhật file `.agents/skills/modules/<module-name>/SKILL.md` trước khi commit.
5. **Không bao giờ ghi đè / làm mất code (No Override)**:
   - Nếu có local changes chưa commit, **BẮT BUỘC commit tạm trước khi pull/rebase**.
6. **Rebase First**:
   - Luôn dùng `git pull --rebase` trên cùng một nhánh để lịch sử commit tuyến tính, không tạo merge commit rác.
7. **Remote & Branch chuẩn**:
   - Remote: `github-industries` (fallback `origin`).
   - Main branch: `erp-master`.
8. **🔎 Audit Guard (BẮT BUỘC trước mọi commit và push)**:
   - Chạy `/erp-local-changes-audit` của đúng repo trên thay đổi local, theo mục "Chế độ trước commit" của workflow đó. Có FAIL thì sửa rồi audit lại phần đã sửa; hết FAIL mới commit và push.
   - Yêu cầu commit hoặc push của người dùng đã bao gồm đồng ý sửa lỗi audit nằm trong diff. Lỗi phải đổi nghiệp vụ, contract API, schema hoặc dữ liệu DB, hay tách file lớn ngoài diff thì dừng và hỏi.
   - Miễn: không có thay đổi local và mọi commit chờ push đã audit; merge `erp-master` xuống nhánh downstream không có conflict. Commit tạm trước khi pull/rebase thì audit trước khi push.
   - Sửa code sau khi audit thì audit lại phần vừa sửa. `--no-verify` và `SKIP_TESTS=1` không miễn bước này.

---

## 🧭 Kịch Bản 1: Quy Trình Commit Code (Luôn trên `erp-master`)

```mermaid
graph TD
    A["1. cd vào repo con (./erp-api hoặc ./erp-web)"] --> B["2. Xác nhận đang ở nhánh erp-master"]
    B --> C["3. git status -s & Review diff"]
    C --> D["4. 🔎 Audit Guard: /erp-local-changes-audit"]
    D --> D1{"Còn FAIL?"}
    D1 -- Có --> D2["Sửa rồi audit lại"]
    D2 --> D
    D1 -- Không --> E["5. 🛡️ Knowledge Sync: Cập nhật SKILL.md nếu sửa DB/API/DTO"]
    E --> F["6. 🧪 pre-commit tự chạy lint + test liên quan (không chạy full test)"]
    F --> G["7. git add file code + SKILL.md"]
    G --> H["8. git commit -m 'type(scope): message'"]
```

### Các bước thực hiện:

```bash
# Bước 1: Di chuyển vào repo con
cd ./erp-api # hoặc cd ./erp-web

# Bước 2: Đảm bảo đang ở erp-master
git checkout erp-master

# Bước 3: Kiểm tra trạng thái
git status -s
git diff

# Bước 4: Audit Guard: chạy /erp-local-changes-audit, sửa hết FAIL rồi mới đi tiếp

# Bước 5: Rà soát & cập nhật SKILL.md module tương ứng (nếu có đổi DB/API/Logic)
# file: .agents/skills/modules/<module-name>/SKILL.md

# Bước 6: Test nhanh các file thay đổi (Husky pre-commit đã tự động chạy lint-staged < 2s)
# Backend:
bunx jest --findRelatedTests <file>
# Frontend:
bunx vitest related <file> --run

# Bước 7: Stage files & Commit chuẩn Conventional Commits
git add <danh_sach_file>
git commit -m "feat(module): mô tả ngắn gọn nội dung thay đổi"
```

---

## 🧭 Kịch Bản 2: Quy Trình Pull Code Mới Nhất

```mermaid
graph TD
    P1["1. cd vào repo con & git status -s"] --> P2{"Còn Local Changes?"}
    P2 -- Có --> P3["2. Tự động Commit Local Changes trước"]
    P2 -- Không --> P4["3. Xác định Remote & Branch"]
    P3 --> P4
    P4 --> P5["4. git pull --rebase"]
    P5 --> P6{"Có Conflict không?"}
    P6 -- Có --> P7["5. Resolve conflict, typecheck & git rebase --continue"]
    P6 -- Không --> P8["6. Hoàn tất Pull an toàn"]
    P7 --> P8
```

### Các bước thực hiện:

```bash
cd ./erp-api # hoặc cd ./erp-web

# Bảo vệ local changes nếu có
if [ -n "$(git status -s)" ]; then
  git add -A
  git commit -m "chore: save local changes before pull rebase"
fi

CURRENT_BRANCH=$(git branch --show-current)
REMOTE_NAME=$(git remote | grep -w github-industries || echo "origin")

# Pull rebase
git pull --rebase $REMOTE_NAME $CURRENT_BRANCH

# Nếu có conflict:
# 1. Mở file conflict để sửa
# 2. bun run type:check (kiểm tra typecheck)
# 3. git add <resolved-files>
# 4. git rebase --continue
```

---

## 🧭 Kịch Bản 3: Quy Trình Push Code Trọn Gói Lên `erp-master`

```bash
# 1. Di chuyển vào repo con
cd ./erp-api # hoặc cd ./erp-web

# Đảm bảo đang ở erp-master
git checkout erp-master

REMOTE_NAME=$(git remote | grep -w github-industries || echo "origin")

# 2. Audit Guard: chạy /erp-local-changes-audit và sửa hết FAIL TRƯỚC khi chạy đoạn dưới
#    Lưu thay đổi; pre-commit tự chạy lint-staged + test liên quan
if [ -n "$(git status -s)" ]; then
  git add -A
  git commit -m "feat/fix/chore: mô tả thay đổi"
fi

# 3. Kéo code mới nhất về
git pull --rebase $REMOTE_NAME erp-master

# 4. Push lên remote erp-master (pre-push chạy type:check; full QC chạy trên GitHub CI)
git push $REMOTE_NAME erp-master

# 5. Theo dõi CI GitHub của commit vừa push; phải xanh trước khi sync nhánh khác
```

> **Nếu CI đỏ sau khi push**: sửa tiếp trên `erp-master`, commit fix rồi push lại. Không sync sang nhánh downstream và không push thêm thay đổi khác khi CI của `erp-master` còn đỏ.

---

## 🧭 Kịch Bản 4: Quy Trình Merge/Sync từ `erp-master` sang các nhánh khác

Sau khi các thay đổi trên `erp-master` đã được commit, kiểm thử và push thành công lên remote, quy trình đồng bộ sang các nhánh đích (`erp-greenway-production`, `erp-greenway-staging`, `erp-klotus-production`, `erp-klotus-staging`) được thực hiện như sau:

```mermaid
graph TD
    M1["1. Đảm bảo erp-master sạch & đã push lên remote"] --> M2["2. git checkout <target-branch>"]
    M2 --> M3["3. git pull --rebase github-industries <target-branch>"]
    M3 --> M4["4. git merge erp-master -m 'Merge erp-master into <target-branch>'"]
    M4 --> M5{"Có Conflict?"}
    M5 -- Có --> M6["5. Resolve conflict (Bảo vệ workflow/deploy configs riêng của nhánh đích)"]
    M5 -- Không --> M7["6. bun run type:check (pre-push chạy lại; CI sẽ chạy full QC)"]
    M6 --> M7
    M7 --> M8["7. git push github-industries <target-branch>"]
    M8 --> M9["8. git checkout erp-master (Quay lại nhánh chính)"]
```

### Các bước thực hiện:

```bash
# 1. Đảm bảo đang ở thư mục repo con
cd ./erp-api # hoặc cd ./erp-web

TARGET_BRANCH="erp-greenway-production" # Thay bằng nhánh cần đồng bộ
REMOTE_NAME=$(git remote | grep -w github-industries || echo "origin")

# 2. Đảm bảo erp-master đã sạch và được push
git checkout erp-master
git pull --rebase $REMOTE_NAME erp-master
git push $REMOTE_NAME erp-master

# 3. Chuyển sang nhánh mục tiêu và kéo mới nhất
git checkout $TARGET_BRANCH
git pull --rebase $REMOTE_NAME $TARGET_BRANCH

# 4. Merge từ erp-master sang nhánh mục tiêu
git merge erp-master -m "Merge erp-master into $TARGET_BRANCH"

# 5. Nếu có conflict:
# - Mở file sửa conflict
# - Lưu ý: Giữ nguyên các cấu hình deploy/CI/CD đặc thù của nhánh đích (ví dụ .github/workflows/, port cấu hình)
# - git add <resolved-files>
# - git commit -m "chore: resolve merge conflicts from erp-master"

# 6. Type-check trên nhánh đích (full QC chạy trên GitHub CI của nhánh đích)
bun run type:check

# 7. Đẩy lên remote để trigger CI/CD deployment của nhánh đích
git push $REMOTE_NAME $TARGET_BRANCH

# 8. Quay lại nhánh chính erp-master
git checkout erp-master
```

---

## ✅ Checklist Hoàn Tất

- [ ] Mọi thay đổi mã nguồn ban đầu được thực hiện và kiểm thử trên **`erp-master`**.
- [ ] Chạy lệnh Git bên trong `./erp-api` hoặc `./erp-web` (Không chạy ở workspace root).
- [ ] Không có file nhạy cảm (`.env`, secret) trong commit.
- [ ] **Audit Guard**: đã chạy `/erp-local-changes-audit` trên diff, đã sửa hết FAIL trước khi commit và push.
- [ ] Đã cập nhật file `SKILL.md` của module bị ảnh hưởng.
- [ ] `pre-commit` pass khi commit (lint + test liên quan).
- [ ] `pre-push` pass khi push (`type:check`).
- [ ] CI GitHub xanh trên commit cuối (check, test, build). Nếu đỏ: fix và push lại trên `erp-master` trước khi làm việc khác.
- [ ] Đã push thành công lên `github-industries erp-master`.
- [ ] (Nếu cần deploy các môi trường khác) Đã merge từ `erp-master` sang nhánh đích và push thành công.
- [ ] Workspace được chuyển trở lại nhánh `erp-master`.
