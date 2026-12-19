'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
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
} = require('../src/shared/voucher-math.js');

test('formatVnd formats integer VND amounts with dot separators', () => {
  assert.equal(formatVnd(0), '0₫');
  assert.equal(formatVnd(50000), '50.000₫');
  assert.equal(formatVnd(1649000), '1.649.000₫');
  assert.equal(formatVnd(50000000), '50.000.000₫');
  assert.equal(formatVnd(-200), '0₫');
});

test('parseVndNumber parses valid integer tokens and rejects non-price numbers', () => {
  assert.equal(parseVndNumber('50.000'), 50000);
  assert.equal(parseVndNumber('1.649.000'), 1649000);
  assert.equal(parseVndNumber('1,649,000'), 1649000);
  assert.equal(parseVndNumber('2000000'), 2000000);

  assert.equal(parseVndNumber('0'), null);
  assert.equal(parseVndNumber('-5000'), null);
  assert.equal(parseVndNumber('4.9'), null);
  assert.equal(parseVndNumber('1,2k'), null);
  assert.equal(parseVndNumber('10k+'), null);
  assert.equal(parseVndNumber('20%'), null);
  assert.equal(parseVndNumber(''), null);
});

test('parseCompactVndAmount supports k, tr, triệu, and full VND amounts', () => {
  assert.equal(parseCompactVndAmount('10k'), 10000);
  assert.equal(parseCompactVndAmount('10,5k'), 10500);
  assert.equal(parseCompactVndAmount('₫20k'), 20000);
  assert.equal(parseCompactVndAmount('1tr'), 1000000);
  assert.equal(parseCompactVndAmount('1.5tr'), 1500000);
  assert.equal(parseCompactVndAmount('1,5 triệu'), 1500000);
  assert.equal(parseCompactVndAmount('50.000₫'), 50000);
  assert.equal(parseCompactVndAmount('50000đ'), 50000);
  assert.equal(parseCompactVndAmount('50.000'), 50000);
  assert.equal(parseCompactVndAmount('0k'), null);
  assert.equal(parseCompactVndAmount(''), null);
});

test('parseShopVoucherText parses compact and detailed vouchers and rejects noise', () => {
  const chipFixed = parseShopVoucherText('Giảm ₫20k');
  assert.equal(chipFixed.type, 'fixed');
  assert.equal(chipFixed.discountAmount, 20000);
  assert.equal(chipFixed.minOrder, 0);
  assert.equal(chipFixed.source, 'shop');
  assert.equal(chipFixed.approximate, true);
  assert.equal(chipFixed.name, 'Shop -20k');

  const detailedPct = parseShopVoucherText('Giảm 15% tối đa 50k Đơn tối thiểu 200k');
  assert.equal(detailedPct.type, 'percent');
  assert.equal(detailedPct.discountPercent, 15);
  assert.equal(detailedPct.maxDiscount, 50000);
  assert.equal(detailedPct.minOrder, 200000);
  assert.equal(detailedPct.approximate, false);
  assert.equal(detailedPct.name, 'Shop -15%');

  const detailedFixed = parseShopVoucherText('Giảm 100.000₫ Đơn từ 1,5tr');
  assert.equal(detailedFixed.type, 'fixed');
  assert.equal(detailedFixed.discountAmount, 100000);
  assert.equal(detailedFixed.minOrder, 1500000);
  assert.equal(detailedFixed.approximate, false);

  assert.equal(parseShopVoucherText('Tặng Voucher 15.000₫ nếu đơn giao sau thời gian trên.'), null);
  assert.equal(parseShopVoucherText('Hoàn 10% xu đơn từ 99k'), null);
  assert.equal(parseShopVoucherText('Freeship giảm 30k'), null);
  assert.equal(parseShopVoucherText('Miễn phí vận chuyển tối đa 25k'), null);
  assert.equal(parseShopVoucherText('Giảm 100₫'), null);
});

test('deduplicateShopVouchers keeps detailed entries over approximate duplicates', () => {
  const chip = parseShopVoucherText('Giảm 15%');
  const full = parseShopVoucherText('Giảm 15% tối đa 50k Đơn tối thiểu 200k');
  const dupFull = parseShopVoucherText('Giảm 15% tối đa 50.000₫ Đơn tối thiểu 200.000₫');
  const other = parseShopVoucherText('Giảm 20k');

  const deduped = deduplicateShopVouchers([chip, full, dupFull, other]);
  assert.equal(deduped.length, 2);
  assert.equal(deduped[0].approximate, false);
  assert.equal(deduped[0].maxDiscount, 50000);
  assert.equal(deduped[1].discountAmount, 20000);
});

test('parsePriceText supports single prices, split-node text, and ranges', () => {
  assert.deepEqual(parsePriceText('₫1.649.000'), { kind: 'single', min: 1649000, max: 1649000 });
  assert.deepEqual(parsePriceText('1.649.000₫'), { kind: 'single', min: 1649000, max: 1649000 });
  assert.deepEqual(parsePriceText('1.649.000 đ'), { kind: 'single', min: 1649000, max: 1649000 });
  assert.deepEqual(parsePriceText('\u200b50.000\u00a0₫'), { kind: 'single', min: 50000, max: 50000 });

  assert.deepEqual(parsePriceText('1.649.000₫ - 2.750.000₫'), {
    kind: 'range',
    min: 1649000,
    max: 2750000
  });
  assert.deepEqual(parsePriceText('₫1.649.000 – ₫2.750.000'), {
    kind: 'range',
    min: 1649000,
    max: 2750000
  });
  assert.deepEqual(parsePriceText('51.769₫ — 90.000₫'), {
    kind: 'range',
    min: 51769,
    max: 90000
  });
  assert.deepEqual(parsePriceText('55.000 - 150.000₫'), {
    kind: 'range',
    min: 55000,
    max: 150000
  });
  assert.deepEqual(parsePriceText('200.000₫ - 100.000₫'), {
    kind: 'range',
    min: 100000,
    max: 200000
  });
  assert.deepEqual(parsePriceText('100.000₫ - 100.000₫'), {
    kind: 'single',
    min: 100000,
    max: 100000
  });
});

test('parsePriceText rejects ambiguous, zero, and non-selling contexts', () => {
  assert.equal(parsePriceText('0₫'), null);
  assert.equal(parsePriceText('Phí ship 0₫'), null);
  assert.equal(parsePriceText('Tặng Voucher 15.000₫'), null);
  assert.equal(parsePriceText('Giảm 50.000₫'), null);
  assert.equal(parsePriceText('39.000₫/tháng'), null);
  assert.equal(parsePriceText('Đã bán 10k+'), null);
  assert.equal(parsePriceText('+2.000 xu'), null);
  assert.equal(parsePriceText('2.047.000₫3.250.000₫-37%'), null);
  assert.equal(parsePriceText('1.649.000'), null);
  assert.deepEqual(parsePriceText('1.649.000', { requireCurrency: false }), {
    kind: 'single',
    min: 1649000,
    max: 1649000
  });
});

test('calculateVoucherPrice handles percent and fixed vouchers cleanly', () => {
  assert.deepEqual(
    calculateVoucherPrice(1000000, { discountPercent: 20, maxDiscount: 0, minOrder: 0 }),
    {
      originalPrice: 1000000,
      finalPrice: 800000,
      discountAmount: 200000,
      applied: true,
      capped: false,
      reason: 'applied'
    }
  );

  assert.deepEqual(
    calculateVoucherPrice(1000000, { discountPercent: 20, maxDiscount: 100000, minOrder: 0 }),
    {
      originalPrice: 1000000,
      finalPrice: 900000,
      discountAmount: 100000,
      applied: true,
      capped: true,
      reason: 'applied'
    }
  );

  assert.deepEqual(
    calculateVoucherPrice(400000, { discountPercent: 20, maxDiscount: 100000, minOrder: 500000 }),
    {
      originalPrice: 400000,
      finalPrice: 400000,
      discountAmount: 0,
      applied: false,
      capped: false,
      reason: 'below_min_order'
    }
  );

  // Fixed amount vouchers
  assert.deepEqual(
    calculateVoucherPrice(200000, { type: 'fixed', discountAmount: 50000, minOrder: 150000 }),
    {
      originalPrice: 200000,
      finalPrice: 150000,
      discountAmount: 50000,
      applied: true,
      capped: false,
      reason: 'applied'
    }
  );

  assert.deepEqual(
    calculateVoucherPrice(30000, { type: 'fixed', discountAmount: 50000, minOrder: 0 }),
    {
      originalPrice: 30000,
      finalPrice: 0,
      discountAmount: 30000,
      applied: true,
      capped: false,
      reason: 'applied'
    }
  );

  assert.deepEqual(
    calculateVoucherPrice(200000, { type: 'fixed', discountAmount: 0, minOrder: 0 }),
    {
      originalPrice: 200000,
      finalPrice: 200000,
      discountAmount: 0,
      applied: false,
      capped: false,
      reason: 'zero_discount'
    }
  );

  assert.equal(
    formatRuleSummary({ type: 'fixed', discountAmount: 30000, minOrder: 150000 }),
    'Giảm 30.000₫, đơn từ 150.000₫'
  );
  assert.equal(
    formatRuleSummary({ type: 'fixed', discountAmount: 20000, minOrder: 0, approximate: true }),
    'Giảm 20.000₫ · có thể có ĐTT'
  );
});

test('evaluatePriceTarget handles range, partial minOrder, budget hit, and signatureKey', () => {
  const rangeEval = evaluatePriceTarget(
    { kind: 'range', min: 1649000, max: 2750000 },
    { enabled: true, discountPercent: 20, maxDiscount: 300000, minOrder: 0, targetBudget: 1500000 }
  );
  assert.equal(rangeEval.appliedState, 'applied');
  assert.equal(rangeEval.capped, true);
  assert.equal(rangeEval.priceDisplay, '1.349.000₫ - 2.450.000₫');
  assert.equal(rangeEval.withinBudget, true);
  assert.equal(rangeEval.allWithinBudget, false);

  const partialEval = evaluatePriceTarget(
    { kind: 'range', min: 400000, max: 1000000 },
    { enabled: true, discountPercent: 20, maxDiscount: 0, minOrder: 500000, targetBudget: 0 }
  );
  assert.equal(partialEval.appliedState, 'partial');
  assert.equal(partialEval.priceDisplay, '400.000₫ - 800.000₫');
  assert.equal(partialEval.withinBudget, false);

  const belowMinEval = evaluatePriceTarget(
    { kind: 'single', min: 300000, max: 300000 },
    { enabled: true, discountPercent: 20, maxDiscount: 0, minOrder: 500000, targetBudget: 400000 }
  );
  assert.equal(belowMinEval.appliedState, 'none');
  assert.equal(belowMinEval.compactValue, 'Chưa đạt ĐTT');
  assert.equal(belowMinEval.withinBudget, false);
});

test('evaluateVouchersForPrice ranks eligible best price, handles ties, and tracks ranges', () => {
  const vouchers = [
    {
      id: 'v-ineligible',
      name: 'Xtra 300k',
      type: 'percent',
      discountPercent: 50,
      maxDiscount: 300000,
      minOrder: 1000000,
      source: 'user'
    },
    {
      id: 'v-shop-approx',
      name: 'Shop -50k',
      type: 'fixed',
      discountAmount: 50000,
      minOrder: 0,
      source: 'shop',
      approximate: true
    },
    {
      id: 'v-user-exact',
      name: 'Video -50k',
      type: 'fixed',
      discountAmount: 50000,
      minOrder: 100000,
      source: 'user',
      approximate: false
    },
    {
      id: 'v-best',
      name: 'Live -20%',
      type: 'percent',
      discountPercent: 20,
      maxDiscount: 100000,
      minOrder: 0,
      source: 'user',
      approximate: false
    }
  ];

  const singleRes = evaluateVouchersForPrice(
    { kind: 'single', min: 400000, max: 400000 },
    vouchers,
    { targetBudget: 350000 }
  );
  assert.equal(singleRes.totalCount, 4);
  assert.equal(singleRes.eligibleCount, 3);
  assert.equal(singleRes.best.voucher.id, 'v-best');
  assert.equal(singleRes.best.evaluation.minResult.finalPrice, 320000);
  assert.equal(singleRes.best.evaluation.withinBudget, true);
  // Tie between exact user and approx shop at 350.000₫ -> exact user wins
  assert.equal(singleRes.items[1].voucher.id, 'v-user-exact');
  assert.equal(singleRes.items[2].voucher.id, 'v-shop-approx');
  assert.equal(singleRes.items[3].voucher.id, 'v-ineligible');

  // Range where one voucher is partial and another is fully applied
  const rangeRes = evaluateVouchersForPrice(
    { kind: 'range', min: 500000, max: 1500000 },
    [
      {
        id: 'partial-only',
        name: 'Đơn 1tr',
        type: 'fixed',
        discountAmount: 200000,
        minOrder: 1000000,
        source: 'user'
      },
      {
        id: 'full-apply',
        name: 'Mã -10%',
        type: 'percent',
        discountPercent: 10,
        maxDiscount: 100000,
        minOrder: 0,
        source: 'user'
      }
    ],
    { targetBudget: 0 }
  );
  assert.equal(rangeRes.best.voucher.id, 'full-apply');
  assert.equal(rangeRes.items[1].evaluation.appliedState, 'partial');
});
