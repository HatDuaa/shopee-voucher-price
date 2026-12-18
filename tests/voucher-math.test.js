'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  formatVnd,
  parseVndNumber,
  parsePriceText,
  calculateVoucherPrice,
  evaluatePriceTarget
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

test('calculateVoucherPrice implements unlimited cap, capped, minOrder, and zero percent', () => {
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
    calculateVoucherPrice(500000, { discountPercent: 20, maxDiscount: 100000, minOrder: 500000 }),
    {
      originalPrice: 500000,
      finalPrice: 400000,
      discountAmount: 100000,
      applied: true,
      capped: false,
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

  assert.deepEqual(
    calculateVoucherPrice(2750000, { discountPercent: 15, maxDiscount: 300000, minOrder: 1000000 }),
    {
      originalPrice: 2750000,
      finalPrice: 2450000,
      discountAmount: 300000,
      applied: true,
      capped: true,
      reason: 'applied'
    }
  );

  assert.deepEqual(
    calculateVoucherPrice(1000000, { discountPercent: 0, maxDiscount: 0, minOrder: 0 }),
    {
      originalPrice: 1000000,
      finalPrice: 1000000,
      discountAmount: 0,
      applied: false,
      capped: false,
      reason: 'zero_percent'
    }
  );

  // Rounds decimal percentage cleanly
  const decimalRes = calculateVoucherPrice(31611, {
    discountPercent: 12.5,
    maxDiscount: 0,
    minOrder: 0
  });
  assert.equal(decimalRes.discountAmount, 3951);
  assert.equal(decimalRes.finalPrice, 27660);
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
  assert.match(rangeEval.tooltip, /1\.349\.000₫ - 2\.450\.000₫/);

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

  const sameSig = evaluatePriceTarget(
    { kind: 'single', min: 300000, max: 300000 },
    { enabled: true, discountPercent: 20, maxDiscount: 0, minOrder: 500000, targetBudget: 400000 }
  );
  assert.equal(belowMinEval.signatureKey, sameSig.signatureKey);
});
