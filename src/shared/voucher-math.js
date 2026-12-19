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
  const SHOP_VOUCHER_EXCLUDE_RE =
    /(?:hoàn\s*xu|\bxu\b|freeship|miễn\s*phí\s*vận\s*chuyển|vận\s*chuyển|giao\s*sau|tặng\s*voucher)/i;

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

  function formatCompactShortSafe(amount) {
    if (configApi && typeof configApi.formatCompactShort === 'function') {
      return configApi.formatCompactShort(amount);
    }
    const safe = Number.isFinite(amount) ? Math.max(0, Math.round(amount)) : 0;
    if (safe >= 1000000 && safe % 100000 === 0) {
      const tr = safe / 1000000;
      return `${Number.isInteger(tr) ? tr : tr.toFixed(1).replace(/\.0$/, '')}tr`;
    }
    if (safe >= 1000 && safe % 1000 === 0) {
      return `${safe / 1000}k`;
    }
    return formatVnd(safe);
  }

  function normalizeVoucherLike(input) {
    const src = input && typeof input === 'object' ? input : {};
    const type = src.type === 'fixed' ? 'fixed' : 'percent';
    const enabled = typeof src.enabled === 'boolean' ? src.enabled : true;

    const rawPct =
      typeof src.discountPercent === 'string'
        ? Number(src.discountPercent.trim().replace(',', '.'))
        : Number(src.discountPercent);
    const discountPercent =
      type === 'percent' && Number.isFinite(rawPct)
        ? Math.round(Math.min(100, Math.max(0, rawPct)) * 100) / 100
        : type === 'percent' && src.discountPercent === undefined
          ? 20
          : 0;

    const parseIntSafe = (val) => {
      if (configApi && typeof configApi.parseNonNegativeInt === 'function') {
        return configApi.parseNonNegativeInt(val, 0);
      }
      const n = Number(val);
      return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
    };

    const discountAmount = type === 'fixed' ? parseIntSafe(src.discountAmount) : 0;
    const maxDiscount = type === 'percent' ? parseIntSafe(src.maxDiscount) : 0;
    const minOrder = parseIntSafe(src.minOrder);
    const targetBudget = parseIntSafe(src.targetBudget);
    const source = src.source === 'shop' ? 'shop' : 'user';
    const approximate = Boolean(src.approximate);
    const id = typeof src.id === 'string' && src.id.trim() ? src.id.trim() : '';
    const name = typeof src.name === 'string' ? src.name.trim() : '';

    return {
      id,
      name,
      enabled,
      type,
      discountPercent,
      discountAmount,
      maxDiscount,
      minOrder,
      targetBudget,
      source,
      approximate
    };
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

  function parseCompactVndAmount(raw) {
    if (typeof raw === 'number') {
      return Number.isFinite(raw) && raw > 0 ? Math.round(raw) : null;
    }

    let text = normalizeText(raw).toLowerCase();
    if (!text) {
      return null;
    }

    text = text.replace(/[₫đ]/g, '').replace(/\s+/g, '');
    if (!text) {
      return null;
    }

    const trMatch = text.match(/^(\d+(?:[.,]\d+)?)(?:triệu|trieu|tr)$/);
    if (trMatch) {
      const val = Number(trMatch[1].replace(',', '.'));
      return Number.isFinite(val) && val > 0 ? Math.round(val * 1000000) : null;
    }

    const kMatch = text.match(/^(\d+(?:[.,]\d+)?)k$/);
    if (kMatch) {
      const val = Number(kMatch[1].replace(',', '.'));
      return Number.isFinite(val) && val > 0 ? Math.round(val * 1000) : null;
    }

    return parseVndNumber(text);
  }

  function parseShopVoucherText(rawText) {
    const text = normalizeText(rawText);
    if (!text || text.length > 240) {
      return null;
    }

    if (SHOP_VOUCHER_EXCLUDE_RE.test(text)) {
      return null;
    }

    const minOrderMatch = text.match(
      /đơn\s*(?:tối\s*thiểu|từ)\s*[:\-]?\s*([₫đ]?\s*\d+(?:[.,]\d+)*\s*(?:triệu|trieu|tr|k|₫|đ)?)/i
    );
    const minOrder = minOrderMatch ? parseCompactVndAmount(minOrderMatch[1]) || 0 : 0;
    const hasMinOrder = Boolean(minOrderMatch && minOrder > 0);

    const maxCapMatch = text.match(
      /tối\s*đa\s*[:\-]?\s*([₫đ]?\s*\d+(?:[.,]\d+)*\s*(?:triệu|trieu|tr|k|₫|đ)?)/i
    );
    const maxDiscount = maxCapMatch ? parseCompactVndAmount(maxCapMatch[1]) || 0 : 0;
    const hasCap = Boolean(maxCapMatch && maxDiscount > 0);

    const pctMatch = text.match(/giảm\s*(\d+(?:[.,]\d+)?)\s*%/i);
    if (pctMatch) {
      const pct = Number(pctMatch[1].replace(',', '.'));
      if (!Number.isFinite(pct) || pct <= 0 || pct > 100) {
        return null;
      }
      const roundedPct = Math.round(pct * 100) / 100;
      return {
        id: `shop-p-${roundedPct}-c${maxDiscount}-m${minOrder}`,
        name: `Shop -${roundedPct}%`,
        enabled: true,
        type: 'percent',
        discountPercent: roundedPct,
        discountAmount: 0,
        maxDiscount,
        minOrder,
        source: 'shop',
        approximate: !hasMinOrder && !hasCap
      };
    }

    const fixedMatch = text.match(
      /giảm\s*([₫đ]?\s*\d+(?:[.,]\d+)*\s*(?:triệu|trieu|tr|k|₫|đ)?)(?!\s*%)/i
    );
    if (fixedMatch) {
      const amount = parseCompactVndAmount(fixedMatch[1]);
      if (!amount || amount < 1000) {
        return null;
      }
      return {
        id: `shop-f-${amount}-m${minOrder}`,
        name: `Shop -${formatCompactShortSafe(amount)}`,
        enabled: true,
        type: 'fixed',
        discountPercent: 0,
        discountAmount: amount,
        maxDiscount: 0,
        minOrder,
        source: 'shop',
        approximate: !hasMinOrder
      };
    }

    return null;
  }

  function deduplicateShopVouchers(list) {
    if (!Array.isArray(list) || list.length === 0) {
      return [];
    }

    const exactMap = new Map();
    for (const item of list) {
      if (!item || typeof item !== 'object') {
        continue;
      }
      const v = normalizeVoucherLike({ ...item, source: 'shop' });
      const exactKey =
        v.type === 'fixed'
          ? `f|${v.discountAmount}|${v.minOrder}`
          : `p|${v.discountPercent}|${v.maxDiscount}|${v.minOrder}`;
      const existing = exactMap.get(exactKey);
      if (!existing || (existing.approximate && !v.approximate)) {
        exactMap.set(exactKey, v);
      }
    }

    const deduped = Array.from(exactMap.values());
    const detailedBases = new Set();
    for (const v of deduped) {
      if (!v.approximate) {
        const baseKey =
          v.type === 'fixed' ? `f|${v.discountAmount}` : `p|${v.discountPercent}`;
        detailedBases.add(baseKey);
      }
    }

    return deduped.filter((v) => {
      if (!v.approximate) {
        return true;
      }
      const baseKey =
        v.type === 'fixed' ? `f|${v.discountAmount}` : `p|${v.discountPercent}`;
      return !detailedBases.has(baseKey);
    });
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

  function calculateVoucherPrice(price, voucherOrConfig) {
    const cfg = normalizeVoucherLike(voucherOrConfig);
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

    if (cfg.type === 'fixed') {
      if (cfg.discountAmount <= 0) {
        return {
          originalPrice,
          finalPrice: originalPrice,
          discountAmount: 0,
          applied: false,
          capped: false,
          reason: 'zero_discount'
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

      const discountAmount = Math.min(originalPrice, cfg.discountAmount);
      return {
        originalPrice,
        finalPrice: Math.max(0, originalPrice - discountAmount),
        discountAmount,
        applied: true,
        capped: false,
        reason: 'applied'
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

  function formatRuleSummary(voucherOrConfig) {
    const cfg = normalizeVoucherLike(voucherOrConfig);
    const parts = [];

    if (cfg.type === 'fixed') {
      parts.push(`Giảm ${formatVnd(cfg.discountAmount)}`);
    } else {
      parts.push(`-${cfg.discountPercent}%`);
      parts.push(cfg.maxDiscount > 0 ? `tối đa ${formatVnd(cfg.maxDiscount)}` : 'không giới hạn');
    }

    if (cfg.minOrder > 0) {
      parts.push(`đơn từ ${formatVnd(cfg.minOrder)}`);
    }

    let summary = parts.join(', ');
    if (cfg.approximate) {
      summary += ' · có thể có ĐTT';
    }
    return summary;
  }

  function evaluatePriceTarget(parsedPrice, voucherOrConfig) {
    if (!parsedPrice || typeof parsedPrice.min !== 'number' || typeof parsedPrice.max !== 'number') {
      return null;
    }

    const cfg = normalizeVoucherLike(voucherOrConfig);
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
    const priceDisplay =
      !isRange || sameFinal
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
    } else if (appliedState === 'none' && minResult.reason === 'zero_discount') {
      compactLabel = 'Giảm 0₫:';
      compactValue = priceDisplay;
      detailNote = 'Đang đặt số tiền giảm 0₫';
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
    const tooltipParts = [`Giá hiện tại: ${originalText}`];

    if (cfg.name) {
      tooltipParts.push(`Mã: ${cfg.name} (${formatRuleSummary(cfg)})`);
    } else {
      tooltipParts.push(`Mã: ${formatRuleSummary(cfg)}`);
    }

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
      cfg.type,
      cfg.discountPercent,
      cfg.discountAmount,
      cfg.maxDiscount,
      cfg.minOrder,
      cfg.targetBudget,
      cfg.approximate ? 1 : 0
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

  function appliedRank(state) {
    if (state === 'applied') {
      return 0;
    }
    if (state === 'partial') {
      return 1;
    }
    return 2;
  }

  function evaluateVouchersForPrice(parsedPrice, vouchers, options = {}) {
    if (!parsedPrice || typeof parsedPrice.min !== 'number' || typeof parsedPrice.max !== 'number') {
      return null;
    }

    const targetBudget =
      configApi && typeof configApi.parseNonNegativeInt === 'function'
        ? configApi.parseNonNegativeInt(options.targetBudget, 0)
        : Math.max(0, Math.round(Number(options.targetBudget) || 0));

    const list = Array.isArray(vouchers) ? vouchers : [];
    const items = [];

    for (let i = 0; i < list.length; i += 1) {
      const voucher = normalizeVoucherLike({ ...list[i], enabled: true, targetBudget });
      const evaluation = evaluatePriceTarget(parsedPrice, voucher);
      if (evaluation) {
        items.push({ voucher, evaluation, index: i });
      }
    }

    items.sort((a, b) => {
      const rankDiff =
        appliedRank(a.evaluation.appliedState) - appliedRank(b.evaluation.appliedState);
      if (rankDiff !== 0) {
        return rankDiff;
      }

      const minDiff = a.evaluation.minResult.finalPrice - b.evaluation.minResult.finalPrice;
      if (minDiff !== 0) {
        return minDiff;
      }

      const maxDiff = a.evaluation.maxResult.finalPrice - b.evaluation.maxResult.finalPrice;
      if (maxDiff !== 0) {
        return maxDiff;
      }

      if (a.voucher.approximate !== b.voucher.approximate) {
        return a.voucher.approximate ? 1 : -1;
      }

      if (a.voucher.source !== b.voucher.source) {
        return a.voucher.source === 'user' ? -1 : 1;
      }

      return a.index - b.index;
    });

    const cleanItems = items.map(({ voucher, evaluation }) => ({ voucher, evaluation }));
    const eligibleCount = cleanItems.filter(
      (item) => item.evaluation.appliedState !== 'none'
    ).length;

    const min = Math.min(parsedPrice.min, parsedPrice.max);
    const max = Math.max(parsedPrice.min, parsedPrice.max);
    const voucherSig = cleanItems
      .map(({ voucher: v }) =>
        [
          v.id,
          v.name,
          v.source,
          v.type,
          v.discountPercent,
          v.discountAmount,
          v.maxDiscount,
          v.minOrder,
          v.approximate ? 1 : 0
        ].join(':')
      )
      .join(',');

    return {
      best: cleanItems[0] || null,
      items: cleanItems,
      eligibleCount,
      totalCount: cleanItems.length,
      signatureKey: `${min}:${max}|b${targetBudget}|${voucherSig}`
    };
  }

  return {
    normalizeText,
    formatVnd,
    parseVndNumber,
    parseCompactVndAmount,
    parseShopVoucherText,
    deduplicateShopVouchers,
    parsePriceText,
    calculateVoucherPrice,
    formatRuleSummary,
    evaluatePriceTarget,
    evaluateVouchersForPrice
  };
});
