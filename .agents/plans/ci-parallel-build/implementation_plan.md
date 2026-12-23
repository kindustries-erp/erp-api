# Build image song song với test và lint (pipeline erp-master)

Plane: Story KINDU-5983, Task KINDU-5984, module `erp-api-ci-speed`.

## Thay đổi
- `build-and-push`: bỏ `needs: [check, test]`.
- `deploy`: `needs: [check, test, build-and-push]`.
- Downstream không có job test nên không sửa. Web giữ 6 shard.

## Verification
- actionlint trên file workflow.
- Run thật: check, test, build chạy song song; deploy chỉ bắt đầu khi cả ba xanh; so với 398s (run 51038627966).

## 🔎 Tiền lệ trên Plane
KINDU-5869, KINDU-5903 (Done): tạo Story mới, nối tiếp.

## Lưu ý
Test đỏ thì image vẫn lên GHCR (tag SHA và `latest`) nhưng không được deploy; compose lấy image theo SHA.

## Kết quả
- Commit `fffc6e8c`, run 51114048092 xanh: 217s (mốc 398s). Deploy bắt đầu sau khi check, test, build đều xong.
- Run này chỉ đổi workflow nên build ăn cache (api 87s, migrate 33s). Commit đổi code dự kiến khoảng 4–4,5 phút, chưa đo.
