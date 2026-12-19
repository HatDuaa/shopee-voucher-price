(function () {
  'use strict';

  const ConfigApi = globalThis.ShopeeVoucherConfig;
  const MathApi = globalThis.ShopeeVoucherMath;

  const PREVIEW_PRICES = [500000, 2000000];
  const SAVE_DEBOUNCE_MS = 120;

  const elements = {
    enabledInput: document.getElementById('enabledInput'),
    targetBudgetInput: document.getElementById('targetBudgetInput'),
    includeShopVouchersInput: document.getElementById('includeShopVouchersInput'),
    settingsPanel: document.getElementById('settingsPanel'),
    voucherCountTitle: document.getElementById('voucherCountTitle'),
    addVoucherBtn: document.getElementById('addVoucherBtn'),
    voucherList: document.getElementById('voucherList'),
    voucherEditor: document.getElementById('voucherEditor'),
    editorTitle: document.getElementById('editorTitle'),
    editorNameInput: document.getElementById('editorNameInput'),
    typePercentBtn: document.getElementById('typePercentBtn'),
    typeFixedBtn: document.getElementById('typeFixedBtn'),
    percentFields: document.getElementById('percentFields'),
    fixedFields: document.getElementById('fixedFields'),
    editorPercentInput: document.getElementById('editorPercentInput'),
    editorMaxDiscountInput: document.getElementById('editorMaxDiscountInput'),
    editorFixedAmountInput: document.getElementById('editorFixedAmountInput'),
    editorMinOrderInput: document.getElementById('editorMinOrderInput'),
    maxDiscountPresets: document.getElementById('maxDiscountPresets'),
    fixedDiscountPresets: document.getElementById('fixedDiscountPresets'),
    editorError: document.getElementById('editorError'),
    cancelEditBtn: document.getElementById('cancelEditBtn'),
    saveVoucherBtn: document.getElementById('saveVoucherBtn'),
    previewRule: document.getElementById('previewRule'),
    previewSamples: document.getElementById('previewSamples'),
    statusText: document.getElementById('statusText'),
    resetBtn: document.getElementById('resetBtn')
  };

  let currentConfig = ConfigApi.normalizeConfig(null);
  let editingId = null;
  let editorType = 'percent';
  let saveTimer = null;

  function updateStatus(message) {
    elements.statusText.textContent = message;
    elements.statusText.classList.toggle('status--off', !currentConfig.enabled);
  }

  function persistConfig(nextConfig, message) {
    currentConfig = ConfigApi.normalizeConfig(nextConfig);
    renderAll();

    if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.sync) {
      updateStatus(message || 'Đã cập nhật (xem thử)');
      return;
    }

    chrome.storage.sync.set({ [ConfigApi.STORAGE_KEY]: currentConfig }, () => {
      if (chrome.runtime && chrome.runtime.lastError) {
        updateStatus('Lỗi lưu cấu hình');
        return;
      }
      if (message) {
        updateStatus(message);
      } else {
        updateStatus(
          currentConfig.enabled ? 'Đã lưu & áp dụng trực tiếp' : 'Đã tắt hiển thị badge'
        );
      }
    });
  }

  function scheduleBudgetSave() {
    currentConfig = ConfigApi.normalizeConfig({
      ...currentConfig,
      targetBudget: elements.targetBudgetInput.value
    });
    renderPreview();

    if (saveTimer !== null) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }

    updateStatus('Đang lưu...');
    saveTimer = setTimeout(() => {
      saveTimer = null;
      persistConfig(
        {
          ...currentConfig,
          targetBudget: elements.targetBudgetInput.value
        },
        currentConfig.enabled ? 'Đã lưu & áp dụng trực tiếp' : 'Đã tắt hiển thị badge'
      );
    }, SAVE_DEBOUNCE_MS);
  }

  function setEditorType(type) {
    editorType = type === 'fixed' ? 'fixed' : 'percent';
    elements.typePercentBtn.classList.toggle('type-btn--active', editorType === 'percent');
    elements.typeFixedBtn.classList.toggle('type-btn--active', editorType === 'fixed');
    elements.percentFields.hidden = editorType !== 'percent';
    elements.fixedFields.hidden = editorType !== 'fixed';
    renderEditorPresets();
  }

  function renderPresetRow(container, presets, activeValue, onSelect) {
    container.textContent = '';
    presets.forEach((preset) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'preset-btn';
      if (preset.value === activeValue) {
        btn.classList.add('preset-btn--active');
      }
      btn.textContent = preset.label;
      btn.addEventListener('click', () => onSelect(preset.value));
      container.appendChild(btn);
    });
  }

  function renderEditorPresets() {
    const maxVal = ConfigApi.parseNonNegativeInt(elements.editorMaxDiscountInput.value, 0);
    renderPresetRow(
      elements.maxDiscountPresets,
      ConfigApi.MAX_DISCOUNT_PRESETS,
      maxVal,
      (value) => {
        elements.editorMaxDiscountInput.value = String(value);
        renderEditorPresets();
      }
    );

    const fixedVal = ConfigApi.parseNonNegativeInt(elements.editorFixedAmountInput.value, 0);
    renderPresetRow(
      elements.fixedDiscountPresets,
      ConfigApi.FIXED_DISCOUNT_PRESETS,
      fixedVal,
      (value) => {
        elements.editorFixedAmountInput.value = String(value);
        renderEditorPresets();
      }
    );
  }

  function showEditorError(msg) {
    if (!msg) {
      elements.editorError.hidden = true;
      elements.editorError.textContent = '';
      return;
    }
    elements.editorError.hidden = false;
    elements.editorError.textContent = msg;
  }

  function openEditor(voucher) {
    showEditorError('');
    if (voucher) {
      editingId = voucher.id;
      elements.editorTitle.textContent = 'Sửa mã giảm giá';
      elements.editorNameInput.value = voucher.name;
      elements.editorPercentInput.value = String(voucher.type === 'percent' ? voucher.discountPercent : 20);
      elements.editorMaxDiscountInput.value = String(voucher.maxDiscount || 0);
      elements.editorFixedAmountInput.value = String(voucher.type === 'fixed' ? voucher.discountAmount : 30000);
      elements.editorMinOrderInput.value = String(voucher.minOrder || 0);
      setEditorType(voucher.type);
    } else {
      editingId = null;
      elements.editorTitle.textContent = 'Thêm mã mới';
      elements.editorNameInput.value = '';
      elements.editorPercentInput.value = '20';
      elements.editorMaxDiscountInput.value = '50000';
      elements.editorFixedAmountInput.value = '30000';
      elements.editorMinOrderInput.value = '0';
      setEditorType('percent');
    }

    elements.voucherEditor.hidden = false;
    elements.editorNameInput.focus();
  }

  function closeEditor() {
    editingId = null;
    showEditorError('');
    elements.voucherEditor.hidden = true;
  }

  function handleSaveVoucher(event) {
    event.preventDefault();
    showEditorError('');

    const rawName = elements.editorNameInput.value.trim();
    const minOrder = ConfigApi.parseNonNegativeInt(elements.editorMinOrderInput.value, 0);

    let draft;
    if (editorType === 'fixed') {
      const discountAmount = ConfigApi.parseNonNegativeInt(elements.editorFixedAmountInput.value, 0);
      if (discountAmount <= 0) {
        showEditorError('Số tiền giảm phải lớn hơn 0₫.');
        return;
      }
      draft = ConfigApi.normalizeVoucher({
        id: editingId || ConfigApi.createVoucherId(),
        name: rawName,
        enabled: true,
        type: 'fixed',
        discountAmount,
        minOrder,
        source: 'user',
        approximate: false
      });
    } else {
      const discountPercent = ConfigApi.normalizeDiscountPercent(
        elements.editorPercentInput.value,
        0
      );
      if (discountPercent <= 0) {
        showEditorError('Phần trăm giảm phải lớn hơn 0%.');
        return;
      }
      const maxDiscount = ConfigApi.parseNonNegativeInt(elements.editorMaxDiscountInput.value, 0);
      draft = ConfigApi.normalizeVoucher({
        id: editingId || ConfigApi.createVoucherId(),
        name: rawName,
        enabled: true,
        type: 'percent',
        discountPercent,
        maxDiscount,
        minOrder,
        source: 'user',
        approximate: false
      });
    }

    const nextVouchers = [...currentConfig.vouchers];
    if (editingId) {
      const idx = nextVouchers.findIndex((v) => v.id === editingId);
      if (idx !== -1) {
        draft.enabled = nextVouchers[idx].enabled;
        nextVouchers[idx] = draft;
      }
    } else {
      if (nextVouchers.length >= ConfigApi.MAX_VOUCHERS) {
        showEditorError(`Tối đa ${ConfigApi.MAX_VOUCHERS} mã trong danh sách.`);
        return;
      }
      nextVouchers.push(draft);
    }

    const wasEditing = Boolean(editingId);
    closeEditor();
    persistConfig(
      { ...currentConfig, vouchers: nextVouchers },
      wasEditing ? 'Đã cập nhật mã' : 'Đã thêm mã mới'
    );
  }

  function renderVoucherList() {
    const list = currentConfig.vouchers;
    const activeCount = list.filter((v) => v.enabled).length;
    elements.voucherCountTitle.textContent = `Danh sách mã (${activeCount} đang bật)`;
    elements.addVoucherBtn.disabled = list.length >= ConfigApi.MAX_VOUCHERS;

    elements.voucherList.textContent = '';

    if (list.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'voucher-empty';
      empty.textContent = 'Chưa có mã nào. Nhấn "+ Thêm mã" để bắt đầu.';
      elements.voucherList.appendChild(empty);
      return;
    }

    list.forEach((voucher) => {
      const row = document.createElement('div');
      row.className = 'voucher-item';
      if (voucher.enabled) {
        row.classList.add('voucher-item--active');
      }

      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.className = 'voucher-item__toggle';
      checkbox.checked = voucher.enabled;
      checkbox.setAttribute('aria-label', `Bật mã ${voucher.name}`);
      checkbox.addEventListener('change', () => {
        const nextVouchers = currentConfig.vouchers.map((item) =>
          item.id === voucher.id ? { ...item, enabled: checkbox.checked } : item
        );
        persistConfig({ ...currentConfig, vouchers: nextVouchers });
      });

      const body = document.createElement('div');
      body.className = 'voucher-item__body';

      const nameEl = document.createElement('div');
      nameEl.className = 'voucher-item__name';
      nameEl.textContent = voucher.name;

      const ruleEl = document.createElement('div');
      ruleEl.className = 'voucher-item__rule';
      ruleEl.textContent = MathApi.formatRuleSummary(voucher);

      body.appendChild(nameEl);
      body.appendChild(ruleEl);

      const actions = document.createElement('div');
      actions.className = 'voucher-item__actions';

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'icon-btn';
      editBtn.textContent = 'Sửa';
      editBtn.addEventListener('click', () => openEditor(voucher));

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'icon-btn icon-btn--danger';
      delBtn.textContent = '×';
      delBtn.title = `Xóa mã ${voucher.name}`;
      delBtn.setAttribute('aria-label', `Xóa mã ${voucher.name}`);
      delBtn.addEventListener('click', () => {
        if (editingId === voucher.id) {
          closeEditor();
        }
        const nextVouchers = currentConfig.vouchers.filter((item) => item.id !== voucher.id);
        persistConfig({ ...currentConfig, vouchers: nextVouchers }, 'Đã xóa mã');
      });

      actions.appendChild(editBtn);
      actions.appendChild(delBtn);

      row.appendChild(checkbox);
      row.appendChild(body);
      row.appendChild(actions);
      elements.voucherList.appendChild(row);
    });
  }

  function renderPreview() {
    elements.settingsPanel.classList.toggle('stack--disabled', !currentConfig.enabled);

    const activeVouchers = currentConfig.vouchers.filter((v) => v.enabled);
    if (!currentConfig.enabled) {
      elements.previewRule.textContent = 'Extension đang tạm tắt trên Shopee';
      elements.previewSamples.textContent = '';
      return;
    }

    if (activeVouchers.length === 0) {
      elements.previewRule.textContent = 'Chưa bật mã nào (badge trên thẻ sản phẩm sẽ tạm ẩn)';
      elements.previewSamples.textContent = '';
      return;
    }

    elements.previewRule.textContent = `Đang so sánh ${activeVouchers.length} mã tự lưu`;
    elements.previewSamples.textContent = '';

    PREVIEW_PRICES.forEach((samplePrice) => {
      const result = MathApi.evaluateVouchersForPrice(
        { kind: 'single', min: samplePrice, max: samplePrice },
        activeVouchers,
        { targetBudget: currentConfig.targetBudget }
      );
      const best = result && result.best;
      if (!best) {
        return;
      }

      const row = document.createElement('div');
      row.className = 'preview-item';

      const left = document.createElement('span');
      left.textContent = `${MathApi.formatVnd(samplePrice)} →`;

      const right = document.createElement('span');
      right.className = 'preview-item__result';

      if (best.evaluation.appliedState === 'none') {
        right.classList.add('preview-item__result--muted');
        right.textContent = 'Chưa đạt ĐTT';
      } else {
        if (best.evaluation.withinBudget) {
          right.classList.add('preview-item__result--hit');
        }
        const hitTag = best.evaluation.withinBudget ? ' ✓' : '';
        right.textContent = `${best.voucher.name}: ${best.evaluation.priceDisplay}${hitTag}`;
      }

      row.appendChild(left);
      row.appendChild(right);
      elements.previewSamples.appendChild(row);
    });
  }

  function renderAll() {
    elements.enabledInput.checked = currentConfig.enabled;
    elements.includeShopVouchersInput.checked = currentConfig.includeShopVouchers;
    if (document.activeElement !== elements.targetBudgetInput) {
      elements.targetBudgetInput.value = String(currentConfig.targetBudget);
    }
    renderVoucherList();
    renderPreview();
  }

  function bindEvents() {
    elements.enabledInput.addEventListener('change', () => {
      persistConfig({ ...currentConfig, enabled: elements.enabledInput.checked });
    });

    elements.includeShopVouchersInput.addEventListener('change', () => {
      persistConfig({
        ...currentConfig,
        includeShopVouchers: elements.includeShopVouchersInput.checked
      });
    });

    elements.targetBudgetInput.addEventListener('input', scheduleBudgetSave);
    elements.targetBudgetInput.addEventListener('blur', () => {
      const normalizedBudget = ConfigApi.parseNonNegativeInt(elements.targetBudgetInput.value, 0);
      elements.targetBudgetInput.value = String(normalizedBudget);
      persistConfig({ ...currentConfig, targetBudget: normalizedBudget });
    });

    elements.addVoucherBtn.addEventListener('click', () => openEditor(null));
    elements.cancelEditBtn.addEventListener('click', closeEditor);
    elements.voucherEditor.addEventListener('submit', handleSaveVoucher);

    elements.typePercentBtn.addEventListener('click', () => setEditorType('percent'));
    elements.typeFixedBtn.addEventListener('click', () => setEditorType('fixed'));
    elements.editorMaxDiscountInput.addEventListener('input', renderEditorPresets);
    elements.editorFixedAmountInput.addEventListener('input', renderEditorPresets);

    elements.resetBtn.addEventListener('click', () => {
      closeEditor();
      const defaults = ConfigApi.normalizeConfig(null);
      elements.targetBudgetInput.value = String(defaults.targetBudget);
      persistConfig(defaults, 'Đã đặt lại mặc định');
    });
  }

  function init() {
    bindEvents();
    renderEditorPresets();

    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.sync) {
      chrome.storage.sync.get([ConfigApi.STORAGE_KEY], (items) => {
        currentConfig = ConfigApi.normalizeConfig(items && items[ConfigApi.STORAGE_KEY]);
        elements.targetBudgetInput.value = String(currentConfig.targetBudget);
        renderAll();
        updateStatus(currentConfig.enabled ? 'Đang bật trên shopee.vn' : 'Đang tạm tắt');
      });
    } else {
      currentConfig = ConfigApi.normalizeConfig(null);
      elements.targetBudgetInput.value = String(currentConfig.targetBudget);
      renderAll();
    }
  }

  init();
})();
