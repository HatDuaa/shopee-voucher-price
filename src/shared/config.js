(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.ShopeeVoucherConfig = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const STORAGE_KEY = 'svpConfig';

  const DEFAULT_CONFIG = Object.freeze({
    enabled: true,
    discountPercent: 20,
    maxDiscount: 0,
    minOrder: 0,
    targetBudget: 0
  });

  const MAX_DISCOUNT_PRESETS = Object.freeze([
    Object.freeze({ label: 'Không GH', value: 0 }),
    Object.freeze({ label: '100k', value: 100000 }),
    Object.freeze({ label: '300k', value: 300000 }),
    Object.freeze({ label: '500k', value: 500000 }),
    Object.freeze({ label: '1tr', value: 1000000 })
  ]);

  function parseNonNegativeInt(value, fallback = 0) {
    if (typeof value === 'number') {
      if (!Number.isFinite(value) || value < 0) {
        return 0;
      }
      return Math.round(value);
    }

    if (typeof value === 'string') {
      const cleaned = value.trim().replace(/[\s\u00a0]+/g, '');
      if (!cleaned) {
        return fallback;
      }

      if (/^-\d/.test(cleaned)) {
        return 0;
      }

      if (/^\d{1,3}([.,]\d{3})+$/.test(cleaned)) {
        return Number(cleaned.replace(/[.,]/g, ''));
      }

      const num = Number(cleaned);
      if (Number.isFinite(num)) {
        return num < 0 ? 0 : Math.round(num);
      }
    }

    return fallback;
  }

  function normalizeDiscountPercent(value, fallback = DEFAULT_CONFIG.discountPercent) {
    let num = NaN;

    if (typeof value === 'number') {
      num = value;
    } else if (typeof value === 'string') {
      const cleaned = value.trim().replace(',', '.');
      if (!cleaned) {
        return fallback;
      }
      num = Number(cleaned);
    }

    if (!Number.isFinite(num)) {
      return fallback;
    }

    const clamped = Math.min(100, Math.max(0, num));
    return Math.round(clamped * 100) / 100;
  }

  function normalizeConfig(raw) {
    const source = raw && typeof raw === 'object' ? raw : {};

    return {
      enabled: typeof source.enabled === 'boolean' ? source.enabled : DEFAULT_CONFIG.enabled,
      discountPercent: normalizeDiscountPercent(source.discountPercent, DEFAULT_CONFIG.discountPercent),
      maxDiscount: parseNonNegativeInt(source.maxDiscount, DEFAULT_CONFIG.maxDiscount),
      minOrder: parseNonNegativeInt(source.minOrder, DEFAULT_CONFIG.minOrder),
      targetBudget: parseNonNegativeInt(source.targetBudget, DEFAULT_CONFIG.targetBudget)
    };
  }

  return {
    STORAGE_KEY,
    DEFAULT_CONFIG,
    MAX_DISCOUNT_PRESETS,
    parseNonNegativeInt,
    normalizeDiscountPercent,
    normalizeConfig
  };
});
