import { describe, expect, it } from 'bun:test';
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  API_CORE_KINDS,
  CORE_TIERS,
  KIND_TIERS,
  TIER_STYLE,
  buildApiCoreData,
} from './apiCoreData.mjs';
import { coreFileMap } from './apiCoreFiles.mjs';
import { buildCoreManifest, manifestJson } from './apiCoreManifest.mjs';

const engineAnswers = {
  familyInput: 'customer-claims',
  entityInput: 'CustomerClaim',
  kindInput: 'engine',
  tierInput: 'data',
};
const abstractAnswers = {
  familyInput: 'procurement-orders',
  entityInput: 'PurchaseOrder',
  kindInput: 'abstract-services',
  tierInput: 'data',
};
const orchestratorAnswers = {
  familyInput: 'procurement',
  entityInput: 'ProcurementFlow',
  kindInput: 'orchestrator',
  tierInput: 'flows',
};

describe('buildApiCoreData', () => {
  it('chuẩn hóa họ engine vào src/v2/core/<tầng>/<tên>', () => {
    const data = buildApiCoreData(engineAnswers);
    expect(data.coreDir).toBe('src/v2/core/data/customer-claims');
    expect(data.family).toBe('data/customer-claims');
    expect(data.name).toBe('customer-claims');
    expect(data.tier).toBe('data');
    expect(data.style).toBe('data');
    expect(data.kind).toBe('engine');
    expect(data.familyPascal).toBe('CustomerClaims');
    expect(data.baseEntity).toBe('BaseCustomerClaimEntity');
    expect(data.serviceClass).toBe('BaseCustomerClaimsEngineService');
    expect(data.serviceFile).toBe('base-customer-claims-engine.service');
    // Lõi base không có module Nest, không đăng ký provider
    expect(data.moduleClass).toBeNull();
    expect(data.moduleProviders).toBe('');
    expect(data.serviceTemplateDir).toBe('core-engine');
  });

  it('chuẩn hóa họ abstract-services', () => {
    const data = buildApiCoreData(abstractAnswers);
    expect(data.serviceClass).toBe('AbstractPurchaseOrderCommandService');
    expect(data.serviceFile).toBe('abstract-purchase-order-command.service');
    expect(data.serviceTemplateDir).toBe('workflow-common');
    expect(data.moduleProviders).toBe('');
  });

  it('từ chối tên họ không phải kebab-case hoặc còn hậu tố -core', () => {
    for (const familyInput of ['CustomerClaims', '', 'customer-claims-core']) {
      expect(() => buildApiCoreData({ ...engineAnswers, familyInput })).toThrow(
        /Tên họ/,
      );
    }
  });

  it('từ chối entity không phải PascalCase', () => {
    expect(() =>
      buildApiCoreData({ ...engineAnswers, entityInput: 'customer_claim' }),
    ).toThrow(/Tên entity/);
  });

  it('từ chối kiểu service lạ', () => {
    expect(() =>
      buildApiCoreData({ ...engineAnswers, kindInput: 'facade' }),
    ).toThrow(/Kiểu service/);
    expect(API_CORE_KINDS).toEqual([
      'engine',
      'abstract-services',
      'orchestrator',
    ]);
  });

  it('kiểu service phải nằm đúng tầng (orchestrator chỉ ở flows, không lõi nào ở platform)', () => {
    expect(() =>
      buildApiCoreData({ ...orchestratorAnswers, tierInput: 'data' }),
    ).toThrow(/chỉ đặt ở tầng: flows/);
    expect(() =>
      buildApiCoreData({ ...engineAnswers, tierInput: 'platform' }),
    ).toThrow(/tầng/);
    expect(() =>
      buildApiCoreData({ ...engineAnswers, tierInput: 'tầng-lạ' }),
    ).toThrow(/tầng/);
    for (const tiers of Object.values(KIND_TIERS)) {
      expect(tiers.every((tier) => CORE_TIERS.includes(tier))).toBe(true);
    }
  });
});

describe('coreFileMap', () => {
  it('sinh đủ 7 file (không có module lõi) trong thư mục của họ, contract đặt theo tên lá', () => {
    const files = coreFileMap(buildApiCoreData(engineAnswers));
    expect(files).toHaveLength(7);
    for (const { path } of files) {
      expect(path.startsWith('src/v2/core/data/customer-claims/')).toBe(true);
    }
    const paths = files.map((f) => f.path);
    expect(paths).toContain(
      'src/v2/core/data/customer-claims/contracts/customer-claims.contract.ts',
    );
    expect(paths.some((p) => p.endsWith('.module.ts'))).toBe(false);
  });

  it('chọn đúng template theo kiểu service', () => {
    const engine = coreFileMap(buildApiCoreData(engineAnswers)).map(
      (f) => f.template,
    );
    const abstract = coreFileMap(buildApiCoreData(abstractAnswers)).map(
      (f) => f.template,
    );
    expect(engine).toContain('core-engine/service.ts.hbs');
    expect(abstract).toContain('workflow-common/service.ts.hbs');
    expect(abstract).toContain('workflow-common/contract.ts.hbs');
    expect(abstract).not.toContain('core-engine/service.ts.hbs');
  });
});

describe('core.manifest.json', () => {
  it('ghi tier, style theo tầng, serviceKind và tên lá cho permissionPattern', () => {
    const manifest = buildCoreManifest(buildApiCoreData(abstractAnswers));
    expect(manifest).toMatchObject({
      schemaVersion: 1,
      layer: 'api',
      tier: 'data',
      family: 'data/procurement-orders',
      style: 'data',
      serviceKind: 'abstract-services',
      barrel: 'src/v2/core/data/procurement-orders/index.ts',
      module: null,
      moduleFile: null,
      permissionPattern: 'procurement-orders',
    });
    expect(manifest.baseClasses.entity).toBe('BasePurchaseOrderEntity');
    expect(manifest.baseClasses.contract).toBe('BasePurchaseOrderContract');
  });

  it('manifestJson là JSON hợp lệ và kết thúc bằng xuống dòng', () => {
    const json = manifestJson(buildApiCoreData(engineAnswers));
    expect(json.endsWith('\n')).toBe(true);
    expect(JSON.parse(json).family).toBe('data/customer-claims');
  });

  it('các kiểu không phải orchestrator có entity và createDto', () => {
    const manifest = buildCoreManifest(buildApiCoreData(engineAnswers));
    expect(Object.keys(manifest.baseClasses)).toEqual([
      'entity',
      'createDto',
      'contract',
      'service',
    ]);
  });
});

describe('bố cục thật của src/v2/core', () => {
  it('chỉ có 4 thư mục tầng, khớp CORE_TIERS và TIER_STYLE', () => {
    const coreRoot = join(
      dirname(fileURLToPath(import.meta.url)),
      '..',
      'src/v2/core',
    );
    const dirs = readdirSync(coreRoot, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort();
    expect(dirs).toEqual([...CORE_TIERS].sort());
    expect(Object.keys(TIER_STYLE).sort()).toEqual([...CORE_TIERS].sort());
  });
});

describe('kiểu orchestrator (khung luồng, không entity)', () => {
  it('đặt tên service và file theo tên luồng, không sinh entity hay DTO', () => {
    const data = buildApiCoreData(orchestratorAnswers);
    expect(data.coreDir).toBe('src/v2/core/flows/procurement');
    expect(data.style).toBe('flow');
    expect(data.orchestrator).toBe(true);
    expect(data.serviceClass).toBe('AbstractProcurementFlowService');
    expect(data.serviceFile).toBe('abstract-procurement-flow.service');
    expect(data.serviceTemplateDir).toBe('core-orchestrator');
    expect(data.baseContract).toBe('ProcurementFlowEventPort');
    expect(data.baseEntity).toBeNull();
    expect(data.baseCreateDto).toBeNull();
  });

  it('chỉ sinh 5 file: contract, barrel, manifest, service, spec', () => {
    const files = coreFileMap(buildApiCoreData(orchestratorAnswers));
    expect(files.map((f) => f.path)).toEqual([
      'src/v2/core/flows/procurement/contracts/procurement.contract.ts',
      'src/v2/core/flows/procurement/index.ts',
      'src/v2/core/flows/procurement/core.manifest.json',
      'src/v2/core/flows/procurement/services/abstract-procurement-flow.service.ts',
      'src/v2/core/flows/procurement/services/abstract-procurement-flow.service.spec.ts',
    ]);
    const templates = files.map((f) => f.template);
    expect(templates).toContain('core-orchestrator/service.ts.hbs');
    expect(
      templates.some((t) => t.includes('entity') || t.includes('create-dto')),
    ).toBe(false);
  });

  it('manifest: serviceKind orchestrator, chỉ contract và service, chỉ cần thư mục services', () => {
    const manifest = buildCoreManifest(buildApiCoreData(orchestratorAnswers));
    expect(manifest.style).toBe('flow');
    expect(manifest.serviceKind).toBe('orchestrator');
    expect(manifest.baseClasses).toEqual({
      contract: 'ProcurementFlowEventPort',
      service: 'AbstractProcurementFlowService',
    });
    expect(manifest.requiredModuleFiles).toEqual(['services']);
    expect(manifest.module).toBeNull();
  });
});
