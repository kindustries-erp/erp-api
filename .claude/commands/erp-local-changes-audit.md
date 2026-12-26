---
description: "Kiểm tra thay đổi local của erp-api có tuân thủ erp-api-structure không. Nếu chưa đạt thì lập plan enhance và fix theo /erp-plan và dừng chờ OK; riêng khi chạy trước commit/push thì sửa luôn lỗi trong diff."
---

<!-- GENERATED FILE - DO NOT EDIT. Sửa nguồn .agents/workflows/erp-local-changes-audit.md, rồi chạy /sync-agents. -->

Please read and strictly execute the workflow defined in:
`.agents/workflows/erp-local-changes-audit.md` (đường dẫn tính từ thư mục chứa `.claude/`)

Follow all principles, delivery sequence (DB -> API -> UI -> QC), task breakdowns, Plan-First gates, and verification rules defined in that document.

## Chỉ Claude Code: review bổ sung bằng `code-review`

Bước này chỉ áp dụng khi chạy trong Claude Code. Agent khác bỏ qua hoàn toàn.

1. Chỉ chạy khi repo đang có thay đổi local (`git diff --stat` không rỗng) trong đúng repo con. Nếu không có diff thì ghi "code-review: không có diff" và bỏ qua.
2. Gọi skill `code-review` trên diff hiện tại, chỉ đọc: không `--fix`, không `--comment`, không `ultra`, không mức `max`. Dùng mức mặc định.
3. Thêm mục "Review bổ sung (code-review)" vào cuối báo cáo, liệt kê finding đã xác minh kèm `file#dòng`. Nếu skill không khả dụng hoặc không chạy được thì ghi "chưa chạy" và lý do.
4. Bước review không tự sửa code. Finding là đầu vào cho bước đánh giá của workflow này; việc có sửa hay không theo quy định của workflow (với `erp-local-changes-audit`: mục "Chế độ trước commit").
