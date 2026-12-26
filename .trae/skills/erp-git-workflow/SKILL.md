---
name: erp-git-workflow
description: "Quy trình chuẩn cho thao tác Git (commit, pull, push, rebase resolve) trong workspace ERP (erp-api và erp-web). Hỗ trợ relative paths đa workspace, tự động commit local changes trước khi pull rebase, bắt buộc chạy erp-local-changes-audit và sửa lỗi, chạy unit tests và fix lỗi trước khi commit/push, và quy trình commit -> pull --rebase -> resolve -> push an toàn."
---

<!-- GENERATED FILE - DO NOT EDIT. Nguồn canonical (skill): .agents/skills/erp-git-workflow/SKILL.md -->

Đọc toàn bộ và làm theo skill canonical tại `.agents/skills/erp-git-workflow/SKILL.md` (đường dẫn tính từ thư mục chứa `.trae/`) trước khi thực hiện công việc.
Đọc thêm toàn bộ resource (references/, scripts/, assets/) nằm cạnh nguồn canonical khi tài liệu yêu cầu.
Không sửa stub generated này; sửa nguồn canonical trong .agents/ rồi chạy /sync-agents.
