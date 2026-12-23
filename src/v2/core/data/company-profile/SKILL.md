# `company-profile-core` (V2 Core — Base-only)

Lõi nền dùng chung cho hồ sơ tổ chức / doanh nghiệp (`src/v2/core/data/company-profile/`).

## Đánh giá Use Case Đa Ngành

| Trường                                             | Doanh nghiệp ERP                                       | Chuỗi Garage / Phòng khám / Spa               | Đơn vị vận hành SaaS / Tenant           | Kết luận                              |
| :------------------------------------------------- | :----------------------------------------------------- | :-------------------------------------------- | :-------------------------------------- | :------------------------------------ |
| `companyName`, `shortName`, `logo`                 | Tên pháp nhân, tên ngắn cạnh logo shell, logo in phiếu | Tên cơ sở, tên ngắn trên header, logo         | Tên tenant, brand label, avatar tổ chức | Lõi                                   |
| `taxCode`, `address`, `mobiPhone`, `email`, `note` | MST, địa chỉ, SĐT, email, ghi chú                      | MST/giấy phép, địa chỉ, hotline, email, mô tả | Thông tin liên hệ & ghi chú vận hành    | Lõi                                   |
| `extraData` (`jsonb`)                              | Tham số mở rộng                                        | Giờ mở cửa, link website                      | Metadata riêng từng tenant              | Lõi (`CoreBaseEntity`)                |
| `gdtPortal*`                                       | Đồng bộ hóa đơn Tổng cục Thuế VN                       | Không dùng                                    | Không dùng                              | Ngoài lõi (bảng `company_profile` cũ) |
