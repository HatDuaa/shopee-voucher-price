(function () {
  'use strict';

  const ConfigApi = globalThis.ShopeeVoucherConfig;
  const MathApi = globalThis.ShopeeVoucherMath;

  const PREVIEW_PRICES = [500000, 2000000];
  const SAVE_DEBOUNCE_MS = 120;

  const elements = {
    enabledInput: document.getElementById('enabledInput'),
    discountPercentInput: document.getElementById('discountPercentInput'),
    maxDiscountInput: document.getElementById('maxDiscountInput'),
    minOrderInput: document.getElementById('minOrderInput'),
    targetBudgetInput: document.getElementById('targetBudgetInput'),
    maxDiscountPresets: document.getElementById('maxDiscountPresets'),
    settingsPanel: document.getElementById('settingsPanel'),
    previewRule: document.getElementById('previewRule'),
    previewSamples: document.getElementById('previewSamples'),
    statusText: document.getElementById('statusText'),
    resetBtn: document.getElementById('resetBtn')
  };

  let saveTimer = null;

  function readFormConfig() {
    return ConfigApi.normalizeConfig({
      enabled: elements.enabledInput.checked,
      discountPercent: elements.discountPercentInput.value,
      maxDiscount: elements.maxDiscountInput.value,
      minOrder: elements.minOrderInput.value,
      targetBudget: elements.targetBudgetInput.value
    });
  }

  function renderPresets(activeValue) {
    elements.maxDiscountPresets.querySelectorAll('.preset-btn').forEach((btn) => {
      const btnVal = Number(btn.getAttribute('data-value'));
      btn.classList.toggle('preset-btn--active', btnVal === activeValue);
    });
  }

  function renderPreview(config) {
    elements.settingsPanel.classList.toggle('panel--disabled', !config.enabled);
    elements.previewRule.textContent = config.enabled
      ? `Đang áp dụng: ${MathApi.formatRuleSummary(config)}`
      : 'Extension đang tạm tắt trên Shopee';

    elements.previewSamples.textContent = '';
    PREVIEW_PRICES.forEach((samplePrice) => {
      const evalResult = MathApi.evaluatePriceTarget(
        { kind: 'single', min: samplePrice, max: samplePrice },
        config
      );
      const row = document.createElement('div');
      row.className = 'preview-item';

      const left = document.createElement('span');
      left.textContent = `${MathApi.formatVnd(samplePrice)} →`;

      const right = document.createElement('span');
      right.className = 'preview-item__result';
      if (evalResult.appliedState === 'none') {
        right.classList.add('preview-item__result--muted');
        right.textContent = evalResult.compactValue;
      } else {
        if (evalResult.withinBudget) {
          right.classList.add('preview-item__result--hit');
        }
        const suffix = evalResult.minResult.capped ? ' (chạm trần)' : '';
        const hitTag = evalResult.withinBudget ? ' ✓' : '';
        right.textContent = `${evalResult.priceDisplay}${suffix}${hitTag}`;
      }

      row.appendChild(left);
      row.appendChild(right);
      elements.previewSamples.appendChild(row);
    });
  }

  function applyConfigToForm(config) {
    elements.enabledInput.checked = config.enabled;
    elements.discountPercentInput.value = String(config.discountPercent);
    elements.maxDiscountInput.value = String(config.maxDiscount);
    elements.minOrderInput.value = String(config.minOrder);
    elements.targetBudgetInput.value = String(config.targetBudget);
    renderPresets(config.maxDiscount);
    renderPreview(config);
  }

  function updateStatus(config, message) {
    elements.statusText.textContent = message;
    elements.statusText.classList.toggle('status--off', !config.enabled);
  }

  function persistConfig(config) {
    if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.sync) {
      updateStatus(config, 'Đã cập nhật (xem thử)');
      return;
    }

    chrome.storage.sync.set({ [ConfigApi.STORAGE_KEY]: config }, () => {
      if (chrome.runtime && chrome.runtime.lastError) {
        updateStatus(config, 'Lỗi lưu cấu hình');
        return;
      }
      updateStatus(config, config.enabled ? 'Đã lưu & áp dụng trực tiếp' : 'Đã tắt hiển thị badge');
    });
  }

  function handleChange(immediate = false) {
    const config = readFormConfig();
    renderPresets(config.maxDiscount);
    renderPreview(config);

    if (saveTimer !== null) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }

    if (immediate) {
      persistConfig(config);
    } else {
      updateStatus(config, 'Đang lưu...');
      saveTimer = setTimeout(() => {
        saveTimer = null;
        persistConfig(readFormConfig());
      }, SAVE_DEBOUNCE_MS);
    }
  }

  function buildPresetButtons() {
    elements.maxDiscountPresets.textContent = '';
    ConfigApi.MAX_DISCOUNT_PRESETS.forEach((preset) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'preset-btn';
      btn.setAttribute('data-value', String(preset.value));
      btn.textContent = preset.label;
      btn.addEventListener('click', () => {
        elements.maxDiscountInput.value = String(preset.value);
        handleChange(true);
      });
      elements.maxDiscountPresets.appendChild(btn);
    });
  }

  function bindEvents() {
    elements.enabledInput.addEventListener('change', () => handleChange(true));

    [
      elements.discountPercentInput,
      elements.maxDiscountInput,
      elements.minOrderInput,
      elements.targetBudgetInput
    ].forEach((input) => {
      input.addEventListener('input', () => handleChange(false));
      input.addEventListener('blur', () => {
        const normalized = readFormConfig();
        applyConfigToForm(normalized);
        persistConfig(normalized);
      });
    });

    elements.resetBtn.addEventListener('click', () => {
      const defaults = ConfigApi.normalizeConfig(ConfigApi.DEFAULT_CONFIG);
      applyConfigToForm(defaults);
      persistConfig(defaults);
    });
  }

  function init() {
    buildPresetButtons();
    bindEvents();

    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.sync) {
      chrome.storage.sync.get([ConfigApi.STORAGE_KEY], (items) => {
        const loaded = ConfigApi.normalizeConfig(items && items[ConfigApi.STORAGE_KEY]);
        applyConfigToForm(loaded);
        updateStatus(loaded, loaded.enabled ? 'Đang bật trên shopee.vn' : 'Đang tạm tắt');
      });
    } else {
      const defaults = ConfigApi.normalizeConfig(ConfigApi.DEFAULT_CONFIG);
      applyConfigToForm(defaults);
    }
  }

  init();
})();
