/** Giới hạn kích thước cấu hình bảng (AC-4). Hào phóng để FE không mất lưu lặng lẽ. */
export const TABLE_PREFERENCE_LIMITS = {
  tableIdMax: 200,
  tableIdPrefixMax: 100,
  customViewsMax: 50,
  customFiltersMax: 50,
  pinnedFiltersMax: 50,
  leadInfoMax: 10,
  filterQueryFieldMax: 4000,
  orderMax: 300,
  orderItemMax: 100,
  recordKeysMax: 300,
  labelMax: 200,
  keyMax: 100,
} as const;
