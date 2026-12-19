'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  STORAGE_KEY,
  MAX_VOUCHERS,
  DEFAULT_CONFIG,
  MAX_DISCOUNT_PRESETS,
  FIXED_DISCOUNT_PRESETS,
  parseNonNegativeInt,
  normalizeDiscountPercent,
  buildDefaultVoucherName,
  normalizeVoucher,
  normalizeConfig
} = require('../src/shared/config.js');

test('exposes expected storage key, presets, and default v2 config', () => {
  assert.equal(STORAGE_KEY, 'svpConfig');
  assert.equal(MAX_VOUCHERS, 20);
  assert.equal(DEFAULT_CONFIG.enabled, true);
  assert.equal(DEFAULT_CONFIG.targetBudget, 0);
  assert.equal(DEFAULT_CONFIG.includeShopVouchers, true);
  assert.equal(DEFAULT_CONFIG.vouchers.length, 4);
  assert.equal(DEFAULT_CONFIG.vouchers[0].enabled, true);
  assert.equal(DEFAULT_CONFIG.vouchers[1].enabled, false);
  assert.deepEqual(
    MAX_DISCOUNT_PRESETS.map((p) => p.value),
    [0, 100000, 300000, 500000, 1000000]
  );
  assert.deepEqual(
    FIXED_DISCOUNT_PRESETS.map((p) => p.value),
    [15000, 30000, 50000, 100000]
  );
});

test('parseNonNegativeInt handles numbers, formatted strings, and invalid values', () => {
  assert.equal(parseNonNegativeInt(100000), 100000);
  assert.equal(parseNonNegativeInt(100000.6), 100001);
  assert.equal(parseNonNegativeInt('300.000'), 300000);
  assert.equal(parseNonNegativeInt('1,000,000'), 1000000);
  assert.equal(parseNonNegativeInt(-500), 0);
  assert.equal(parseNonNegativeInt('-100'), 0);
  assert.equal(parseNonNegativeInt('', 0), 0);
  assert.equal(parseNonNegativeInt('abc', 5000), 5000);
  assert.equal(parseNonNegativeInt(NaN, 0), 0);
});

test('normalizeDiscountPercent clamps to 0..100 and supports decimal comma', () => {
  assert.equal(normalizeDiscountPercent(20), 20);
  assert.equal(normalizeDiscountPercent('12,5'), 12.5);
  assert.equal(normalizeDiscountPercent(-5), 0);
  assert.equal(normalizeDiscountPercent(150), 100);
  assert.equal(normalizeDiscountPercent(''), 20);
  assert.equal(normalizeDiscountPercent(NaN), 20);
  assert.equal(normalizeDiscountPercent(15.678), 15.68);
});

test('normalizeVoucher builds fallback names, clamps long names, and validates type', () => {
  assert.equal(buildDefaultVoucherName({ type: 'percent', discountPercent: 15 }), 'Mã -15%');
  assert.equal(buildDefaultVoucherName({ type: 'fixed', discountAmount: 30000 }), 'Giảm 30k');

  const fixed = normalizeVoucher({
    id: 'f1',
    type: 'fixed',
    discountAmount: '50.000',
    minOrder: '200.000',
    maxDiscount: 999999,
    discountPercent: 99
  });
  assert.equal(fixed.type, 'fixed');
  assert.equal(fixed.name, 'Giảm 50k');
  assert.equal(fixed.discountAmount, 50000);
  assert.equal(fixed.discountPercent, 0);
  assert.equal(fixed.maxDiscount, 0);
  assert.equal(fixed.minOrder, 200000);
  assert.equal(fixed.source, 'user');

  const longName = normalizeVoucher({ name: 'A'.repeat(60), discountPercent: 10 });
  assert.equal(longName.name.length, 40);
});

test('normalizeConfig migrates legacy v1 config into a single user voucher', () => {
  const migrated = normalizeConfig({
    enabled: false,
    discountPercent: '15',
    maxDiscount: '300.000',
    minOrder: '1.000.000',
    targetBudget: '2.000.000'
  });

  assert.equal(migrated.enabled, false);
  assert.equal(migrated.targetBudget, 2000000);
  assert.equal(migrated.includeShopVouchers, true);
  assert.equal(migrated.vouchers.length, 1);
  assert.deepEqual(migrated.vouchers[0], {
    id: 'legacy-migrated',
    name: 'Mã -15%',
    enabled: true,
    type: 'percent',
    discountPercent: 15,
    discountAmount: 0,
    maxDiscount: 300000,
    minOrder: 1000000,
    source: 'user',
    approximate: false
  });
});

test('normalizeConfig deduplicates voucher IDs, caps at MAX_VOUCHERS, and defaults cleanly', () => {
  const defaults = normalizeConfig(null);
  assert.equal(defaults.vouchers.length, 4);

  const many = Array.from({ length: 25 }, (_, i) => ({
    id: i < 2 ? 'dup-id' : `id-${i}`,
    name: `Mã ${i}`,
    type: 'percent',
    discountPercent: 10
  }));

  const normalized = normalizeConfig({
    enabled: true,
    includeShopVouchers: false,
    targetBudget: '500.000',
    vouchers: many
  });

  assert.equal(normalized.includeShopVouchers, false);
  assert.equal(normalized.targetBudget, 500000);
  assert.equal(normalized.vouchers.length, MAX_VOUCHERS);
  assert.equal(normalized.vouchers[0].id, 'dup-id');
  assert.equal(normalized.vouchers[1].id, 'dup-id-2');
});
