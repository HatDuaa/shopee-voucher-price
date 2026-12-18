'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  STORAGE_KEY,
  DEFAULT_CONFIG,
  MAX_DISCOUNT_PRESETS,
  parseNonNegativeInt,
  normalizeDiscountPercent,
  normalizeConfig
} = require('../src/shared/config.js');

test('exposes expected storage key, default config, and presets', () => {
  assert.equal(STORAGE_KEY, 'svpConfig');
  assert.deepEqual(DEFAULT_CONFIG, {
    enabled: true,
    discountPercent: 20,
    maxDiscount: 0,
    minOrder: 0,
    targetBudget: 0
  });
  assert.deepEqual(
    MAX_DISCOUNT_PRESETS.map((p) => p.value),
    [0, 100000, 300000, 500000, 1000000]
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

test('normalizeConfig normalizes missing and out-of-range fields', () => {
  assert.deepEqual(normalizeConfig(null), DEFAULT_CONFIG);
  assert.deepEqual(
    normalizeConfig({
      enabled: false,
      discountPercent: '120',
      maxDiscount: '500.000',
      minOrder: -100,
      targetBudget: '1.500.000'
    }),
    {
      enabled: false,
      discountPercent: 100,
      maxDiscount: 500000,
      minOrder: 0,
      targetBudget: 1500000
    }
  );
});
