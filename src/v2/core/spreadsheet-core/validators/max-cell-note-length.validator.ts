import {
  registerDecorator,
  type ValidationArguments,
  type ValidationOptions,
} from 'class-validator';

/** Map ô `{ A1: { raw, note? } }`: mọi `note` phải là chuỗi dài không quá `maxLength`. */
export function MaxCellNoteLength(
  maxLength: number,
  validationOptions?: ValidationOptions,
) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      name: 'maxCellNoteLength',
      target: object.constructor,
      propertyName,
      constraints: [maxLength],
      options: validationOptions,
      validator: {
        validate(value: unknown, args: ValidationArguments): boolean {
          if (!value || typeof value !== 'object') return true;
          return Object.values(value as Record<string, unknown>).every(
            (cell) => {
              const note = (cell as { note?: unknown } | null)?.note;
              return (
                note === undefined ||
                (typeof note === 'string' && note.length <= args.constraints[0])
              );
            },
          );
        },
        defaultMessage(args: ValidationArguments): string {
          return `Ghi chú trong ô tối đa ${args.constraints[0]} ký tự`;
        },
      },
    });
  };
}
