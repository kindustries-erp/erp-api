import {
  registerDecorator,
  type ValidationArguments,
  type ValidationOptions,
} from 'class-validator';

/** Chặn payload JSON vượt `maxBytes` (đo theo UTF-8 sau `JSON.stringify`). */
export function MaxJsonPayloadBytes(
  maxBytes: number,
  validationOptions?: ValidationOptions,
) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      name: 'maxJsonPayloadBytes',
      target: object.constructor,
      propertyName,
      constraints: [maxBytes],
      options: validationOptions,
      validator: {
        validate(value: unknown, args: ValidationArguments): boolean {
          if (value === undefined || value === null) return true;
          try {
            return (
              Buffer.byteLength(JSON.stringify(value), 'utf8') <=
              args.constraints[0]
            );
          } catch {
            return false;
          }
        },
        defaultMessage(args: ValidationArguments): string {
          return `Dữ liệu bảng tính vượt quá giới hạn ${args.constraints[0]} bytes`;
        },
      },
    });
  };
}
