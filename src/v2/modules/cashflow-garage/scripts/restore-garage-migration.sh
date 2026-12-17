#!/usr/bin/env bash
# Khôi phục bảng tiền V2 garage + cases_garage từ dump `pg_dump -Fc` chụp ngay trước migrate-garage-v1-to-v2 (KINDU-4961).
# Dùng: restore-garage-migration.sh <dump> <tham số kết nối psql...>
# Bảng tiền: thay toàn bộ; cases_garage: UPDATE theo id (giữ vụ việc mới sync sau migrate). Một transaction,
# session_replication_role=replica để bỏ qua FK/trigger. Đã diễn tập 2026-12-17 trên bản sao production: hash 173/173 bảng khớp.
set -euo pipefail
DUMP="$1"; shift
PSQL=(psql "$@" -v ON_ERROR_STOP=1 -qAt)
MONEY="cashflow_partners_garage cashflow_vouchers_garage commission_settlements_garage debt_allocations_garage debts_garage operating_expenses_garage cashflow_voucher_case_splits_garage case_invoice_links_garage"
ALL="$MONEY cases_garage"
"${PSQL[@]}" -c "drop schema if exists garage_mig_bak cascade; create schema garage_mig_bak;"
for t in $ALL; do "${PSQL[@]}" -c "create table garage_mig_bak.$t (like public.$t including defaults);"; done
TARGS=(); for t in $ALL; do TARGS+=(-t "$t"); done
/usr/lib/postgresql/16/bin/pg_restore --data-only "${TARGS[@]}" -f - "$DUMP" | sed -E 's/^COPY public\./COPY garage_mig_bak./' | "${PSQL[@]}"
{
  echo "begin; set local session_replication_role = replica;"
  for t in $MONEY; do echo "delete from public.$t; insert into public.$t select * from garage_mig_bak.$t;"; done
  cols=$("${PSQL[@]}" -c "select string_agg(format('%I = b.%I', column_name, column_name), ', ') from information_schema.columns where table_schema='public' and table_name='cases_garage' and column_name<>'id'")
  echo "update public.cases_garage c set $cols from garage_mig_bak.cases_garage b where b.id = c.id;"
  echo "commit;"
} | "${PSQL[@]}"
"${PSQL[@]}" -c "drop schema garage_mig_bak cascade;"
echo "RESTORED"
