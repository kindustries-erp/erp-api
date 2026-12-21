import { toKebab, toPascal, toSnake } from './apiV2Data.mjs';

/** Kiểu lõi điều phối nhiều module: không entity, không bảng, chỉ có port và khung transaction + sự kiện sau commit. */
export const ORCHESTRATOR_KIND = 'orchestrator';

/**
 * Ba kiểu service lõi (`serviceKind` trong manifest): `engine` (Engine service, như goods-receipts/invoices),
 * `abstract-services` (họ chứng từ có vòng đời, như procurement-orders) và `orchestrator` (điều phối, không entity).
 */
export const API_CORE_KINDS = ['engine', 'abstract-services', ORCHESTRATOR_KIND];

/** Bốn tầng của `src/v2/core` và `style` tương ứng trong manifest (khớp `src/v2/v2-layer-boundary.spec.ts`). */
export const CORE_TIERS = ['platform', 'engines', 'data', 'flows'];
export const TIER_STYLE = { platform: 'platform', engines: 'engine', data: 'data', flows: 'flow' };

/** Tầng hợp lệ theo kiểu service: orchestrator là khung luồng nên chỉ nằm ở `flows`. */
export const KIND_TIERS = {
  engine: ['engines', 'data'],
  'abstract-services': ['data', 'flows'],
  [ORCHESTRATOR_KIND]: ['flows'],
};

const NAME_PATTERN = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
const ENTITY_PATTERN = /^[A-Za-z][A-Za-z0-9]*$/;

/**
 * Chuẩn hóa đầu vào của generator `api-core`: lõi nằm ở `src/v2/core/<tầng>/<tên>`, tên không có hậu tố `-core`.
 * Ném lỗi khi đầu vào sai để plop dừng trước khi ghi file nào.
 */
export function buildApiCoreData(answers) {
  const name = String(answers.familyInput ?? '').trim();
  const entity = String(answers.entityInput ?? '').trim();
  const kind = String(answers.kindInput ?? '').trim();
  const tier = String(answers.tierInput ?? '').trim();

  if (!NAME_PATTERN.test(name) || /-core$/.test(name)) {
    throw new Error(`Tên họ không hợp lệ: "${name}" (kebab-case, không hậu tố -core, ví dụ: customer-claims)`);
  }
  if (!ENTITY_PATTERN.test(entity)) {
    throw new Error(`Tên entity không hợp lệ: "${entity}" (PascalCase, ví dụ: CustomerClaim)`);
  }
  if (!API_CORE_KINDS.includes(kind)) {
    throw new Error(`Kiểu service không hợp lệ: "${kind}". Chọn một trong: ${API_CORE_KINDS.join(', ')}`);
  }
  if (!KIND_TIERS[kind].includes(tier)) {
    throw new Error(`Kiểu "${kind}" chỉ đặt ở tầng: ${KIND_TIERS[kind].join(', ')} (đang chọn "${tier}")`);
  }
  const base = name;
  const family = `${tier}/${name}`;

  const familyPascal = toPascal(base);
  const entityKebab = toKebab(entity);
  const orchestrator = kind === ORCHESTRATOR_KIND;
  // Orchestrator: `entity` là tên luồng (vd ProcurementFlow), không sinh entity, DTO hay bảng
  const serviceFile = orchestrator
    ? `abstract-${entityKebab}.service`
    : kind === 'engine'
      ? `base-${base}-engine.service`
      : `abstract-${entityKebab}-command.service`;
  const serviceClass = orchestrator
    ? `Abstract${entity}Service`
    : kind === 'engine'
      ? `Base${familyPascal}EngineService`
      : `Abstract${entity}CommandService`;

  return {
    family,
    name,
    base,
    tier,
    familyPascal,
    entity,
    entityKebab,
    style: TIER_STYLE[tier],
    kind,
    orchestrator,
    coreDir: `src/v2/core/${family}`,
    baseEntity: orchestrator ? null : `Base${entity}Entity`,
    baseCreateDto: orchestrator ? null : `BaseCreate${entity}Dto`,
    // Orchestrator: hợp đồng là cổng sự kiện (EventPort), không phải hợp đồng entity
    baseContract: orchestrator ? `${entity}EventPort` : `Base${entity}Contract`,
    serviceClass,
    serviceFile,
    // Lõi chỉ là base để kế thừa: không có module Nest, không provider.
    // Lớp cụ thể do module con kế thừa và tự đăng ký (xem plop-templates/*-common/module.ts.hbs).
    moduleProviders: '',
    moduleClass: null,
    moduleFile: null,
    serviceTemplateDir: orchestrator ? 'core-orchestrator' : kind === 'engine' ? 'core-engine' : 'workflow-common',
    // Hằng bảng chuyển trạng thái và tiền tố tên file, ví dụ PROCUREMENT_ORDER_TRANSITIONS
    entityUpperSnake: toSnake(entity).toUpperCase(),
  };
}
