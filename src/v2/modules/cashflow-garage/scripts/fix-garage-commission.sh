#!/usr/bin/env bash
# fix-garage-commission.sh — script một cửa sửa hoa hồng KGara (garage-kgara-commission).
#
#   bash src/v2/modules/debts-flow-garage/scripts/fix-garage-commission.sh <file env> <bước> [cờ]
#
# Thứ tự: preflight → backup → migrate → (deploy code mới) → reclassify → cases → split
#         → (kế toán điền danh sách kiểm) → import → ledger → verify
#
# Bước        | Ghi DB khi --apply                         | Hoàn tác
# preflight   | không                                      |
# backup      | không (pg_dump -Fc, kiểm pg_restore -l)    |
# migrate     | chạy migration chờ (--expect-pending)      | down() của migration
# reclassify  | đổi nội dung phiếu chi theo --file=<csv>   | reclassify --restore=<file>
# cases       | backfill cases_garage                      | cases-restore --file=<json>
# split       | khoản tự tách D12 (--expect-inserts/amount)| revert --batch=split-…
# import      | nạp file kế toán đã điền (--file=<xlsx>)   | revert --batch=import-…
# revert      | xóa mềm một batch (--batch=)               |
# ledger      | dựng lại sổ nợ (--expect-cases/payable)    | ledger-restore --file=<json>
# ledger-restore, cases-restore | khôi phục                |
# verify      | không: hoa hồng + bất biến cases-garage + đối soát sổ nợ
# source-check| không: so mốc (--save-baseline= / --baseline=) + báo giá, ngày so dữ liệu gốc KGara
#
# Mặc định DRY-RUN. Ghi cần --apply VÀ --confirm=<tên DB> ở MỌI DB (kể cả staging), kèm --expect-* lấy từ
# dry-run. File env là bắt buộc; không dùng .env trần.
set -euo pipefail

usage() {
  sed -n '2,24p' "$0" | sed 's/^# \{0,1\}//'
  exit 2
}

[[ $# -ge 2 ]] || usage
ENV_FILE="$1"
STEP="$2"
shift 2

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../../.." && pwd)"
cd "$ROOT"
[[ -f "$ENV_FILE" ]] || { echo "❌ Không thấy file env: $ENV_FILE" >&2; exit 2; }
[[ "$(basename "$ENV_FILE")" != ".env" ]] || { echo "❌ Không dùng .env trần; chỉ định .env.<tenant>-<stage>." >&2; exit 2; }

has_flag() { local f="$1"; shift; for a in "$@"; do [[ "$a" == "$f" || "$a" == "$f="* ]] && return 0; done; return 1; }
if has_flag --apply "$@" && ! has_flag --confirm "$@"; then
  echo "❌ --apply cần --confirm=<tên DB> (bắt buộc ở mọi DB)." >&2
  exit 2
fi

DIR="src/v2/modules/debts-flow-garage/scripts"
run() { TS_NODE_TRANSPILE_ONLY=1 node -r ts-node/register -r tsconfig-paths/register "$@"; }

case "$STEP" in
  preflight|backup|migrate|reclassify|split|import|revert|ledger|ledger-restore)
    run "$DIR/fix-garage-commission-$STEP.ts" "$ENV_FILE" "$@" ;;
  cases)          run scripts/backfill-cases-garage-quote-fields.ts "$ENV_FILE" "$@" ;;
  cases-restore)  run scripts/restore-cases-garage-backfill.ts "$ENV_FILE" "$@" ;;
  source-check)   run scripts/check-cases-garage-source.ts "$ENV_FILE" "$@" ;;
  verify)
    if has_flag --apply "$@"; then echo "❌ verify chỉ đọc, không nhận --apply." >&2; exit 2; fi
    status=0
    echo "===== 1/3 hoa hồng trên sổ nợ ====="
    run "$DIR/fix-garage-commission-verify.ts" "$ENV_FILE" "$@" || status=1
    echo "===== 2/3 bất biến cases-garage ====="
    run scripts/check-cases-garage-invariants.ts "$ENV_FILE" || status=1
    echo "===== 3/3 đối soát sổ nợ V1 ↔ V2 ====="
    run "$DIR/reconcile-garage-debts-ledger.ts" "$ENV_FILE" || status=1
    [[ $status -eq 0 ]] && echo "VERIFY PASS" || echo "VERIFY FAIL"
    exit $status ;;
  *) usage ;;
esac
