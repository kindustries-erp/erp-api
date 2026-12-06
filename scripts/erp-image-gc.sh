#!/bin/sh
# Dọn image ERP cũ trên host Docker (Elite) sau mỗi lần deploy.
# Chỉ xoá tag cũ của ghcr.io/kindustries-erp/*; giữ: (1) image đang được container (kể cả đã dừng) tham chiếu,
# (2) KEEP bản mới nhất theo từng repository (để rollback). Không dùng `prune -a` để khỏi xoá image của stack khác.
# Dùng:  erp-image-gc.sh [--keep N] [--dry-run]      (mặc định KEEP=2, xoá thật)
# Cài trên Elite: /opt/stacks/erp-infra/bin/erp-image-gc.sh (bản sao từ file này); Komodo stack gọi qua post_deploy.
set -eu

KEEP=2
DRY=0
PREFIX="ghcr.io/kindustries-erp/"
while [ $# -gt 0 ]; do
  case "$1" in
    --keep) KEEP="$2"; shift 2 ;;
    --dry-run) DRY=1; shift ;;
    *) echo "unknown arg: $1" >&2; exit 2 ;;
  esac
done
case "$KEEP" in ''|*[!0-9]*) echo "--keep must be a number" >&2; exit 2 ;; esac

tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT

# ID đầy đủ của mọi image đang được container tham chiếu
docker ps -aq | xargs -r docker inspect --format '{{.Image}}' | sort -u > "$tmp/used"

# repo|tag|id|created  (chỉ image ERP, bỏ <none>)
docker image ls --no-trunc --format '{{.Repository}}|{{.Tag}}|{{.ID}}' \
  | grep "^${PREFIX}" | grep -v '|<none>|' \
  | while IFS='|' read -r repo tag id; do
      created="$(docker image inspect --format '{{.Created}}' "$id")"
      echo "$repo|$tag|$id|$created"
    done | sort -t'|' -k1,1 -k4,4r > "$tmp/all"

removed=0
prev=""; rank=0
while IFS='|' read -r repo tag id created; do
  if [ "$repo" != "$prev" ]; then prev="$repo"; rank=0; fi
  rank=$((rank + 1))
  if grep -qx "$id" "$tmp/used"; then echo "keep   (in use)  $repo:$tag"; continue; fi
  if [ "$rank" -le "$KEEP" ]; then echo "keep   (newest)  $repo:$tag"; continue; fi
  if [ "$DRY" = 1 ]; then echo "would remove    $repo:$tag"; removed=$((removed + 1)); continue; fi
  if docker rmi "$repo:$tag" >/dev/null 2>&1; then echo "removed         $repo:$tag"; removed=$((removed + 1))
  else echo "skip   (rmi failed) $repo:$tag"; fi
done < "$tmp/all"

echo "erp-image-gc: $removed image(s) $( [ "$DRY" = 1 ] && echo 'would be removed' || echo removed ), keep=$KEEP"
