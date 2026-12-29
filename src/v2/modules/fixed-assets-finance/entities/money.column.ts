/** numeric(18,2) đọc ra number: tiền đồng nằm trong khoảng số nguyên an toàn. */
export const MONEY_COLUMN = {
  type: 'numeric',
  precision: 18,
  scale: 2,
  transformer: {
    to: (value: number | null | undefined) => value,
    from: (value: string | null) => (value === null ? null : Number(value)),
  },
} as const;
