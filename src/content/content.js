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
    strikethroughTags: 'del, s, strike'
  });

  const PDP_URL_RE = /(?:-i\.\d+\.\d+|\/product\/\d+\/\d+)/;
  const SCAN_DEBOUNCE_MS = 120;
  const HIGHLIGHT_CLASS = 'svp-budget-hit';
  const HIGHLIGHT_ATTR = 'data-svp-budget-hit';

  let currentConfig = ConfigApi.normalizeConfig(ConfigApi.DEFAULT_CONFIG);
  let scanTimer = null;
  let lastHref = location.href;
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

  function buildBadgeContent(badgeEl, evaluation, kind) {
    badgeEl.textContent = '';

    const pill = document.createElement('span');
    pill.className = `svp-badge svp-badge--${kind}`;
    if (evaluation.appliedState === 'none') {
      pill.classList.add('svp-badge--muted');
    } else if (evaluation.withinBudget) {
      pill.classList.add('svp-badge--budget-hit');
    }
    pill.title = evaluation.tooltip;

    if (evaluation.compactLabel) {
      const labelEl = document.createElement('span');
      labelEl.className = 'svp-badge__label';
      labelEl.textContent = evaluation.compactLabel;
      pill.appendChild(labelEl);
    }

    const valueEl = document.createElement('span');
    valueEl.className = 'svp-badge__value';
    valueEl.textContent = evaluation.compactValue;
    pill.appendChild(valueEl);

    if (kind === 'pdp') {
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
    }

    badgeEl.appendChild(pill);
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

      const evaluation = MathApi.evaluatePriceTarget(parsed, currentConfig);
      if (!evaluation) {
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

      if (needsCreate || badgeEl.getAttribute('data-svp-key') !== evaluation.signatureKey) {
        buildBadgeContent(badgeEl, evaluation, 'card');
        badgeEl.setAttribute('data-svp-key', evaluation.signatureKey);
      }

      setHighlight(highlightTarget, evaluation.withinBudget);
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

    const evaluation = MathApi.evaluatePriceTarget(parsed, currentConfig);
    if (!evaluation) {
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

    if (needsCreate || badgeEl.getAttribute('data-svp-key') !== evaluation.signatureKey) {
      buildBadgeContent(badgeEl, evaluation, 'pdp');
      badgeEl.setAttribute('data-svp-key', evaluation.signatureKey);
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
        lastHref = location.href;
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
