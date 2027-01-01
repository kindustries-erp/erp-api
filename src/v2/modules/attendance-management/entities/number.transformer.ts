/** Cột numeric nhỏ (công, giờ) đọc ra number. */
export const NUMBER_TRANSFORMER = {
  to: (value: number | null | undefined) => value,
  from: (value: string | null) => (value === null ? null : Number(value)),
};
