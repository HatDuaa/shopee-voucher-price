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
  const MAX_VOUCHERS = 20;
  const MAX_NAME_LENGTH = 40;

  const MAX_DISCOUNT_PRESETS = Object.freeze([
    Object.freeze({ label: 'Không GH', value: 0 }),
    Object.freeze({ label: '100k', value: 100000 }),
    Object.freeze({ label: '300k', value: 300000 }),
    Object.freeze({ label: '500k', value: 500000 }),
    Object.freeze({ label: '1tr', value: 1000000 })
  ]);

  const FIXED_DISCOUNT_PRESETS = Object.freeze([
    Object.freeze({ label: '15k', value: 15000 }),
    Object.freeze({ label: '30k', value: 30000 }),
    Object.freeze({ label: '50k', value: 50000 }),
    Object.freeze({ label: '100k', value: 100000 })
  ]);

  const DEFAULT_VOUCHERS = Object.freeze([
    Object.freeze({
      id: 'default-20',
      name: 'Mã -20%',
      enabled: true,
      type: 'percent',
      discountPercent: 20,
      discountAmount: 0,
      maxDiscount: 0,
      minOrder: 0,
      source: 'user',
      approximate: false
    }),
    Object.freeze({
      id: 'template-live',
      name: 'Live -20% (100k)',
      enabled: false,
      type: 'percent',
      discountPercent: 20,
      discountAmount: 0,
      maxDiscount: 100000,
      minOrder: 0,
      source: 'user',
      approximate: false
    }),
    Object.freeze({
      id: 'template-video',
      name: 'Video -20% (50k)',
      enabled: false,
      type: 'percent',
      discountPercent: 20,
      discountAmount: 0,
      maxDiscount: 50000,
      minOrder: 100000,
      source: 'user',
      approximate: false
    }),
    Object.freeze({
      id: 'template-xtra',
      name: 'Xtra -15% (300k)',
      enabled: false,
      type: 'percent',
      discountPercent: 15,
      discountAmount: 0,
      maxDiscount: 300000,
      minOrder: 500000,
      source: 'user',
      approximate: false
    })
  ]);

  const DEFAULT_CONFIG = Object.freeze({
    enabled: true,
    targetBudget: 0,
    includeShopVouchers: true,
    vouchers: DEFAULT_VOUCHERS
  });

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

  function normalizeDiscountPercent(value, fallback = 20) {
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

  function createVoucherId() {
    const rand = Math.random().toString(36).slice(2, 6);
    return `v-${Date.now().toString(36)}-${rand}`;
  }

  function formatCompactShort(amount) {
    const safe = parseNonNegativeInt(amount, 0);
    if (safe >= 1000000 && safe % 100000 === 0) {
      const tr = safe / 1000000;
      return `${Number.isInteger(tr) ? tr : tr.toFixed(1).replace(/\.0$/, '')}tr`;
    }
    if (safe >= 1000 && safe % 1000 === 0) {
      return `${safe / 1000}k`;
    }
    return `${String(safe).replace(/\B(?=(\d{3})+(?!\d))/g, '.')}₫`;
  }

  function buildDefaultVoucherName(voucher) {
    const v = voucher && typeof voucher === 'object' ? voucher : {};
    if (v.type === 'fixed') {
      const amount = parseNonNegativeInt(v.discountAmount, 0);
      return `Giảm ${formatCompactShort(amount)}`;
    }
    const pct = normalizeDiscountPercent(v.discountPercent, 20);
    return `Mã -${pct}%`;
  }

  function normalizeVoucher(raw, index = 0) {
    const source = raw && typeof raw === 'object' ? raw : {};
    const type = source.type === 'fixed' ? 'fixed' : 'percent';
    const discountPercent =
      type === 'percent' ? normalizeDiscountPercent(source.discountPercent, 20) : 0;
    const discountAmount =
      type === 'fixed' ? parseNonNegativeInt(source.discountAmount, 0) : 0;
    const maxDiscount =
      type === 'percent' ? parseNonNegativeInt(source.maxDiscount, 0) : 0;
    const minOrder = parseNonNegativeInt(source.minOrder, 0);
    const enabled = typeof source.enabled === 'boolean' ? source.enabled : true;
    const voucherSource = source.source === 'shop' ? 'shop' : 'user';
    const approximate = Boolean(source.approximate);

    const rawId = typeof source.id === 'string' ? source.id.trim() : '';
    const id = rawId || `v-${index + 1}`;

    const rawName = typeof source.name === 'string' ? source.name.trim() : '';
    const fallbackName = buildDefaultVoucherName({ type, discountPercent, discountAmount });
    const name = (rawName || fallbackName).slice(0, MAX_NAME_LENGTH);

    return {
      id,
      name,
      enabled,
      type,
      discountPercent,
      discountAmount,
      maxDiscount,
      minOrder,
      source: voucherSource,
      approximate
    };
  }

  function cloneDefaultVouchers() {
    return DEFAULT_VOUCHERS.map((v) => ({ ...v }));
  }

  function normalizeConfig(raw) {
    const source = raw && typeof raw === 'object' ? raw : null;

    if (!source) {
      return {
        enabled: DEFAULT_CONFIG.enabled,
        targetBudget: DEFAULT_CONFIG.targetBudget,
        includeShopVouchers: DEFAULT_CONFIG.includeShopVouchers,
        vouchers: cloneDefaultVouchers()
      };
    }

    const enabled = typeof source.enabled === 'boolean' ? source.enabled : DEFAULT_CONFIG.enabled;
    const targetBudget = parseNonNegativeInt(source.targetBudget, DEFAULT_CONFIG.targetBudget);
    const includeShopVouchers =
      typeof source.includeShopVouchers === 'boolean'
        ? source.includeShopVouchers
        : DEFAULT_CONFIG.includeShopVouchers;

    let vouchers;

    if (Array.isArray(source.vouchers)) {
      const seenIds = new Set();
      vouchers = source.vouchers.slice(0, MAX_VOUCHERS).map((item, idx) => {
        const normalized = normalizeVoucher(item, idx);
        let uniqueId = normalized.id;
        let suffix = 2;
        while (seenIds.has(uniqueId)) {
          uniqueId = `${normalized.id}-${suffix}`;
          suffix += 1;
        }
        seenIds.add(uniqueId);
        return { ...normalized, id: uniqueId };
      });
    } else if (
      Object.prototype.hasOwnProperty.call(source, 'discountPercent') ||
      Object.prototype.hasOwnProperty.call(source, 'maxDiscount') ||
      Object.prototype.hasOwnProperty.call(source, 'minOrder')
    ) {
      vouchers = [
        normalizeVoucher(
          {
            id: 'legacy-migrated',
            enabled: true,
            type: 'percent',
            discountPercent: source.discountPercent,
            maxDiscount: source.maxDiscount,
            minOrder: source.minOrder,
            source: 'user',
            approximate: false
          },
          0
        )
      ];
    } else {
      vouchers = cloneDefaultVouchers();
    }

    return {
      enabled,
      targetBudget,
      includeShopVouchers,
      vouchers
    };
  }

  return {
    STORAGE_KEY,
    MAX_VOUCHERS,
    MAX_NAME_LENGTH,
    DEFAULT_CONFIG,
    DEFAULT_VOUCHERS,
    MAX_DISCOUNT_PRESETS,
    FIXED_DISCOUNT_PRESETS,
    parseNonNegativeInt,
    normalizeDiscountPercent,
    createVoucherId,
    formatCompactShort,
    buildDefaultVoucherName,
    normalizeVoucher,
    cloneDefaultVouchers,
    normalizeConfig
  };
});
