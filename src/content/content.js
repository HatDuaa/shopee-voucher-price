(function () {
  'use strict';

  const ConfigApi = globalThis.ShopeeVoucherConfig;
  const MathApi = globalThis.ShopeeVoucherMath;

  if (!ConfigApi || !MathApi) {
    return;
  }

  /**
   * Centralized selectors derived from live shopee.vn DOM.
   * Update this object first whenever Shopee changes markup.
   */
  const SELECTORS = Object.freeze({
    badge: '[data-svp-badge="true"]',
    cardLink: 'a[href*="-i."]',
    cardPromoLabel: 'a[href*="-i."] [data-testid="a11y-label"][aria-label="promotion price"]',
    cardPrimaryPrice: '.text-shopee-primary',
    pdpPriceSection: 'section[aria-live="polite"]',
    strikethroughTags: 'del, s, strike',
    shopVoucherHeadingRe: /^(?:mã\s*giảm\s*giá\s*của\s*shop|voucher\s*của\s*shop)$/i,
    saveButtonRe: /^(?:lưu|đã\s*lưu)$/i
  });

  const PDP_URL_RE = /(?:-i\.\d+\.\d+|\/product\/\d+\/\d+)/;
  const SCAN_DEBOUNCE_MS = 120;
  const MAX_SHOP_VOUCHERS = 12;
  const HIGHLIGHT_CLASS = 'svp-budget-hit';
  const HIGHLIGHT_ATTR = 'data-svp-budget-hit';

  let currentConfig = ConfigApi.normalizeConfig(ConfigApi.DEFAULT_CONFIG);
  let scanTimer = null;
  let lastHref = location.href;
  let lastPathname = location.pathname;
  let pdpListExpanded = false;
  let shopVoucherCache = { pathname: location.pathname, items: [] };
  let observer = null;
  let isMutatingOwnDom = false;

  function isElementVisible(el) {
    if (!el || el.nodeType !== Node.ELEMENT_NODE) {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function hasStrikethrough(el, stopAt) {
    let cursor = el;
    while (cursor && cursor !== stopAt && cursor.nodeType === Node.ELEMENT_NODE) {
      if (cursor.matches && cursor.matches(SELECTORS.strikethroughTags)) {
        return true;
      }
      const cs = getComputedStyle(cursor);
      if (cs.textDecorationLine && cs.textDecorationLine.includes('line-through')) {
        return true;
      }
      cursor = cursor.parentElement;
    }
    return false;
  }

  function isOwnElement(node) {
    if (!node) {
      return false;
    }
    const el = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
    return Boolean(el && el.closest && el.closest(SELECTORS.badge));
  }

  function runWithObserverGuard(fn) {
    isMutatingOwnDom = true;
    try {
      fn();
    } finally {
      isMutatingOwnDom = false;
    }
  }

  function setHighlight(targetEl, active) {
    if (!targetEl) {
      return;
    }
    const alreadyActive = targetEl.getAttribute(HIGHLIGHT_ATTR) === 'true';
    if (active && !alreadyActive) {
      targetEl.classList.add(HIGHLIGHT_CLASS);
      targetEl.setAttribute(HIGHLIGHT_ATTR, 'true');
    } else if (!active && alreadyActive) {
      targetEl.classList.remove(HIGHLIGHT_CLASS);
      targetEl.removeAttribute(HIGHLIGHT_ATTR);
    }
  }

  function cleanupAll() {
    runWithObserverGuard(() => {
      document.querySelectorAll(SELECTORS.badge).forEach((node) => node.remove());
      document.querySelectorAll(`[${HIGHLIGHT_ATTR}="true"]`).forEach((node) => {
        node.classList.remove(HIGHLIGHT_CLASS);
        node.removeAttribute(HIGHLIGHT_ATTR);
      });
    });
  }

  function getActiveUserVouchers() {
    const list = Array.isArray(currentConfig.vouchers) ? currentConfig.vouchers : [];
    return list.filter((v) => v && v.enabled);
  }

  function extractVouchersFromContainer(container) {
    if (!container) {
      return [];
    }

    const found = [];
    const nodes = Array.from(container.querySelectorAll('div, span, button, li'));

    for (const node of nodes) {
      if (isOwnElement(node) || !isElementVisible(node)) {
        continue;
      }
      const text = MathApi.normalizeText(node.textContent);
      if (!text || text.length > 220 || !/giảm/i.test(text)) {
        continue;
      }

      const parsed = MathApi.parseShopVoucherText(text);
      if (!parsed) {
        continue;
      }

      // Skip outer wrappers that wrap multiple distinct vouchers
      const hasMultipleVoucherChildren = Array.from(node.children).filter((child) => {
        const childText = MathApi.normalizeText(child.textContent);
        return Boolean(childText && MathApi.parseShopVoucherText(childText));
      }).length >= 2;
      if (hasMultipleVoucherChildren) {
        continue;
      }

      // Prefer a tighter child when the parent adds no extra cap/minOrder detail
      const hasTighterSameOrBetterChild = Array.from(node.children).some((child) => {
        const childParsed = MathApi.parseShopVoucherText(child.textContent);
        if (!childParsed) {
          return false;
        }
        return !childParsed.approximate || parsed.approximate;
      });
      if (hasTighterSameOrBetterChild) {
        continue;
      }

      found.push(parsed);
    }

    return found;
  }

  function extractShopVouchersFromDom() {
    if (!PDP_URL_RE.test(location.pathname) || !currentConfig.includeShopVouchers) {
      return [];
    }

    if (shopVoucherCache.pathname !== location.pathname) {
      shopVoucherCache = { pathname: location.pathname, items: [] };
    }

    const discovered = [];

    // Strategy A: Inline "Mã giảm giá của Shop / Voucher của Shop" section on PDP
    const headingCandidates = document.querySelectorAll('h2, h3, div, span');
    for (const el of headingCandidates) {
      if (isOwnElement(el) || el.children.length > 1) {
        continue;
      }
      const headingText = MathApi.normalizeText(el.textContent);
      if (!SELECTORS.shopVoucherHeadingRe.test(headingText)) {
        continue;
      }

      let container = el.closest('section');
      if (
        !container ||
        container.textContent.length > 2500 ||
        container.querySelectorAll('h2').length > 1
      ) {
        container = el.parentElement;
      }
      if (container) {
        discovered.push(...extractVouchersFromContainer(container));
      }
    }

    // Strategy B: Open voucher popover / drawer with "Lưu" / "Đã lưu" buttons
    const buttons = document.querySelectorAll('button');
    for (const btn of buttons) {
      if (isOwnElement(btn) || !isElementVisible(btn)) {
        continue;
      }
      const btnText = MathApi.normalizeText(btn.textContent);
      if (!SELECTORS.saveButtonRe.test(btnText)) {
        continue;
      }

      let card = btn.parentElement;
      for (let depth = 0; depth < 3 && card; depth += 1) {
        const cardText = MathApi.normalizeText(card.textContent);
        if (cardText.length > 220) {
          break;
        }
        if (/giảm/i.test(cardText) && /(?:đơn\s*(?:tối\s*thiểu|từ)|tối\s*đa)/i.test(cardText)) {
          const parsed = MathApi.parseShopVoucherText(cardText);
          if (parsed) {
            discovered.push(parsed);
            break;
          }
        }
        card = card.parentElement;
      }
    }

    if (discovered.length > 0) {
      shopVoucherCache = {
        pathname: location.pathname,
        items: MathApi.deduplicateShopVouchers([...shopVoucherCache.items, ...discovered]).slice(
          0,
          MAX_SHOP_VOUCHERS
        )
      };
    }

    return shopVoucherCache.items;
  }

  function createSourcePill(source) {
    const pill = document.createElement('span');
    pill.className = `svp-badge__source svp-badge__source--${source === 'shop' ? 'shop' : 'user'}`;
    pill.textContent = source === 'shop' ? 'Mã Shop' : 'Tự lưu';
    return pill;
  }

  function buildCardBadgeContent(badgeEl, result) {
    badgeEl.textContent = '';

    const best = result.best;
    if (!best) {
      return;
    }

    const { voucher, evaluation } = best;
    const pill = document.createElement('span');
    pill.className = 'svp-badge svp-badge--card';
    if (evaluation.appliedState === 'none') {
      pill.classList.add('svp-badge--muted');
    } else if (evaluation.withinBudget) {
      pill.classList.add('svp-badge--budget-hit');
    }

    let tooltip = evaluation.tooltip;
    if (result.totalCount > 1) {
      tooltip += ` • Đã so sánh ${result.totalCount} mã đang bật`;
    }
    pill.title = tooltip;

    const labelEl = document.createElement('span');
    labelEl.className = 'svp-badge__label';
    labelEl.textContent = voucher.name ? `${voucher.name}:` : evaluation.compactLabel;
    pill.appendChild(labelEl);

    const valueEl = document.createElement('span');
    valueEl.className = 'svp-badge__value';
    valueEl.textContent = evaluation.compactValue;
    pill.appendChild(valueEl);

    badgeEl.appendChild(pill);
  }

  function getToggleLabel(expanded, totalCount) {
    if (expanded) {
      return 'Thu gọn ▴';
    }
    return totalCount > 1 ? `So sánh ${totalCount} mã ▾` : 'Chi tiết mã ▾';
  }

  function buildPdpBadgeContent(badgeEl, result) {
    badgeEl.textContent = '';

    const best = result.best;
    if (!best) {
      return;
    }

    const { voucher, evaluation } = best;

    const header = document.createElement('div');
    header.className = 'svp-pdp-header';

    const pill = document.createElement('span');
    pill.className = 'svp-badge svp-badge--pdp';
    if (evaluation.appliedState === 'none') {
      pill.classList.add('svp-badge--muted');
    } else if (evaluation.withinBudget) {
      pill.classList.add('svp-badge--budget-hit');
    }
    pill.title = evaluation.tooltip;

    const labelEl = document.createElement('span');
    labelEl.className = 'svp-badge__label';
    labelEl.textContent = voucher.name ? `${voucher.name}:` : evaluation.compactLabel;
    pill.appendChild(labelEl);

    if (voucher.source === 'shop') {
      pill.appendChild(createSourcePill('shop'));
    }

    const valueEl = document.createElement('span');
    valueEl.className = 'svp-badge__value';
    valueEl.textContent = evaluation.compactValue;
    pill.appendChild(valueEl);

    if (evaluation.detailNote && evaluation.appliedState !== 'none') {
      const metaEl = document.createElement('span');
      metaEl.className = 'svp-badge__meta';
      metaEl.textContent = `(${evaluation.detailNote})`;
      pill.appendChild(metaEl);
    }

    if (evaluation.withinBudget) {
      const chipEl = document.createElement('span');
      chipEl.className = 'svp-badge__chip';
      chipEl.textContent = evaluation.allWithinBudget ? 'Đạt ngân sách' : 'Có mức đạt NS';
      pill.appendChild(chipEl);
    }

    header.appendChild(pill);

    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = 'svp-list-toggle';
    toggleBtn.setAttribute('aria-expanded', pdpListExpanded ? 'true' : 'false');
    toggleBtn.textContent = getToggleLabel(pdpListExpanded, result.totalCount);

    const panel = document.createElement('div');
    panel.className = 'svp-voucher-panel';
    panel.hidden = !pdpListExpanded;

    toggleBtn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      pdpListExpanded = !pdpListExpanded;
      runWithObserverGuard(() => {
        panel.hidden = !pdpListExpanded;
        toggleBtn.setAttribute('aria-expanded', pdpListExpanded ? 'true' : 'false');
        toggleBtn.textContent = getToggleLabel(pdpListExpanded, result.totalCount);
      });
    });

    header.appendChild(toggleBtn);
    badgeEl.appendChild(header);

    const panelHead = document.createElement('div');
    panelHead.className = 'svp-voucher-panel__head';

    const headTitle = document.createElement('span');
    headTitle.textContent = `So sánh mã (${result.eligibleCount}/${result.totalCount} đủ điều kiện)`;
    panelHead.appendChild(headTitle);

    const headHint = document.createElement('span');
    headHint.textContent = 'Xếp theo giá tốt nhất';
    panelHead.appendChild(headHint);

    panel.appendChild(panelHead);

    result.items.forEach((item, index) => {
      const row = document.createElement('div');
      row.className = 'svp-voucher-row';
      const isEligible = item.evaluation.appliedState !== 'none';
      const isBest = index === 0 && isEligible;

      if (!isEligible) {
        row.classList.add('svp-voucher-row--muted');
      } else if (item.evaluation.withinBudget) {
        row.classList.add('svp-voucher-row--budget');
      } else if (isBest) {
        row.classList.add('svp-voucher-row--best');
      }

      const infoCol = document.createElement('div');
      infoCol.className = 'svp-voucher-row__info';

      const titleRow = document.createElement('div');
      titleRow.className = 'svp-voucher-row__title';

      const nameEl = document.createElement('span');
      nameEl.className = 'svp-voucher-row__name';
      nameEl.textContent = item.voucher.name;
      titleRow.appendChild(nameEl);

      titleRow.appendChild(createSourcePill(item.voucher.source));

      if (isBest) {
        const bestTag = document.createElement('span');
        bestTag.className = 'svp-row-tag svp-row-tag--best';
        bestTag.textContent = 'Tốt nhất';
        titleRow.appendChild(bestTag);
      }

      const ruleEl = document.createElement('div');
      ruleEl.className = 'svp-voucher-row__rule';
      ruleEl.textContent = MathApi.formatRuleSummary(item.voucher);

      infoCol.appendChild(titleRow);
      infoCol.appendChild(ruleEl);

      const priceCol = document.createElement('div');
      priceCol.className = 'svp-voucher-row__price';

      const finalEl = document.createElement('span');
      finalEl.className = 'svp-voucher-row__final';
      finalEl.textContent = item.evaluation.compactValue;
      priceCol.appendChild(finalEl);

      const savedEl = document.createElement('span');
      savedEl.className = 'svp-voucher-row__saved';
      if (!isEligible) {
        savedEl.textContent = `Cần ≥ ${MathApi.formatVnd(item.voucher.minOrder)}`;
      } else {
        savedEl.textContent = item.evaluation.detailNote;
      }
      priceCol.appendChild(savedEl);

      row.appendChild(infoCol);
      row.appendChild(priceCol);
      panel.appendChild(row);
    });

    badgeEl.appendChild(panel);
  }

  function getCardHighlightTarget(cardLink) {
    if (!cardLink) {
      return null;
    }
    const cs = getComputedStyle(cardLink);
    if (cs.display === 'contents' && cardLink.firstElementChild) {
      return cardLink.firstElementChild;
    }
    return cardLink;
  }

  function findCardInsertAnchor(priceBox, cardLink) {
    let candidate = priceBox;
    while (candidate && candidate.parentElement && candidate.parentElement !== cardLink) {
      const parent = candidate.parentElement;
      const parentStyle = getComputedStyle(parent);
      const isVerticalContainer =
        (parentStyle.display.includes('flex') && parentStyle.flexDirection.startsWith('column')) ||
        parentStyle.display === 'block' ||
        parentStyle.display === 'grid';

      if (isVerticalContainer) {
        return { insertAfterEl: candidate, containerEl: parent };
      }
      candidate = parent;
    }

    if (candidate && candidate.parentElement) {
      return { insertAfterEl: candidate, containerEl: candidate.parentElement };
    }
    return null;
  }

  function collectCardPriceBoxes() {
    const seenLinks = new Set();
    const results = [];

    document.querySelectorAll(SELECTORS.cardPromoLabel).forEach((labelEl) => {
      const cardLink = labelEl.closest(SELECTORS.cardLink);
      const priceBox = labelEl.parentElement;
      if (!cardLink || !priceBox || seenLinks.has(cardLink)) {
        return;
      }
      if (hasStrikethrough(priceBox, cardLink)) {
        return;
      }
      seenLinks.add(cardLink);
      results.push({ cardLink, priceBox });
    });

    // Fallback when Shopee omits aria-label="promotion price"
    document.querySelectorAll(SELECTORS.cardLink).forEach((cardLink) => {
      if (seenLinks.has(cardLink)) {
        return;
      }
      const candidates = cardLink.querySelectorAll(SELECTORS.cardPrimaryPrice);
      for (const priceBox of candidates) {
        if (isOwnElement(priceBox) || hasStrikethrough(priceBox, cardLink)) {
          continue;
        }
        const parsed = MathApi.parsePriceText(priceBox.textContent);
        if (parsed) {
          seenLinks.add(cardLink);
          results.push({ cardLink, priceBox });
          break;
        }
      }
    });

    return results;
  }

  function updateCardBadges() {
    const activeVouchers = getActiveUserVouchers();
    if (activeVouchers.length === 0) {
      document.querySelectorAll('[data-svp-badge="true"][data-svp-kind="card"]').forEach((n) => n.remove());
      document.querySelectorAll(`[${HIGHLIGHT_ATTR}="true"]`).forEach((n) => {
        n.classList.remove(HIGHLIGHT_CLASS);
        n.removeAttribute(HIGHLIGHT_ATTR);
      });
      return;
    }

    const entries = collectCardPriceBoxes();

    entries.forEach(({ cardLink, priceBox }) => {
      const parsed = MathApi.parsePriceText(priceBox.textContent);
      const placement = findCardInsertAnchor(priceBox, cardLink);
      const highlightTarget = getCardHighlightTarget(cardLink);

      if (!parsed || !placement) {
        cardLink.querySelectorAll('[data-svp-badge="true"][data-svp-kind="card"]').forEach((n) => n.remove());
        setHighlight(highlightTarget, false);
        return;
      }

      const result = MathApi.evaluateVouchersForPrice(parsed, activeVouchers, {
        targetBudget: currentConfig.targetBudget
      });
      if (!result || !result.best) {
        cardLink.querySelectorAll('[data-svp-badge="true"][data-svp-kind="card"]').forEach((n) => n.remove());
        setHighlight(highlightTarget, false);
        return;
      }

      const { insertAfterEl, containerEl } = placement;
      const existingList = Array.from(
        cardLink.querySelectorAll('[data-svp-badge="true"][data-svp-kind="card"]')
      );
      let badgeEl = existingList.shift() || null;
      existingList.forEach((dup) => dup.remove());

      const needsCreate = !badgeEl;
      if (needsCreate) {
        badgeEl = document.createElement('div');
        badgeEl.className = 'svp-badge-row svp-badge-row--card';
        badgeEl.setAttribute('data-svp-badge', 'true');
        badgeEl.setAttribute('data-svp-kind', 'card');
      }

      const needsPosition =
        badgeEl.parentElement !== containerEl || badgeEl.previousElementSibling !== insertAfterEl;
      if (needsPosition) {
        insertAfterEl.insertAdjacentElement('afterend', badgeEl);
      }

      if (needsCreate || badgeEl.getAttribute('data-svp-key') !== result.signatureKey) {
        buildCardBadgeContent(badgeEl, result);
        badgeEl.setAttribute('data-svp-key', result.signatureKey);
      }

      setHighlight(highlightTarget, result.best.evaluation.withinBudget);
    });
  }

  function findPdpPriceElement(section) {
    const candidates = Array.from(section.querySelectorAll('div, span')).filter((el) => {
      if (isOwnElement(el) || !isElementVisible(el) || hasStrikethrough(el, section)) {
        return false;
      }
      return Boolean(MathApi.parsePriceText(el.textContent));
    });

    if (candidates.length === 0) {
      return null;
    }

    candidates.sort((a, b) => {
      const fsA = parseFloat(getComputedStyle(a).fontSize) || 0;
      const fsB = parseFloat(getComputedStyle(b).fontSize) || 0;
      if (fsB !== fsA) {
        return fsB - fsA;
      }
      return a.querySelectorAll('*').length - b.querySelectorAll('*').length;
    });

    return candidates[0];
  }

  function updatePdpBadge() {
    const isPdp = PDP_URL_RE.test(location.pathname);
    const existingPdpBadges = Array.from(
      document.querySelectorAll('[data-svp-badge="true"][data-svp-kind="pdp"]')
    );

    if (!isPdp) {
      existingPdpBadges.forEach((n) => n.remove());
      return;
    }

    const activeUserVouchers = getActiveUserVouchers();
    const shopVouchers = currentConfig.includeShopVouchers ? extractShopVouchersFromDom() : [];
    const combinedVouchers = [...activeUserVouchers, ...shopVouchers];

    if (combinedVouchers.length === 0) {
      existingPdpBadges.forEach((n) => n.remove());
      return;
    }

    const section = document.querySelector(SELECTORS.pdpPriceSection);
    const priceEl = section ? findPdpPriceElement(section) : null;

    if (!section || !priceEl || !section.parentElement) {
      existingPdpBadges.forEach((n) => n.remove());
      return;
    }

    const parsed = MathApi.parsePriceText(priceEl.textContent);
    if (!parsed) {
      existingPdpBadges.forEach((n) => n.remove());
      return;
    }

    const result = MathApi.evaluateVouchersForPrice(parsed, combinedVouchers, {
      targetBudget: currentConfig.targetBudget
    });
    if (!result || !result.best) {
      existingPdpBadges.forEach((n) => n.remove());
      return;
    }

    let badgeEl = existingPdpBadges.shift() || null;
    existingPdpBadges.forEach((dup) => dup.remove());

    const needsCreate = !badgeEl;
    if (needsCreate) {
      badgeEl = document.createElement('div');
      badgeEl.className = 'svp-badge-row svp-badge-row--pdp';
      badgeEl.setAttribute('data-svp-badge', 'true');
      badgeEl.setAttribute('data-svp-kind', 'pdp');
    }

    const needsPosition =
      badgeEl.parentElement !== section.parentElement || badgeEl.previousElementSibling !== section;
    if (needsPosition) {
      section.insertAdjacentElement('afterend', badgeEl);
    }

    if (needsCreate || badgeEl.getAttribute('data-svp-key') !== result.signatureKey) {
      buildPdpBadgeContent(badgeEl, result);
      badgeEl.setAttribute('data-svp-key', result.signatureKey);
    }
  }

  function scanPage() {
    if (!currentConfig.enabled) {
      cleanupAll();
      return;
    }

    runWithObserverGuard(() => {
      updatePdpBadge();
      updateCardBadges();
    });
  }

  function scheduleScan() {
    if (scanTimer !== null) {
      clearTimeout(scanTimer);
    }
    scanTimer = setTimeout(() => {
      scanTimer = null;
      if (location.href !== lastHref) {
        const pathChanged = location.pathname !== lastPathname;
        lastHref = location.href;
        if (pathChanged) {
          lastPathname = location.pathname;
          pdpListExpanded = false;
          shopVoucherCache = { pathname: location.pathname, items: [] };
        }
        cleanupAll();
      }
      scanPage();
    }, SCAN_DEBOUNCE_MS);
  }

  function isOwnMutation(mutation) {
    if (isOwnElement(mutation.target)) {
      return true;
    }
    if (mutation.type === 'childList') {
      const touched = [...mutation.addedNodes, ...mutation.removedNodes];
      if (touched.length > 0 && touched.every(isOwnElement)) {
        return true;
      }
    }
    return false;
  }

  function startObserver() {
    if (observer || !document.body) {
      return;
    }
    observer = new MutationObserver((mutations) => {
      if (isMutatingOwnDom) {
        return;
      }
      if (mutations.every(isOwnMutation)) {
        return;
      }
      scheduleScan();
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true
    });
  }

  function bindEvents() {
    window.addEventListener('popstate', scheduleScan);
    window.addEventListener('hashchange', scheduleScan);

    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName !== 'sync' || !changes[ConfigApi.STORAGE_KEY]) {
          return;
        }
        currentConfig = ConfigApi.normalizeConfig(changes[ConfigApi.STORAGE_KEY].newValue);
        scanPage();
      });
    }
  }

  function init() {
    bindEvents();
    startObserver();

    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.sync) {
      chrome.storage.sync.get([ConfigApi.STORAGE_KEY], (items) => {
        currentConfig = ConfigApi.normalizeConfig(items && items[ConfigApi.STORAGE_KEY]);
        scanPage();
      });
    } else {
      scanPage();
    }
  }

  init();
})();
