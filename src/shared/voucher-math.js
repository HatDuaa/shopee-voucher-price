(function (root, factory) {
  const configApi =
    (typeof require === 'function' && typeof module === 'object' && module.exports
      ? require('./config.js')
      : null) || (root && root.ShopeeVoucherConfig);

  const api = factory(configApi);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.ShopeeVoucherMath = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (configApi) {
  'use strict';

  const ZERO_WIDTH_RE = /[\u200b-\u200d\ufeff]/g;
  const DISALLOWED_CONTEXT_RE =
    /(?:đã\s*bán|sold|\bxu\b|tháng|trả\s*góp|voucher|giảm|hoàn|phí\s*ship|vận\s*chuyển|rẻ\s*vô\s*địch|%)/i;

  const AMOUNT_PATTERN = '(?:\\d{1,3}(?:[.,]\\d{3})+|\\d+)';
  const CURRENCY_PATTERN = '(?:₫|đ)';
  const OPTIONAL_PRICE_SIDE = `(?:${CURRENCY_PATTERN}\\s*)?(${AMOUNT_PATTERN})(?:\\s*${CURRENCY_PATTERN})?`;
  const SINGLE_PRICE_RE = new RegExp(
    `^(?:${CURRENCY_PATTERN}\\s*(${AMOUNT_PATTERN})|(${AMOUNT_PATTERN})\\s*${CURRENCY_PATTERN})$`,
    'i'
  );
  const RANGE_PRICE_RE = new RegExp(
    `^${OPTIONAL_PRICE_SIDE}\\s*[-–—]\\s*${OPTIONAL_PRICE_SIDE}$`,
    'i'
  );

  function normalizeConfigSafe(config) {
    if (configApi && typeof configApi.normalizeConfig === 'function') {
      return configApi.normalizeConfig(config);
    }

    const src = config && typeof config === 'object' ? config : {};
    const pct = Number.isFinite(Number(src.discountPercent))
      ? Math.min(100, Math.max(0, Number(src.discountPercent)))
      : 20;
    const cap = Number.isFinite(Number(src.maxDiscount)) ? Math.max(0, Math.round(Number(src.maxDiscount))) : 0;
    const minOrder = Number.isFinite(Number(src.minOrder)) ? Math.max(0, Math.round(Number(src.minOrder))) : 0;
    const targetBudget = Number.isFinite(Number(src.targetBudget))
      ? Math.max(0, Math.round(Number(src.targetBudget)))
      : 0;

    return {
      enabled: typeof src.enabled === 'boolean' ? src.enabled : true,
      discountPercent: Math.round(pct * 100) / 100,
      maxDiscount: cap,
      minOrder,
      targetBudget
    };
  }

  function normalizeText(raw) {
    if (typeof raw !== 'string') {
      return '';
    }
    return raw
      .replace(ZERO_WIDTH_RE, '')
      .replace(/\u00a0/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function formatVnd(amount) {
    const safe = Number.isFinite(amount) ? Math.max(0, Math.round(amount)) : 0;
    const digits = String(safe).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return `${digits}₫`;
  }

  function parseVndNumber(raw) {
    if (typeof raw === 'number') {
      if (!Number.isFinite(raw) || raw <= 0) {
        return null;
      }
      return Math.round(raw);
    }

    const cleaned = normalizeText(raw).replace(/\s+/g, '');
    if (!cleaned) {
      return null;
    }

    if (!/^(?:\d{1,3}(?:[.,]\d{3})+|\d+)$/.test(cleaned)) {
      return null;
    }

    const value = Number(cleaned.replace(/[.,]/g, ''));
    if (!Number.isFinite(value) || value <= 0) {
      return null;
    }

    return Math.round(value);
  }

  function parsePriceText(raw, options = {}) {
    const requireCurrency = options.requireCurrency !== false;
    const strictContext = options.strictContext !== false;
    const text = normalizeText(raw);

    if (!text || text.length > 64) {
      return null;
    }

    if (strictContext && DISALLOWED_CONTEXT_RE.test(text)) {
      return null;
    }

    const hasCurrency = /[₫đ]/i.test(text);
    if (requireCurrency && !hasCurrency) {
      return null;
    }

    const rangeMatch = text.match(RANGE_PRICE_RE);
    if (rangeMatch) {
      const first = parseVndNumber(rangeMatch[1]);
      const second = parseVndNumber(rangeMatch[2]);
      if (first === null || second === null) {
        return null;
      }
      const min = Math.min(first, second);
      const max = Math.max(first, second);
      return {
        kind: min === max ? 'single' : 'range',
        min,
        max
      };
    }

    const singleMatch = text.match(SINGLE_PRICE_RE);
    if (singleMatch) {
      const value = parseVndNumber(singleMatch[1] || singleMatch[2]);
      if (value === null) {
        return null;
      }
      return {
        kind: 'single',
        min: value,
        max: value
      };
    }

    if (!requireCurrency) {
      const bareValue = parseVndNumber(text);
      if (bareValue !== null) {
        return {
          kind: 'single',
          min: bareValue,
          max: bareValue
        };
      }
    }

    return null;
  }

  function calculateVoucherPrice(price, config) {
    const cfg = normalizeConfigSafe(config);
    const originalPrice = Number.isFinite(price) ? Math.max(0, Math.round(price)) : 0;

    if (originalPrice <= 0) {
      return {
        originalPrice: 0,
        finalPrice: 0,
        discountAmount: 0,
        applied: false,
        capped: false,
        reason: 'invalid_price'
      };
    }

    if (cfg.discountPercent <= 0) {
      return {
        originalPrice,
        finalPrice: originalPrice,
        discountAmount: 0,
        applied: false,
        capped: false,
        reason: 'zero_percent'
      };
    }

    if (originalPrice < cfg.minOrder) {
      return {
        originalPrice,
        finalPrice: originalPrice,
        discountAmount: 0,
        applied: false,
        capped: false,
        reason: 'below_min_order'
      };
    }

    const rawDiscount = (originalPrice * cfg.discountPercent) / 100;
    const hasCap = cfg.maxDiscount > 0;
    const capped = hasCap && rawDiscount > cfg.maxDiscount;
    const boundedDiscount = hasCap ? Math.min(rawDiscount, cfg.maxDiscount) : rawDiscount;
    const discountAmount = Math.round(boundedDiscount);
    const finalPrice = Math.max(0, originalPrice - discountAmount);

    return {
      originalPrice,
      finalPrice,
      discountAmount,
      applied: true,
      capped,
      reason: 'applied'
    };
  }

  function formatRuleSummary(cfg) {
    const parts = [`-${cfg.discountPercent}%`];
    parts.push(cfg.maxDiscount > 0 ? `tối đa ${formatVnd(cfg.maxDiscount)}` : 'không giới hạn');
    if (cfg.minOrder > 0) {
      parts.push(`đơn từ ${formatVnd(cfg.minOrder)}`);
    }
    return parts.join(', ');
  }

  function evaluatePriceTarget(parsedPrice, config) {
    if (!parsedPrice || typeof parsedPrice.min !== 'number' || typeof parsedPrice.max !== 'number') {
      return null;
    }

    const cfg = normalizeConfigSafe(config);
    const min = Math.min(parsedPrice.min, parsedPrice.max);
    const max = Math.max(parsedPrice.min, parsedPrice.max);
    const isRange = min !== max;

    const minResult = calculateVoucherPrice(min, cfg);
    const maxResult = calculateVoucherPrice(max, cfg);

    let appliedState = 'none';
    if (minResult.applied && maxResult.applied) {
      appliedState = 'applied';
    } else if (maxResult.applied && !minResult.applied) {
      appliedState = 'partial';
    }

    const capped = minResult.capped || maxResult.capped;
    const withinBudget =
      appliedState !== 'none' && cfg.targetBudget > 0 && minResult.finalPrice <= cfg.targetBudget;
    const allWithinBudget =
      appliedState !== 'none' && cfg.targetBudget > 0 && maxResult.finalPrice <= cfg.targetBudget;

    const sameFinal = minResult.finalPrice === maxResult.finalPrice;
    const priceDisplay = !isRange || sameFinal
      ? formatVnd(minResult.finalPrice)
      : `${formatVnd(minResult.finalPrice)} - ${formatVnd(maxResult.finalPrice)}`;

    let compactLabel = 'Sau mã:';
    let compactValue = priceDisplay;
    let detailNote = '';

    if (appliedState === 'none' && minResult.reason === 'below_min_order') {
      compactLabel = '';
      compactValue = 'Chưa đạt ĐTT';
      detailNote = `Chưa đạt đơn tối thiểu ${formatVnd(cfg.minOrder)}`;
    } else if (appliedState === 'none' && minResult.reason === 'zero_percent') {
      compactLabel = 'Giảm 0%:';
      compactValue = priceDisplay;
      detailNote = 'Đang đặt mức giảm 0%';
    } else if (appliedState === 'partial') {
      detailNote = `Áp dụng cho phân loại từ ${formatVnd(cfg.minOrder)}`;
    } else if (!isRange) {
      const capSuffix = minResult.capped ? ' (chạm trần)' : '';
      detailNote = `Giảm ${formatVnd(minResult.discountAmount)}${capSuffix}`;
    } else if (minResult.discountAmount === maxResult.discountAmount) {
      const capSuffix = minResult.capped ? ' (chạm trần)' : '';
      detailNote = `Giảm ${formatVnd(minResult.discountAmount)}${capSuffix}`;
    } else {
      const capSuffix = maxResult.capped ? ' (có mức chạm trần)' : '';
      detailNote = `Giảm ${formatVnd(minResult.discountAmount)} - ${formatVnd(maxResult.discountAmount)}${capSuffix}`;
    }

    const originalText = isRange ? `${formatVnd(min)} - ${formatVnd(max)}` : formatVnd(min);
    const tooltipParts = [
      `Giá hiện tại: ${originalText}`,
      `Mã: ${formatRuleSummary(cfg)}`
    ];

    if (appliedState === 'none' && minResult.reason === 'below_min_order') {
      tooltipParts.push(`Chưa đạt đơn tối thiểu ${formatVnd(cfg.minOrder)}`);
    } else {
      tooltipParts.push(`Sau mã: ${priceDisplay}`);
      if (detailNote) {
        tooltipParts.push(detailNote);
      }
    }

    if (cfg.targetBudget > 0 && appliedState !== 'none') {
      if (allWithinBudget) {
        tooltipParts.push(`Đạt ngân sách mục tiêu ≤ ${formatVnd(cfg.targetBudget)}`);
      } else if (withinBudget) {
        tooltipParts.push(`Có phân loại đạt ngân sách ≤ ${formatVnd(cfg.targetBudget)}`);
      } else {
        tooltipParts.push(`Vượt ngân sách mục tiêu ${formatVnd(cfg.targetBudget)}`);
      }
    }

    const signatureKey = [
      `${min}:${max}`,
      cfg.enabled ? 1 : 0,
      cfg.discountPercent,
      cfg.maxDiscount,
      cfg.minOrder,
      cfg.targetBudget
    ].join('|');

    return {
      isRange,
      appliedState,
      capped,
      withinBudget,
      allWithinBudget,
      minResult,
      maxResult,
      priceDisplay,
      compactLabel,
      compactValue,
      detailNote,
      tooltip: tooltipParts.join(' • '),
      signatureKey
    };
  }

  return {
    normalizeText,
    formatVnd,
    parseVndNumber,
    parsePriceText,
    calculateVoucherPrice,
    formatRuleSummary,
    evaluatePriceTarget
  };
});
