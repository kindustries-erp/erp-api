import 'reflect-metadata';
import { readdirSync, statSync } from 'fs';
import { join } from 'path';
import {
  RBAC_ANY_PERMISSIONS_KEY,
  RBAC_PERMISSIONS_KEY,
} from '../decorators/require-permissions.decorator';
import { CoreRbacGuard } from './core-rbac.guard';

/**
 * Khóa hợp đồng RBAC của mọi controller Garage V2.
 * `CoreRbacGuard` cho qua mọi route không khai báo quyền (core-rbac.guard.ts), nên một route
 * mới thiếu `@RequirePermissions` / `@RequireAnyPermissions` sẽ hở âm thầm. Spec này dùng đúng
 * metadata mà guard đọc để chặn tình huống đó ngay ở CI.
 */
const MODULES_DIR = join(__dirname, '../../v2/modules');
const ROUTE_METHOD_KEY = 'method';
const CONTROLLER_PATH_KEY = 'path';
const GUARDS_KEY = '__guards__';

/** Controller công khai có chủ đích, không đi qua JWT/RBAC (ghi lý do) */
const PUBLIC_CONTROLLERS: Record<string, string> = {
  // Webhook Zalo: xác thực bằng chữ ký X-ZEvent-Signature trên body thô
  CustomerCarePublicController: 'zalo webhook, tự xác thực chữ ký',
};

function collectControllerFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      collectControllerFiles(full, out);
    } else if (
      name.endsWith('.controller.ts') &&
      !name.endsWith('.spec.ts') &&
      full.includes('garage')
    ) {
      out.push(full);
    }
  }
  return out;
}

function garageModuleDirs(): string[] {
  return readdirSync(MODULES_DIR)
    .filter((name) => name.includes('garage'))
    .map((name) => join(MODULES_DIR, name));
}

interface ControllerInfo {
  file: string;
  name: string;
  ctor: new (...args: never[]) => unknown;
}

function loadControllers(): ControllerInfo[] {
  const files = garageModuleDirs().flatMap((dir) =>
    collectControllerFiles(dir),
  );
  const result: ControllerInfo[] = [];
  for (const file of files) {
    const mod = require(file) as Record<string, unknown>;
    for (const [name, value] of Object.entries(mod)) {
      if (
        typeof value === 'function' &&
        Reflect.getMetadata(CONTROLLER_PATH_KEY, value) !== undefined
      ) {
        result.push({ file, name, ctor: value as ControllerInfo['ctor'] });
      }
    }
  }
  return result;
}

function routeHandlers(ctor: ControllerInfo['ctor']): string[] {
  return Object.getOwnPropertyNames(ctor.prototype).filter((key) => {
    if (key === 'constructor') return false;
    const handler = Object.getOwnPropertyDescriptor(ctor.prototype, key)
      ?.value as unknown;
    return (
      typeof handler === 'function' &&
      Reflect.getMetadata(ROUTE_METHOD_KEY, handler) !== undefined
    );
  });
}

function hasPermissionMetadata(
  ctor: ControllerInfo['ctor'],
  key: string,
): boolean {
  const handler = ctor.prototype[key] as object;
  return [RBAC_PERMISSIONS_KEY, RBAC_ANY_PERMISSIONS_KEY].some((metaKey) => {
    const onHandler = Reflect.getMetadata(metaKey, handler) as unknown[];
    const onClass = Reflect.getMetadata(metaKey, ctor) as unknown[];
    return (onHandler?.length ?? 0) > 0 || (onClass?.length ?? 0) > 0;
  });
}

describe('Garage V2: độ phủ RBAC của controller', () => {
  const controllers = loadControllers();

  it('tìm thấy controller garage để kiểm tra', () => {
    expect(controllers.length).toBeGreaterThan(20);
  });

  it.each(controllers.map((c) => [c.name, c] as const))(
    '%s dùng CoreRbacGuard (trừ controller công khai đã khai báo)',
    (name, controller) => {
      if (PUBLIC_CONTROLLERS[name]) return;
      const guards = (Reflect.getMetadata(GUARDS_KEY, controller.ctor) ??
        []) as unknown[];
      expect(guards).toContain(CoreRbacGuard);
    },
  );

  it.each(controllers.map((c) => [c.name, c] as const))(
    '%s: mọi route khai báo quyền',
    (name, controller) => {
      if (PUBLIC_CONTROLLERS[name]) return;
      const handlers = routeHandlers(controller.ctor);
      expect(handlers.length).toBeGreaterThan(0);
      const missing = handlers.filter(
        (key) => !hasPermissionMetadata(controller.ctor, key),
      );
      expect(missing).toEqual([]);
    },
  );

  it('danh sách controller công khai chỉ gồm controller thật sự tồn tại', () => {
    const names = controllers.map((c) => c.name);
    for (const publicName of Object.keys(PUBLIC_CONTROLLERS)) {
      expect(names).toContain(publicName);
    }
  });
});
