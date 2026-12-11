/* =========================================================
   REPARTO DE PAN — APPLICATION LOGIC
   ========================================================= */

(function () {
  'use strict';

  const {
    STORAGE_KEY,
    createSeedState,
    getTodayDateKey,
    formatCurrency,
    formatQty
  } = window.RepartoData;

  let state = loadState();
  let ui = {
    mode: 'reparto', // 'reparto' | 'edicion'
    pinUnlocked: false,
    repartoTab: 'guided', // 'guided' | 'debts'
    editTab: 'clients', // 'clients' | 'prices'
    guidedBakery: 'all',
    selectedDay: String(new Date().getDay()), // 'all' or '0'..'6'
    onlyPending: false,
    currentClientId: null,
    editingDebtClientId: null,
    editBakery: 'all',
    lastUndo: null,
    debtModalClientId: null,
    pendingUrlImportState: null
  };

  let toastTimer = null;

  // =========================================================
  // INITIALIZATION & PERSISTENCE
  // =========================================================

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        return normalizeState(JSON.parse(raw));
      }
    } catch (err) {
      console.error('Error reading storage:', err);
    }
    return normalizeState(createSeedState());
  }

  function normalizeState(raw) {
    const seed = createSeedState();
    const s = Object.assign({}, seed, raw || {});

    // Backward compatibility: migrate old 'zones' -> 'bakeries'
    if (!Array.isArray(s.bakeries) || !s.bakeries.length) {
      if (Array.isArray(raw && raw.zones) && raw.zones.length) {
        const colors = ['amber', 'blue', 'purple', 'teal'];
        s.bakeries = raw.zones.map((z, idx) => ({
          id: z.id === 'z1' ? 'p1' : z.id === 'z2' ? 'p2' : z.id === 'z3' ? 'p3' : z.id,
          name: z.name.replace(/^Zona\s*(\d+).*$/i, 'Panadería $1').replace(/^Zona/i, 'Panadería'),
          costPerPan: z.id === 'z1' ? 2200 : (Number(z.bakeryCostPerPan) || 1500),
          color: colors[idx % colors.length],
          address: '',
          notes: ''
        }));
      } else {
        s.bakeries = seed.bakeries;
      }
    }

    const palette = ['amber', 'blue', 'purple', 'teal'];
    s.bakeries.forEach((b, idx) => {
      if (!b.color) b.color = palette[idx % palette.length];
      b.costPerPan = Number(b.costPerPan) || 0;
    });

    s.catalog = Array.isArray(s.catalog) ? s.catalog : seed.catalog;
    s.settings = Object.assign({}, seed.settings, s.settings || {});
    s.clients = Array.isArray(s.clients) ? s.clients : seed.clients;
    const legacyMap = { z1: 'p1', z2: 'p2', z3: 'p3' };

    s.clients.forEach((c, i) => {
      if (!c.bakeryId && c.zoneId) {
        c.bakeryId = legacyMap[c.zoneId] || c.zoneId;
      }
      if (!c.bakeryId) c.bakeryId = s.bakeries[0].id;
      if (typeof c.breadType !== 'string') c.breadType = '';
      if (typeof c.zone !== 'string') c.zone = '';
      if (typeof c.order !== 'number') c.order = i + 1;
      if (!Array.isArray(c.traits)) c.traits = [];
      if (!Array.isArray(c.extras)) c.extras = [];
      if (!Array.isArray(c.days)) c.days = [0, 1, 2, 3, 4, 5, 6];
      if (typeof c.allDays !== 'boolean') c.allDays = true;
      c.panQty = Number(c.panQty) || 0;
      c.panPrice = Number(c.panPrice) || 0;
      c.factQty = Number(c.factQty) || 0;
      c.factPrice = Number(c.factPrice) || 5000;
      c.debt = Number(c.debt) || 0;
    });

    s.clients.sort((a, b) => a.order - b.order);
    s.today = Object.assign({}, seed.today, s.today || {});
    if (!s.today.deliveries) s.today.deliveries = {};
    if (!s.today.drafts) s.today.drafts = {};
    if (!Array.isArray(s.today.debtPayments)) s.today.debtPayments = [];
    if (!Array.isArray(s.history)) s.history = [];
    return s;
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (err) {
      console.error('Error saving storage:', err);
    }
  }

  function initPWA() {
    if (location.protocol === 'https:' || location.hostname === 'localhost') {
      const link = document.createElement('link');
      link.rel = 'manifest';
      link.href = './manifest.json';
      document.head.appendChild(link);
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.register('./sw.js').catch(() => {});
      }
    }
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function el(id) {
    return document.getElementById(id);
  }

  function showToast(msg, undoFn) {
    const banner = el('toast-banner');
    const msgEl = el('toast-message');
    const undoBtn = el('btn-toast-undo');
    msgEl.textContent = msg;
    ui.lastUndo = typeof undoFn === 'function' ? undoFn : null;
    undoBtn.classList.toggle('hidden', !ui.lastUndo);
    banner.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      banner.classList.add('hidden');
      ui.lastUndo = null;
    }, 6000);
  }

  // =========================================================
  // DOMAIN CALCULATIONS
  // =========================================================

  function getBakeryById(bakeryId) {
    return state.bakeries.find((b) => b.id === bakeryId) || state.bakeries[0];
  }

  function getClientBakeryName(bakeryId) {
    const b = getBakeryById(bakeryId);
    return b ? b.name : 'Sin panadería';
  }

  function getClientBakeryColor(bakeryId) {
    const b = getBakeryById(bakeryId);
    return b && b.color ? b.color : 'amber';
  }

  function getBakeryBadgeHtml(bakeryId) {
    const b = getBakeryById(bakeryId);
    if (!b) return '';
    const color = b.color || 'amber';
    return `<span class="badge badge-bakery-${escapeHtml(color)}">🏭 ${escapeHtml(b.name)}</span>`;
  }

  function getBreadTypeLabel(breadType) {
    if (breadType === 'lena') return 'Pan de leña';
    if (breadType === 'rotativo') return 'Pan rotativo';
    if (breadType === 'ambos') return 'Pan de leña y rotativo';
    return 'Pan';
  }

  function clientMatchesDay(client, dayFilter) {
    if (dayFilter === 'all') return true;
    if (client.allDays) return true;
    const d = Number(dayFilter);
    return Array.isArray(client.days) && client.days.includes(d);
  }

  function getEffectiveOrder(client) {
    const delivery = state.today.deliveries[client.id];
    if (delivery) {
      return {
        panQty: Number(delivery.panQty) || 0,
        factQty: Number(delivery.factQty) || 0,
        extras: Array.isArray(delivery.extras) ? delivery.extras : []
      };
    }
    const draft = state.today.drafts[client.id];
    if (draft) {
      return {
        panQty: Number(draft.panQty) || 0,
        factQty: Number(draft.factQty) || 0,
        extras: Array.isArray(draft.extras) ? draft.extras : []
      };
    }
    return {
      panQty: Number(client.panQty) || 0,
      factQty: Number(client.factQty) || 0,
      extras: Array.isArray(client.extras) ? client.extras.map((x) => ({ ...x })) : []
    };
  }

  function computeOrderTotal(client, orderObj) {
    const o = orderObj || getEffectiveOrder(client);
    const panTotal = (Number(o.panQty) || 0) * (Number(client.panPrice) || 0);
    const factTotal = (Number(o.factQty) || 0) * (Number(client.factPrice) || 0);
    const extrasTotal = (o.extras || []).reduce(
      (sum, item) => sum + (Number(item.qty) || 0) * (Number(item.price) || 0),
      0
    );
    return Math.round(panTotal + factTotal + extrasTotal);
  }

  function getGuidedFilteredClients() {
    return state.clients.filter((c) => {
      if (ui.guidedBakery !== 'all' && c.bakeryId !== ui.guidedBakery) return false;
      if (!clientMatchesDay(c, ui.selectedDay)) return false;
      if (ui.onlyPending && state.today.deliveries[c.id]) return false;
      return true;
    });
  }

  function ensureValidCurrentClient(filtered) {
    if (!filtered.length) {
      ui.currentClientId = null;
      return null;
    }
    let found = filtered.find((c) => c.id === ui.currentClientId);
    if (!found) {
      found = filtered.find((c) => !state.today.deliveries[c.id]) || filtered[0];
      ui.currentClientId = found.id;
    }
    return found;
  }

  function buildMapsUrl(client) {
    const coords = (client.coords || '').trim();
    if (coords) {
      if (/^https?:\/\//i.test(coords)) return coords;
      return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(coords)}`;
    }
    const addr = (client.address || '').trim();
    if (addr) {
      return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(addr)}`;
    }
    return '';
  }

  function cleanPhoneForLinks(phone) {
    return String(phone || '').replace(/[^\d+]/g, '');
  }

  // =========================================================
  // RENDERING: HEADER & SELECTS
  // =========================================================

  function applyFontSize(size) {
    document.body.classList.remove('font-normal', 'font-large', 'font-xlarge');
    document.body.classList.add(`font-${size}`);
    document.querySelectorAll('.btn-font').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.font === size);
    });
  }

  function renderHeader() {
    const now = new Date();
    const formatted = now.toLocaleDateString('es-AR', {
      weekday: 'long',
      day: 'numeric',
      month: 'long'
    });
    if (el('header-date-label')) el('header-date-label').textContent = formatted;
    applyFontSize(state.settings.fontSize || 'large');

    const modeBtn = el('btn-toggle-mode');
    if (ui.mode === 'reparto') {
      modeBtn.textContent = state.settings.editPinEnabled && !ui.pinUnlocked ? '🔒 Editar' : '✏️ Editar';
      modeBtn.classList.remove('editing');
      el('reparto-view').classList.remove('hidden');
      el('edicion-view').classList.add('hidden');
    } else {
      modeBtn.textContent = '🚚 Volver';
      modeBtn.classList.add('editing');
      el('reparto-view').classList.add('hidden');
      el('edicion-view').classList.remove('hidden');
    }
  }

  function populateBakerySelect(selectEl, selectedVal, includeAllLabel) {
    const opts = [];
    if (includeAllLabel) {
      opts.push(`<option value="all">${escapeHtml(includeAllLabel)}</option>`);
    }
    state.bakeries.forEach((b) => {
      opts.push(`<option value="${escapeHtml(b.id)}">${escapeHtml(b.name)}</option>`);
    });
    selectEl.innerHTML = opts.join('');
    selectEl.value = selectedVal || (includeAllLabel ? 'all' : state.bakeries[0].id);
  }

  function renderGuidedPanel() {
    const allInScope = state.clients.filter(
      (c) => (ui.guidedBakery === 'all' || c.bakeryId === ui.guidedBakery) && clientMatchesDay(c, ui.selectedDay)
    );
    const doneInScope = allInScope.filter((c) => Boolean(state.today.deliveries[c.id])).length;
    const totalInScope = allInScope.length;
    const remainingInScope = Math.max(0, totalInScope - doneInScope);

    const filtered = getGuidedFilteredClients();
    const current = ensureValidCurrentClient(filtered);
    const idx = current ? filtered.findIndex((c) => c.id === current.id) : -1;

    el('progress-label').textContent = current
      ? `Parada ${idx + 1} de ${filtered.length}`
      : `0 de ${totalInScope} paradas`;
    const pct = totalInScope > 0 ? Math.round((doneInScope / totalInScope) * 100) : 0;
    el('progress-fill').style.width = `${pct}%`;

    const container = el('guided-card-container');
    if (!current) {
      container.innerHTML = `
        <div class="guided-card">
          <h2 class="client-name-xl">${remainingInScope === 0 && totalInScope > 0 ? '🎉 ¡Terminaste todas las paradas!' : 'No hay clientes en este filtro'}</h2>
          <p>${remainingInScope === 0 && totalInScope > 0
            ? 'Ya marcaste a todos los clientes de esta ruta. Podés revisar las deudas o reiniciar el día.'
            : 'Probá cambiando el filtro de panadería o desactivando "Mostrar solo los que faltan".'}</p>
          <div class="delivery-actions">
            <button type="button" class="btn btn-primary btn-lg" id="btn-empty-show-all">📋 Ver toda la ruta</button>
            <button type="button" class="btn btn-success btn-lg" id="btn-empty-go-debts">💳 Ver Deudas</button>
          </div>
        </div>
      `;
      el('btn-empty-show-all').onclick = () => {
        ui.onlyPending = false;
        ui.guidedBakery = 'all';
        renderGuidedPanel();
      };
      el('btn-empty-go-debts').onclick = () => switchRepartoTab('debts');
      return;
    }

    const delivery = state.today.deliveries[current.id];
    const order = getEffectiveOrder(current);
    const orderTotal = computeOrderTotal(current, order);
    const mapsUrl = buildMapsUrl(current);
    const phoneDigits = cleanPhoneForLinks(current.phone);

    let statusClass = '';
    let statusBadge = '';
    if (delivery) {
      if (delivery.status === 'paid') {
        statusClass = 'status-paid';
        statusBadge = `<span class="badge badge-paid">✅ ${delivery.method === 'transfer' ? 'Transf.' : 'Pagó'}</span>`;
      } else if (delivery.status === 'fiado') {
        statusClass = 'status-fiado';
        statusBadge = '<span class="badge badge-fiado">📝 Fiado</span>';
      } else {
        statusClass = 'status-skipped';
        statusBadge = '<span class="badge badge-skipped">⏭️ No pidió</span>';
      }
    }

    const locationHtml = (current.address || current.houseDesc || mapsUrl)
      ? `
        <div class="location-box">
          ${current.address ? `<p class="address-text">📍 ${escapeHtml(current.address)}${current.zone ? ` · (${escapeHtml(current.zone)})` : ''}</p>` : '<p class="address-text">📍 Ubicación por GPS guardada</p>'}
          ${current.houseDesc ? `<div class="house-desc-box">🏠 <strong>La casa / local:</strong> ${escapeHtml(current.houseDesc)}</div>` : ''}
          <div class="location-actions">
            ${mapsUrl
              ? `<a href="${escapeHtml(mapsUrl)}" target="_blank" rel="noopener" class="btn btn-maps-xl">🗺️ IR CON GOOGLE MAPS</a>`
              : `<button type="button" class="btn btn-secondary" data-quick-edit="${escapeHtml(current.id)}">📍 Cargar dirección / GPS</button>`}
            ${current.address && !current.houseDesc
              ? `<button type="button" class="btn btn-secondary" data-quick-edit="${escapeHtml(current.id)}">🏠 Agregar descripción de casa</button>`
              : ''}
          </div>
        </div>
      `
      : `
        <div class="location-missing-quiet">
          <span>📍 Sin dirección</span>
          <button type="button" class="btn-text-subtle" data-quick-edit="${escapeHtml(current.id)}">+ Agregar</button>
        </div>
      `;

    const hasTraitsOrNotes = (current.traits && current.traits.length > 0) || (current.notes && current.notes.trim());
    const notesHtml = hasTraitsOrNotes
      ? `
        <div class="notes-alert-box">
          <p class="notes-title">⚠️ Características del cliente / Ojo</p>
          ${current.traits.length ? `<div class="trait-chips">${current.traits.map((t) => `<span class="trait-chip">${escapeHtml(t)}</span>`).join('')}</div>` : ''}
          ${current.notes ? `<p class="notes-text">${escapeHtml(current.notes)}</p>` : ''}
        </div>
      `
      : '';

    const contactHtml = phoneDigits
      ? `
        <div class="contact-row">
          <a href="tel:${escapeHtml(phoneDigits)}" class="btn btn-secondary">📞 Llamar (${escapeHtml(current.phone)})</a>
          <a href="https://wa.me/${escapeHtml(phoneDigits.replace(/^\+/, ''))}" target="_blank" rel="noopener" class="btn btn-teal">💬 WhatsApp</a>
        </div>
      `
      : '';

    const extrasRowsHtml = (order.extras || []).map((ex) => `
      <div class="product-stepper-row">
        <div class="product-info">
          <span class="product-name">${escapeHtml(ex.name)}</span>
          <span class="product-unit-price">${formatCurrency(ex.price)} c/u</span>
        </div>
        <span class="order-qty-readonly">${formatQty(ex.qty)}</span>
      </div>
    `).join('');

    const hasPanOrder = Number(order.panQty) > 0;
    const hasFactOrder = Number(order.factQty) > 0 || Number(current.factQty) > 0;
    const hasExtrasOrder = (order.extras || []).length > 0;
    const noOrderToday = !hasPanOrder && !hasFactOrder && !hasExtrasOrder;

    const orderBoxHtml = noOrderToday
      ? `
        <div class="order-box">
          <div class="order-no-delivery">
            <span class="order-no-delivery-text">Hoy no lleva</span>
          </div>
        </div>
      `
      : `
        <div class="order-box">
          <div class="product-stepper-row">
            <div class="product-info">
              <span class="product-name">🥖 ${escapeHtml(getBreadTypeLabel(current.breadType))}</span>
              <span class="product-unit-price">${formatCurrency(current.panPrice)} c/kg</span>
            </div>
            ${hasPanOrder
              ? `<span class="order-qty-readonly">${formatQty(order.panQty)} Kg</span>`
              : '<span class="order-no-pan-badge">Hoy no lleva</span>'}
          </div>

          ${hasFactOrder ? `
            <div class="product-stepper-row">
              <div class="product-info">
                <span class="product-name">🥐 Facturas</span>
                <span class="product-unit-price">${formatCurrency(current.factPrice)} c/doc</span>
              </div>
              <span class="order-qty-readonly">${formatQty(order.factQty)} doc</span>
            </div>
          ` : ''}

          ${extrasRowsHtml}

          <div class="order-total-bar">
            <span class="order-total-label">Total a cobrar</span>
            <span class="order-total-amount">${formatCurrency(orderTotal)}</span>
          </div>
        </div>
      `;

    const deliveryBlockHtml = delivery
      ? ''
      : `
        <div class="delivery-actions">
          <button type="button" class="btn btn-success btn-delivery" id="btn-mark-cash">✅ Pagó efectivo</button>
          <button type="button" class="btn btn-amber btn-delivery" id="btn-mark-fiado">📝 No pagó</button>
        </div>
      `;

    const prevClient = idx > 0 ? filtered[idx - 1] : null;
    const nextClient = idx >= 0 && idx < filtered.length - 1 ? filtered[idx + 1] : null;

    const bakeryColor = getClientBakeryColor(current.bakeryId);
    container.innerHTML = `
      <article class="guided-card bakery-${escapeHtml(bakeryColor)} ${statusClass}">
        <div class="card-top-badges">
          <div class="badge-group">
            <span class="badge badge-order">#${current.order}</span>
            ${getBakeryBadgeHtml(current.bakeryId)}
            ${current.zone ? `<span class="badge badge-zone-tag">📍 ${escapeHtml(current.zone)}</span>` : ''}
          </div>
          ${statusBadge}
        </div>

        <div class="client-hero">
          <h2 class="client-name-xl">${escapeHtml(current.name)}</h2>
          ${current.alias ? `<p class="client-alias">${escapeHtml(current.alias)}</p>` : ''}
        </div>

        ${locationHtml}
        ${notesHtml}
        ${contactHtml}
        ${orderBoxHtml}
        ${deliveryBlockHtml}
      </article>

      <div class="stop-nav-footer">
        <button type="button" class="btn btn-nav-stop btn-nav-prev" id="btn-prev-stop" ${!prevClient ? 'disabled' : ''}>
          <span class="nav-stop-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>
          </span>
          <span class="nav-stop-label">Anterior</span>
        </button>
        <button type="button" class="btn btn-nav-stop btn-nav-next" id="btn-next-stop" ${!nextClient ? 'disabled' : ''}>
          <span class="nav-stop-label">Siguiente</span>
          <span class="nav-stop-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg>
          </span>
        </button>
      </div>
    `;

    container.querySelectorAll('[data-quick-edit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        requestEditAccess(() => openClientModal(btn.dataset.quickEdit));
      });
    });

    if (el('btn-mark-cash')) {
      el('btn-mark-cash').addEventListener('click', () => recordDelivery(current, 'paid', 'cash', filtered));
      el('btn-mark-fiado').addEventListener('click', () => recordDelivery(current, 'fiado', null, filtered));
    }

    if (prevClient) {
      el('btn-prev-stop').addEventListener('click', () => {
        ui.currentClientId = prevClient.id;
        renderGuidedPanel();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    }
    if (nextClient) {
      el('btn-next-stop').addEventListener('click', () => {
        ui.currentClientId = nextClient.id;
        renderGuidedPanel();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    }
  }

  function recordDelivery(client, status, method, currentList) {
    const order = getEffectiveOrder(client);
    const total = status === 'skipped' ? 0 : computeOrderTotal(client, order);
    const debtAdded = status === 'fiado' ? total : 0;

    if (debtAdded > 0) {
      client.debt = Math.round((Number(client.debt) || 0) + debtAdded);
    }

    state.today.deliveries[client.id] = {
      status,
      method,
      panQty: status === 'skipped' ? 0 : order.panQty,
      factQty: status === 'skipped' ? 0 : order.factQty,
      extras: status === 'skipped' ? [] : order.extras,
      total,
      debtAdded,
      timestamp: Date.now()
    };

    const idx = currentList.findIndex((c) => c.id === client.id);
    let nextTarget = null;
    for (let i = idx + 1; i < currentList.length; i++) {
      if (!state.today.deliveries[currentList[i].id]) {
        nextTarget = currentList[i];
        break;
      }
    }
    if (!nextTarget) {
      nextTarget = currentList.find((c) => c.id !== client.id && !state.today.deliveries[c.id]) || null;
    }
    if (nextTarget) {
      ui.currentClientId = nextTarget.id;
    }

    saveState();
    renderGuidedPanel();
    window.scrollTo({ top: 0, behavior: 'smooth' });

    const label = status === 'paid'
      ? `✅ Listo ${client.name} (${formatCurrency(total)})`
      : status === 'fiado'
        ? `📝 Fiado ${client.name} (+${formatCurrency(debtAdded)})`
        : `⏭️ Saltado ${client.name}`;

    showToast(label, () => undoDelivery(client.id, true));
  }

  function undoDelivery(clientId, jumpBack) {
    const prev = state.today.deliveries[clientId];
    if (!prev) return;
    const client = state.clients.find((c) => c.id === clientId);
    if (client && prev.status === 'fiado' && prev.debtAdded > 0) {
      client.debt = Math.max(0, Math.round((Number(client.debt) || 0) - prev.debtAdded));
    }
    delete state.today.deliveries[clientId];
    if (jumpBack) ui.currentClientId = clientId;
    saveState();
    renderGuidedPanel();
    if (ui.repartoTab === 'debts') renderDebtsPanel();
  }

  // =========================================================
  // RENDERING: MODO PAPÁ — DEUDAS DE CLIENTES
  // =========================================================

  function renderDebtsPanel() {
    const container = el('debts-panel-container');
    const debtorsAll = state.clients.filter((c) => (Number(c.debt) || 0) > 0 || (c.debtNote && c.debtNote.trim()));
    const totalOwed = state.clients.reduce((sum, c) => sum + (Number(c.debt) || 0), 0);

    const rowsHtml = debtorsAll.map((c) => {
      const debtVal = Number(c.debt) || 0;
      const isEditing = ui.editingDebtClientId === c.id;
      return `
        <div class="route-list-item bakery-${escapeHtml(getClientBakeryColor(c.bakeryId))}">
          <div class="rli-main">
            <p class="rli-title">#${c.order} ${escapeHtml(c.name)} ${getBakeryBadgeHtml(c.bakeryId)}</p>
            ${c.debtNote ? `<p class="rli-sub">📌 ${escapeHtml(c.debtNote)}</p>` : ''}
            ${c.phone ? `<p class="rli-sub">📞 ${escapeHtml(c.phone)}</p>` : ''}
            ${isEditing ? `
              <div style="display:flex;gap:8px;align-items:center;margin-top:8px;flex-wrap:wrap">
                <input type="number" id="inline-debt-val-${escapeHtml(c.id)}" value="${debtVal}" min="0" step="100" style="max-width:150px;padding:8px" />
                <button type="button" class="btn btn-success btn-sm" data-save-debt="${escapeHtml(c.id)}">💾 Guardar</button>
                <button type="button" class="btn btn-secondary btn-sm" data-cancel-debt-edit="1">Cancelar</button>
              </div>
            ` : ''}
          </div>
          <div class="rli-right">
            <span class="rli-money" style="color:${debtVal > 0 ? '#B91C1C' : '#374151'}">${formatCurrency(debtVal)}</span>
            <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end">
              ${debtVal > 0 ? `<button type="button" class="btn btn-success btn-sm" data-debt-pay="${escapeHtml(c.id)}">💵 Cobrar</button>` : ''}
              <button type="button" class="btn btn-secondary btn-sm" data-debt-edit="${escapeHtml(c.id)}">✏️ Ajustar</button>
            </div>
          </div>
        </div>
      `;
    }).join('');

    container.innerHTML = `
      <div class="summary-card" style="margin-bottom:12px">
        <div class="stat-row" style="border:none;padding:0">
          <div>
            <strong style="font-size:1.1rem">💳 Total Deudas</strong>
            <div style="font-size:0.86rem;color:var(--text-muted)">${debtorsAll.length} ${debtorsAll.length === 1 ? 'cliente' : 'clientes'} con saldo o nota</div>
          </div>
          <strong style="font-size:1.5rem;color:#B91C1C">${formatCurrency(totalOwed)}</strong>
        </div>
      </div>

      <div class="route-list">
        ${rowsHtml || '<div class="panel-card">No hay deudas registradas.</div>'}
      </div>
    `;

    container.querySelectorAll('[data-debt-pay]').forEach((btn) => {
      btn.addEventListener('click', () => openDebtModal(btn.dataset.debtPay));
    });
    container.querySelectorAll('[data-debt-edit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        ui.editingDebtClientId = btn.dataset.debtEdit;
        renderDebtsPanel();
      });
    });
    container.querySelectorAll('[data-cancel-debt-edit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        ui.editingDebtClientId = null;
        renderDebtsPanel();
      });
    });
    container.querySelectorAll('[data-save-debt]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cid = btn.dataset.saveDebt;
        const client = state.clients.find((c) => c.id === cid);
        const inp = el(`inline-debt-val-${cid}`);
        if (!client || !inp) return;
        client.debt = Math.max(0, Math.round(Number(inp.value) || 0));
        ui.editingDebtClientId = null;
        saveState();
        renderDebtsPanel();
        showToast(`💾 Deuda de ${client.name} actualizada a ${formatCurrency(client.debt)}`);
      });
    });
  }

  function resetDayDeliveries() {
    if (!confirm('¿Reiniciar el día de hoy?\n\nTodas las paradas vuelven a "Pendiente" para empezar de cero. Las deudas, clientes y precios se mantienen intactos.')) {
      return;
    }
    state.today = {
      dateKey: getTodayDateKey(),
      dayOfWeek: new Date().getDay(),
      loadedPanKg: state.today.loadedPanKg || 119,
      deliveries: {},
      debtPayments: [],
      drafts: {}
    };
    ui.selectedDay = String(new Date().getDay());
    ui.currentClientId = null;
    ui.onlyPending = false;
    saveState();
    switchRepartoTab('guided');
    showToast('🌅 ¡Día reiniciado! Listo para empezar desde el #1.');
  }

  // =========================================================
  // RENDERING: MODO EDICIÓN — CLIENTS & ROUTE ORDER
  // =========================================================

  function renderEditClientsPanel() {
    populateBakerySelect(el('edit-bakery-filter'), ui.editBakery, 'Todas las panaderías');

    const filtered = state.clients.filter((c) => {
      if (ui.editBakery !== 'all' && c.bakeryId !== ui.editBakery) return false;
      return true;
    });

    const list = el('edit-clients-list');
    if (!filtered.length) {
      list.innerHTML = `<div class="panel-card">No hay clientes para mostrar.</div>`;
      return;
    }

    list.innerHTML = filtered.map((c, idx) => `
      <div class="edit-client-card bakery-${escapeHtml(getClientBakeryColor(c.bakeryId))}">
        <div class="ecc-info">
          <p class="ecc-title">#${c.order} · ${escapeHtml(c.name)} ${getBakeryBadgeHtml(c.bakeryId)}</p>
          <p class="ecc-meta">
            ${Number(c.panQty) > 0
              ? `🥖 ${formatQty(c.panQty)} kg × ${formatCurrency(c.panPrice)}`
              : '<strong class="ecc-no-pan">🥖 Hoy no lleva</strong>'}
            ${c.factQty > 0 ? ` | 🥐 ${formatQty(c.factQty)} doc × ${formatCurrency(c.factPrice)}` : ''}
            ${c.debt > 0 ? ` | <strong style="color:#B91C1C">Debe: ${formatCurrency(c.debt)}</strong>` : ''}
          </p>
          <p class="ecc-meta">
            ${c.address ? `📍 ${escapeHtml(c.address)}` : '⚠️ Sin dirección'}
            ${c.zone ? ` (${escapeHtml(c.zone)})` : ''}
            ${c.houseDesc ? ` · 🏠 ${escapeHtml(c.houseDesc)}` : ''}
          </p>
        </div>
        <div class="ecc-actions">
          <div class="ecc-move-pair" role="group" aria-label="Cambiar orden">
            <button type="button" class="btn-ecc-move" data-move-up="${escapeHtml(c.id)}" aria-label="Subir" title="Subir" ${idx === 0 ? 'disabled' : ''}>
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5"/><path d="m5 12 7-7 7 7"/></svg>
            </button>
            <button type="button" class="btn-ecc-move" data-move-down="${escapeHtml(c.id)}" aria-label="Bajar" title="Bajar" ${idx === filtered.length - 1 ? 'disabled' : ''}>
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14"/><path d="m19 12-7 7-7-7"/></svg>
            </button>
          </div>
          <button type="button" class="btn-ecc-edit" data-edit-client="${escapeHtml(c.id)}">
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>
            <span>Editar</span>
          </button>
          <button type="button" class="btn-ecc-del" data-delete-client="${escapeHtml(c.id)}" aria-label="Eliminar ${escapeHtml(c.name)}" title="Eliminar">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/></svg>
          </button>
        </div>
      </div>
    `).join('');

    list.querySelectorAll('[data-move-up]').forEach((btn) => {
      btn.addEventListener('click', () => moveClientOrder(btn.dataset.moveUp, -1, filtered));
    });
    list.querySelectorAll('[data-move-down]').forEach((btn) => {
      btn.addEventListener('click', () => moveClientOrder(btn.dataset.moveDown, 1, filtered));
    });
    list.querySelectorAll('[data-edit-client]').forEach((btn) => {
      btn.addEventListener('click', () => openClientModal(btn.dataset.editClient));
    });
    list.querySelectorAll('[data-delete-client]').forEach((btn) => {
      btn.addEventListener('click', () => deleteClient(btn.dataset.deleteClient));
    });
  }

  function moveClientOrder(clientId, direction, visibleList) {
    const pos = visibleList.findIndex((c) => c.id === clientId);
    const swapPos = pos + direction;
    if (pos < 0 || swapPos < 0 || swapPos >= visibleList.length) return;
    const a = visibleList[pos];
    const b = visibleList[swapPos];
    const tmpOrder = a.order;
    a.order = b.order;
    b.order = tmpOrder;
    state.clients.sort((x, y) => x.order - y.order);
    state.clients.forEach((c, i) => { c.order = i + 1; });
    saveState();
    renderEditClientsPanel();
  }

  function deleteClient(clientId) {
    const client = state.clients.find((c) => c.id === clientId);
    if (!client) return;
    if (!confirm(`¿Eliminar a "${client.name}" de la ruta?`)) return;
    state.clients = state.clients.filter((c) => c.id !== clientId);
    state.clients.forEach((c, i) => { c.order = i + 1; });
    delete state.today.deliveries[clientId];
    delete state.today.drafts[clientId];
    saveState();
    renderEditClientsPanel();
    showToast(`🗑️ Se eliminó a ${client.name}`);
  }

  // =========================================================
  // RENDERING: MODO EDICIÓN — PRICES, BAKERIES & CATALOG
  // =========================================================

  function renderEditPricesPanel() {
    const container = el('prices-editor-container');

    const bakeryRows = state.bakeries.map((b, idx) => {
      const color = b.color || 'amber';
      return `
        <div class="bakery-edit-row">
          <div class="bakery-name-cell">
            <span class="bakery-dot dot-${escapeHtml(color)}" aria-hidden="true"></span>
            <input type="text" data-bakery-name="${idx}" value="${escapeHtml(b.name)}" aria-label="Nombre panadería" />
          </div>
          <select data-bakery-color="${idx}" class="bakery-color-select" aria-label="Color panadería">
            <option value="amber" ${color === 'amber' ? 'selected' : ''}>Naranja</option>
            <option value="blue" ${color === 'blue' ? 'selected' : ''}>Azul</option>
            <option value="purple" ${color === 'purple' ? 'selected' : ''}>Violeta</option>
            <option value="teal" ${color === 'teal' ? 'selected' : ''}>Verde</option>
          </select>
          <div class="prefix-num-box">
            <span class="prefix-sym">$</span>
            <input type="number" data-bakery-cost="${idx}" value="${Number(b.costPerPan) || 0}" class="num-input-compact" min="0" step="50" aria-label="Costo $/kg" />
          </div>
        </div>
      `;
    }).join('');

    const clientPriceCards = state.clients.map((c) => {
      const color = getClientBakeryColor(c.bakeryId);
      const total = computeOrderTotal(c);
      return `
        <div class="price-client-card pcc-bakery-${escapeHtml(color)}" data-pcc-id="${escapeHtml(c.id)}">
          <div class="pcc-head">
            <div class="pcc-identity">
              <span class="pcc-order-pill pill-${escapeHtml(color)}" data-pcc-order="${escapeHtml(c.id)}">#${c.order}</span>
              <span class="pcc-title">${escapeHtml(c.name)}</span>
            </div>
            <select class="pcc-bakery-select" data-quick-bakery="${escapeHtml(c.id)}" aria-label="Panadería de ${escapeHtml(c.name)}">
              ${state.bakeries.map((b) => `<option value="${escapeHtml(b.id)}" ${b.id === c.bakeryId ? 'selected' : ''}>${escapeHtml(b.name)}</option>`).join('')}
            </select>
          </div>
          <div class="pcc-fields">
            <label class="pcc-field">
              <span>Tipo pan</span>
              <select data-quick-bread-type="${escapeHtml(c.id)}">
                <option value="" ${!c.breadType ? 'selected' : ''}>Sin esp.</option>
                <option value="lena" ${c.breadType === 'lena' ? 'selected' : ''}>De leña</option>
                <option value="rotativo" ${c.breadType === 'rotativo' ? 'selected' : ''}>Rotativo</option>
                <option value="ambos" ${c.breadType === 'ambos' ? 'selected' : ''}>Ambos</option>
              </select>
            </label>
            <label class="pcc-field">
              <span>Kg</span>
              <input type="number" data-quick-pan-qty="${escapeHtml(c.id)}" value="${c.panQty}" min="0" step="0.5" />
            </label>
            <label class="pcc-field">
              <span>Precio kg</span>
              <div class="prefix-num-box pcc-num-box">
                <span class="prefix-sym">$</span>
                <input type="number" data-quick-pan-price="${escapeHtml(c.id)}" value="${c.panPrice}" min="0" step="50" />
              </div>
            </label>
          </div>
          <details class="pcc-fact-details" ${c.factQty > 0 ? 'open' : ''}>
            <summary class="pcc-footer">
              <span class="pcc-total" data-pcc-total="${escapeHtml(c.id)}">Pedido: <strong>${formatCurrency(total)}</strong></span>
              <span class="pcc-fact-chip ${c.factQty > 0 ? 'has-fact' : ''}" data-pcc-fact-chip="${escapeHtml(c.id)}">
                <span>${c.factQty > 0 ? `Facturas: ${formatQty(c.factQty)} doc` : 'Facturas'}</span>
                <svg class="pcc-chev" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>
              </span>
            </summary>
            <div class="pcc-fact-fields">
              <label class="pcc-field">
                <span>Facturas (doc)</span>
                <input type="number" data-quick-fact-qty="${escapeHtml(c.id)}" value="${c.factQty}" min="0" step="0.5" />
              </label>
              <label class="pcc-field">
                <span>Precio docena</span>
                <div class="prefix-num-box pcc-num-box">
                  <span class="prefix-sym">$</span>
                  <input type="number" data-quick-fact-price="${escapeHtml(c.id)}" value="${c.factPrice}" min="0" step="100" />
                </div>
              </label>
            </div>
          </details>
        </div>
      `;
    }).join('');

    container.innerHTML = `
      <div class="panel-card panel-premium">
        <div class="section-head-row">
          <div class="section-head-left">
            <span class="section-icon-badge" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21h18"/><path d="M5 21V7l8-4v18"/><path d="M19 21V11l-6-4"/><path d="M9 9h.01"/><path d="M9 13h.01"/><path d="M9 17h.01"/></svg>
            </span>
            <div class="section-head-text">
              <h2>Panaderías y costos</h2>
              <span class="section-sub">${state.bakeries.length} ${state.bakeries.length === 1 ? 'panadería' : 'panaderías'}</span>
            </div>
          </div>
          <button type="button" id="btn-add-bakery" class="btn-head-add">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
            <span>Agregar</span>
          </button>
        </div>

        <div class="cost-ledger-box">
          <div class="bakery-edit-head">
            <span>Panadería</span>
            <span>Color</span>
            <span style="text-align:right">Costo $/kg</span>
          </div>
          <div class="bakery-edit-list">${bakeryRows}</div>
          <div class="ledger-divider"></div>
          <label class="fact-cost-row">
            <div class="fact-cost-label">
              <span class="fact-cost-badge" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2v20"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>
              </span>
              <span class="fact-cost-text">
                <strong>Facturas</strong>
                <small>Costo por docena</small>
              </span>
            </div>
            <div class="prefix-num-box">
              <span class="prefix-sym">$</span>
              <input type="number" id="cfg-fact-cost" class="num-input-compact" value="${Number(state.settings.facturasCostPerDoc) || 0}" min="0" step="100" />
            </div>
          </label>
        </div>
      </div>

      <div class="panel-card panel-premium">
        <div class="section-head-row">
          <div class="section-head-left">
            <span class="section-icon-badge" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M8 6h13"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M3 6h.01"/><path d="M3 12h.01"/><path d="M3 18h.01"/></svg>
            </span>
            <div class="section-head-text">
              <h2>Precios y pedidos</h2>
              <span class="section-sub">${state.clients.length} ${state.clients.length === 1 ? 'cliente en ruta' : 'clientes en ruta'}</span>
            </div>
          </div>
        </div>
        <div class="price-client-grid">${clientPriceCards}</div>
      </div>
    `;

    container.querySelectorAll('[data-quick-bakery]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const client = state.clients.find((c) => c.id === sel.dataset.quickBakery);
        if (!client) return;
        client.bakeryId = sel.value;
        saveState();
        const nextColor = getClientBakeryColor(client.bakeryId);
        const cardEl = sel.closest('.price-client-card');
        if (cardEl) cardEl.className = `price-client-card pcc-bakery-${nextColor}`;
        const orderEl = container.querySelector(`[data-pcc-order="${client.id}"]`);
        if (orderEl) orderEl.className = `pcc-order-pill pill-${nextColor}`;
        showToast(`Panadería: ${client.name} → ${getClientBakeryName(sel.value)}`);
      });
    });

    container.querySelectorAll('[data-quick-bread-type]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const client = state.clients.find((c) => c.id === sel.dataset.quickBreadType);
        if (!client) return;
        client.breadType = sel.value;
        saveState();
        showToast(`${client.name}: ${getBreadTypeLabel(sel.value) || 'Sin especificar'}`);
      });
    });

    container.querySelectorAll('[data-quick-pan-qty]').forEach((inp) => {
      inp.addEventListener('change', () => updateClientInlineField(inp.dataset.quickPanQty, 'panQty', inp.value));
    });
    container.querySelectorAll('[data-quick-pan-price]').forEach((inp) => {
      inp.addEventListener('change', () => updateClientInlineField(inp.dataset.quickPanPrice, 'panPrice', inp.value));
    });
    container.querySelectorAll('[data-quick-fact-qty]').forEach((inp) => {
      inp.addEventListener('change', () => updateClientInlineField(inp.dataset.quickFactQty, 'factQty', inp.value));
    });
    container.querySelectorAll('[data-quick-fact-price]').forEach((inp) => {
      inp.addEventListener('change', () => updateClientInlineField(inp.dataset.quickFactPrice, 'factPrice', inp.value));
    });

    container.querySelectorAll('[data-bakery-name]').forEach((inp) => {
      inp.addEventListener('change', () => {
        state.bakeries[Number(inp.dataset.bakeryName)].name = inp.value.trim() || 'Panadería';
        saveState();
        renderEditPricesPanel();
      });
    });
    container.querySelectorAll('[data-bakery-color]').forEach((sel) => {
      sel.addEventListener('change', () => {
        state.bakeries[Number(sel.dataset.bakeryColor)].color = sel.value;
        saveState();
        renderEditPricesPanel();
      });
    });
    container.querySelectorAll('[data-bakery-cost]').forEach((inp) => {
      inp.addEventListener('change', () => {
        state.bakeries[Number(inp.dataset.bakeryCost)].costPerPan = Math.max(0, Number(inp.value) || 0);
        saveState();
        showToast('Costo de panadería actualizado');
      });
    });

    el('btn-add-bakery').addEventListener('click', () => {
      const n = state.bakeries.length + 1;
      const colors = ['amber', 'blue', 'purple', 'teal'];
      state.bakeries.push({
        id: 'p_' + Date.now(),
        name: `Panadería ${n}`,
        costPerPan: 1500,
        color: colors[(n - 1) % colors.length],
        address: '',
        notes: ''
      });
      saveState();
      renderEditPricesPanel();
    });

    el('cfg-fact-cost').addEventListener('change', (e) => {
      state.settings.facturasCostPerDoc = Math.max(0, Number(e.target.value) || 0);
      saveState();
    });
  }

  function updateClientInlineField(clientId, field, rawVal) {
    const client = state.clients.find((c) => c.id === clientId);
    if (!client) return;
    client[field] = Math.max(0, Number(rawVal) || 0);
    saveState();
    const totalEl = document.querySelector(`[data-pcc-total="${client.id}"]`);
    if (totalEl) totalEl.innerHTML = `Pedido: <strong>${formatCurrency(computeOrderTotal(client))}</strong>`;
    const chipEl = document.querySelector(`[data-pcc-fact-chip="${client.id}"]`);
    if (chipEl) {
      chipEl.classList.toggle('has-fact', client.factQty > 0);
      const labelSpan = chipEl.querySelector('span');
      if (labelSpan) labelSpan.textContent = client.factQty > 0 ? `Facturas: ${formatQty(client.factQty)} doc` : 'Facturas';
    }
    showToast(`Actualizado ${client.name}`);
  }

  // =========================================================
  // COMPACT SYNC ENCODING / DECODING
  // =========================================================

  async function encodeSyncPayload() {
    const payload = {
      v: 2,
      b: state.bakeries,
      cat: state.catalog,
      s: state.settings,
      c: state.clients
    };
    const json = JSON.stringify(payload);
    if (typeof CompressionStream !== 'undefined') {
      try {
        const bytes = new TextEncoder().encode(json);
        const cs = new CompressionStream('deflate-raw');
        const writer = cs.writable.getWriter();
        writer.write(bytes);
        writer.close();
        const compressed = await new Response(cs.readable).arrayBuffer();
        return 'Z_' + bufferToBase64Url(new Uint8Array(compressed));
      } catch (e) {
        console.warn('Compression fallback:', e);
      }
    }
    const bytes = new TextEncoder().encode(json);
    return 'U_' + bufferToBase64Url(bytes);
  }

  async function decodeSyncPayload(token) {
    let clean = String(token || '').trim();
    const hashIdx = clean.indexOf('#r=');
    if (hashIdx !== -1) {
      clean = clean.slice(hashIdx + 3).split(/\s/)[0];
    } else if (clean.startsWith('PAN1:')) {
      clean = clean.slice(5).trim();
    }

    if (clean.startsWith('Z_') && typeof DecompressionStream !== 'undefined') {
      const bytes = base64UrlToBuffer(clean.slice(2));
      const ds = new DecompressionStream('deflate-raw');
      const writer = ds.writable.getWriter();
      writer.write(bytes);
      writer.close();
      const text = await new Response(ds.readable).text();
      return JSON.parse(text);
    }
    if (clean.startsWith('U_')) {
      const bytes = base64UrlToBuffer(clean.slice(2));
      const text = new TextDecoder().decode(bytes);
      return JSON.parse(text);
    }
    throw new Error('Formato de ruta no reconocido');
  }

  function bufferToBase64Url(uint8) {
    let bin = '';
    for (let i = 0; i < uint8.length; i++) {
      bin += String.fromCharCode(uint8[i]);
    }
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function base64UrlToBuffer(b64url) {
    const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/');
    const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
    const bin = atob(b64 + pad);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return arr;
  }

  async function shareRouteUpdate(viaWhatsApp) {
    const encoded = await encodeSyncPayload();
    const isHttp = location.protocol.startsWith('http');
    const shareText = isHttp
      ? `🥖 Ruta de Reparto actualizada:\n${location.origin}${location.pathname}#r=${encoded}`
      : `PAN1:${encoded}`;

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(shareText).catch(() => {});
    }

    if (viaWhatsApp) {
      window.open(`https://wa.me/?text=${encodeURIComponent(shareText)}`, '_blank', 'noopener');
      showToast(isHttp ? '📲 Enlace enviado a WhatsApp (y copiado)' : '📋 Código copiado y abierto en WhatsApp');
    } else {
      showToast('📋 Código de ruta copiado al portapapeles');
    }
  }

  async function checkUrlHashImport() {
    const hash = location.hash || '';
    if (!hash.includes('r=')) return;
    const token = hash.replace(/^#/, '').split('&').find((p) => p.startsWith('r='));
    if (!token) return;
    try {
      const payload = await decodeSyncPayload(token.slice(2));
      applyIncomingPayloadPrompt(payload);
    } catch (e) {
      console.error('URL import error:', e);
    }
  }

  function applyIncomingPayloadPrompt(payload) {
    if (!payload || !Array.isArray(payload.c)) return;
    ui.pendingUrlImportState = payload;
    el('import-banner-desc').textContent = `Incluye ${payload.c.length} clientes con direcciones, precios y orden actualizados.`;
    el('import-banner').classList.remove('hidden');
  }

  function confirmPayloadImport(payload) {
    const next = {
      ...state,
      bakeries: payload.b || state.bakeries,
      zones: payload.z,
      catalog: payload.cat || state.catalog,
      settings: Object.assign({}, state.settings, payload.s || {}),
      clients: payload.c || state.clients
    };
    if (!payload.b && payload.z) delete next.bakeries;
    state = normalizeState(next);
    saveState();
    ui.pendingUrlImportState = null;
    el('import-banner').classList.add('hidden');
    if (location.hash.includes('r=')) {
      history.replaceState(null, '', location.pathname + location.search);
    }
    renderAll();
    showToast('✅ ¡Ruta y precios actualizados!');
  }

  async function handleManualCodeImport() {
    const raw = el('txt-paste-code').value.trim();
    if (!raw) return;
    try {
      const payload = await decodeSyncPayload(raw);
      if (confirm(`¿Cargar actualización con ${payload.c.length} clientes? Se actualizarán los precios, direcciones y orden.`)) {
        confirmPayloadImport(payload);
        el('txt-paste-code').value = '';
      }
    } catch (e) {
      alert('No se pudo leer el código. Asegurate de pegarlo completo.');
    }
  }

  // =========================================================
  // EXCEL / CSV & JSON EXPORT / IMPORT
  // =========================================================

  function csvCell(val) {
    const str = String(val == null ? '' : val);
    return `"${str.replace(/"/g, '""')}"`;
  }

  function exportCSV() {
    const headers = [
      'Orden', 'Panaderia', 'TipoPan', 'Cliente', 'Telefono', 'Direccion', 'DescripcionCasa',
      'Caracteristicas', 'Notas', 'PanKg', 'PrecioPan', 'FacturasDoc', 'PrecioFacturas', 'Deuda', 'NotaDeuda'
    ];
    const rows = state.clients.map((c) => [
      c.order,
      getClientBakeryName(c.bakeryId),
      c.breadType || '',
      c.name,
      c.phone,
      c.address,
      c.houseDesc,
      (c.traits || []).join(' | '),
      c.notes,
      c.panQty,
      c.panPrice,
      c.factQty,
      c.factPrice,
      c.debt,
      c.debtNote
    ].map(csvCell).join(';'));

    const content = '\uFEFF' + [headers.map(csvCell).join(';'), ...rows].join('\r\n');
    downloadBlob(content, `reparto-pan-${getTodayDateKey()}.csv`, 'text/csv;charset=utf-8;');
    showToast('📊 Planilla Excel (.csv) descargada');
  }

  function exportJSON() {
    const content = JSON.stringify(state, null, 2);
    downloadBlob(content, `respaldo-reparto-pan-${getTodayDateKey()}.json`, 'application/json');
    showToast('💾 Respaldo (.json) descargado');
  }

  function downloadBlob(content, filename, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function handleJSONFileImport(e) {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        state = normalizeState(JSON.parse(reader.result));
        saveState();
        renderAll();
        showToast('✅ Respaldo restaurado correctamente');
      } catch (err) {
        alert('El archivo no es un respaldo válido (.json).');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  }

  function parseCSVLine(line, sep) {
    const result = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === sep && !inQuotes) {
        result.push(cur);
        cur = '';
      } else {
        cur += ch;
      }
    }
    result.push(cur);
    return result;
  }

  function handleCSVFileImport(e) {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const text = String(reader.result || '').replace(/^\uFEFF/, '');
        const lines = text.split(/\r?\n/).filter((l) => l.trim());
        if (!lines.length) return;
        const sep = lines[0].includes(';') ? ';' : ',';
        const headers = parseCSVLine(lines[0], sep).map((h) => h.trim().toLowerCase());

        if (headers.includes('cliente') && headers.includes('preciopan')) {
          const imported = [];
          for (let i = 1; i < lines.length; i++) {
            const cols = parseCSVLine(lines[i], sep);
            const get = (key) => {
              const idx = headers.indexOf(key);
              return idx >= 0 ? (cols[idx] || '').trim() : '';
            };
            const name = get('cliente');
            if (!name) continue;
            const bakeryLabel = get('panaderia') || get('zona');
            const bakeryMatch = state.bakeries.find((b) => b.name.toLowerCase() === bakeryLabel.toLowerCase());
            imported.push({
              id: 'c_' + Date.now() + '_' + i,
              order: Number(get('orden')) || i,
              bakeryId: bakeryMatch ? bakeryMatch.id : state.bakeries[0].id,
              breadType: get('tipopan'),
              zone: get('barrio'),
              name,
              alias: get('apodo'),
              phone: get('telefono'),
              address: get('direccion'),
              houseDesc: get('descripcioncasa'),
              coords: '',
              traits: get('caracteristicas') ? get('caracteristicas').split('|').map((t) => t.trim()).filter(Boolean) : [],
              notes: get('notas'),
              panQty: Number(get('pankg').replace(',', '.')) || 0,
              panPrice: Number(get('preciopan')) || 2850,
              factQty: Number(get('facturasdoc').replace(',', '.')) || 0,
              factPrice: Number(get('preciofacturas')) || 5000,
              extras: [],
              allDays: true,
              days: [0, 1, 2, 3, 4, 5, 6],
              debt: Number(get('deuda')) || 0,
              debtNote: get('notadeuda')
            });
          }
          if (imported.length && confirm(`Se encontraron ${imported.length} clientes en el Excel. ¿Reemplazar la lista actual?`)) {
            state.clients = imported;
            state = normalizeState(state);
            saveState();
            renderAll();
            showToast(`✅ Importados ${imported.length} clientes desde Excel`);
          }
        } else {
          alert('Usá primero "Descargar Excel (.csv)" para obtener la plantilla con las columnas exactas.');
        }
      } catch (err) {
        alert('Error al leer el archivo CSV.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  }

  // =========================================================
  // MODALS: CLIENT EDITOR, JUMP STOP, DEBT PAYMENT, PIN
  // =========================================================

  function openClientModal(clientId) {
    const client = clientId ? state.clients.find((c) => c.id === clientId) : null;
    const bakeryId = client ? client.bakeryId : state.bakeries[0].id;
    el('client-modal-title').textContent = client ? `Editar: ${client.name}` : 'Nuevo Cliente';
    el('cf-id').value = client ? client.id : '';
    el('cf-name').value = client ? client.name : '';
    populateBakerySelect(el('cf-bakery'), bakeryId, null);
    el('cf-address').value = client ? client.address : '';
    el('cf-house').value = client ? client.houseDesc : '';
    el('cf-coords').value = client ? client.coords : '';
    el('cf-pan-qty').value = client ? client.panQty : 1;
    el('cf-bread-type').value = client ? (client.breadType || '') : '';
    el('cf-pan-price').value = client ? client.panPrice : 2850;
    el('cf-fact-qty').value = client ? client.factQty : 0;
    el('cf-fact-price').value = client ? client.factPrice : 5000;
    el('cf-debt').value = client ? client.debt : 0;
    el('cf-debt-note').value = client ? client.debtNote : '';

    el('client-modal').classList.remove('hidden');
  }

  function saveClientForm(e) {
    e.preventDefault();
    const id = el('cf-id').value;

    const data = {
      name: el('cf-name').value.trim(),
      bakeryId: el('cf-bakery').value,
      address: el('cf-address').value.trim(),
      houseDesc: el('cf-house').value.trim(),
      coords: el('cf-coords').value.trim(),
      breadType: el('cf-bread-type').value,
      panQty: Math.max(0, Number(el('cf-pan-qty').value) || 0),
      panPrice: Math.max(0, Number(el('cf-pan-price').value) || 0),
      factQty: Math.max(0, Number(el('cf-fact-qty').value) || 0),
      factPrice: Math.max(0, Number(el('cf-fact-price').value) || 0),
      debt: Math.max(0, Number(el('cf-debt').value) || 0),
      debtNote: el('cf-debt-note').value.trim()
    };

    if (!data.name) return;

    if (id) {
      const existing = state.clients.find((c) => c.id === id);
      if (existing) Object.assign(existing, data);
      delete state.today.drafts[id];
    } else {
      const newClient = {
        id: 'c_' + Date.now(),
        order: state.clients.length + 1,
        alias: '',
        zone: '',
        phone: '',
        traits: [],
        notes: '',
        extras: [],
        allDays: true,
        days: [0, 1, 2, 3, 4, 5, 6],
        ...data
      };
      state.clients.push(newClient);
      ui.currentClientId = newClient.id;
    }

    saveState();
    closeModal('client-modal');
    renderAll();
    showToast(`💾 Guardado: ${data.name}`);
  }

  function openJumpModal() {
    el('jump-search').value = '';
    renderJumpList();
    el('jump-modal').classList.remove('hidden');
  }

  function renderJumpList() {
    const term = el('jump-search').value.trim().toLowerCase();
    const filtered = getGuidedFilteredClients().filter((c) =>
      !term || `${c.name} ${getClientBakeryName(c.bakeryId)} ${c.address} ${c.houseDesc}`.toLowerCase().includes(term)
    );
    const list = el('jump-list');
    list.innerHTML = filtered.map((c) => {
      const del = state.today.deliveries[c.id];
      const badge = !del ? '⏳' : del.status === 'paid' ? '✅' : del.status === 'fiado' ? '📝' : '⏭️';
      return `
        <button type="button" class="jump-item bakery-${escapeHtml(getClientBakeryColor(c.bakeryId))}" data-jump-id="${escapeHtml(c.id)}">
          <span><strong>#${c.order} ${escapeHtml(c.name)}</strong> · <small>${escapeHtml(getClientBakeryName(c.bakeryId))}</small><br><small style="color:#555">${escapeHtml(c.address || c.houseDesc || 'Sin dirección cargada')}</small></span>
          <span style="font-size:1.3rem">${badge}</span>
        </button>
      `;
    }).join('') || '<p>No hay coincidencias.</p>';

    list.querySelectorAll('[data-jump-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        ui.currentClientId = btn.dataset.jumpId;
        closeModal('jump-modal');
        renderGuidedPanel();
      });
    });
  }

  function openDebtModal(clientId) {
    const client = state.clients.find((c) => c.id === clientId);
    if (!client) return;
    ui.debtModalClientId = clientId;
    el('debt-modal-client').textContent = `Cliente: ${client.name}`;
    el('debt-modal-current').textContent = `Deuda actual: ${formatCurrency(client.debt)}`;
    el('debt-pay-amount').value = client.debt;
    el('debt-modal').classList.remove('hidden');
  }

  function confirmDebtPayment() {
    const client = state.clients.find((c) => c.id === ui.debtModalClientId);
    if (!client) return;
    const amount = Math.min(client.debt, Math.max(0, Number(el('debt-pay-amount').value) || 0));
    if (amount <= 0) return;
    const method = document.querySelector('input[name="debt-method"]:checked').value;

    client.debt = Math.max(0, Math.round(client.debt - amount));
    state.today.debtPayments.push({
      id: 'dp_' + Date.now(),
      clientId: client.id,
      clientName: client.name,
      amount,
      method,
      timestamp: Date.now()
    });
    saveState();
    closeModal('debt-modal');
    if (ui.repartoTab === 'debts') renderDebtsPanel();
    else renderGuidedPanel();
    showToast(`💵 Se registró pago de ${formatCurrency(amount)} de ${client.name}`);
  }

  function requestEditAccess(callback) {
    if (!state.settings.editPinEnabled || ui.pinUnlocked) {
      callback();
      return;
    }
    el('pin-input').value = '';
    el('pin-error').classList.add('hidden');
    el('pin-modal').classList.remove('hidden');
    el('pin-input').focus();
    const submitPin = () => {
      if (el('pin-input').value.trim() === (state.settings.editPin || '1234')) {
        ui.pinUnlocked = true;
        closeModal('pin-modal');
        callback();
      } else {
        el('pin-error').classList.remove('hidden');
      }
    };
    el('btn-unlock-pin').onclick = submitPin;
    el('pin-input').onkeydown = (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        submitPin();
      }
    };
  }

  function closeModal(id) {
    el(id).classList.add('hidden');
  }

  // =========================================================
  // TAB SWITCHING & MASTER RENDER
  // =========================================================

  function switchRepartoTab(tabName) {
    const nextTab = tabName === 'debts' ? 'debts' : 'guided';
    ui.repartoTab = nextTab;
    document.querySelectorAll('.reparto-tab').forEach((b) => {
      b.classList.toggle('active', b.dataset.tab === nextTab);
    });
    if (el('route-strip')) el('route-strip').classList.toggle('hidden', nextTab !== 'guided');
    if (el('reparto-header')) el('reparto-header').classList.toggle('is-debts', nextTab !== 'guided');
    el('guided-panel').classList.toggle('hidden', nextTab !== 'guided');
    el('debts-panel').classList.toggle('hidden', nextTab !== 'debts');

    if (nextTab === 'guided') renderGuidedPanel();
    else renderDebtsPanel();
  }

  function switchEditTab(etabName) {
    const nextTab = etabName === 'prices' ? 'prices' : 'clients';
    if (state.settings.editPinEnabled && !ui.pinUnlocked) {
      requestEditAccess(() => switchEditTab(nextTab));
      return;
    }
    ui.editTab = nextTab;
    document.querySelectorAll('.edit-tab').forEach((b) => {
      b.classList.toggle('active', b.dataset.etab === nextTab);
    });
    if (el('edit-toolbar')) el('edit-toolbar').classList.toggle('hidden', nextTab !== 'clients');
    if (el('edit-header')) el('edit-header').classList.toggle('is-compact', nextTab !== 'clients');
    el('edit-clients-panel').classList.toggle('hidden', nextTab !== 'clients');
    el('edit-prices-panel').classList.toggle('hidden', nextTab !== 'prices');

    if (nextTab === 'clients') renderEditClientsPanel();
    else renderEditPricesPanel();
  }

  function renderReparto() {
    switchRepartoTab(ui.repartoTab);
  }

  function renderEdicion() {
    switchEditTab(ui.editTab);
  }

  function renderAll() {
    renderHeader();
    if (ui.mode === 'reparto') renderReparto();
    else renderEdicion();
  }

  // =========================================================
  // EVENT BINDINGS
  // =========================================================

  function bindEvents() {
    document.querySelectorAll('.btn-font').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.settings.fontSize = btn.dataset.font;
        saveState();
        applyFontSize(state.settings.fontSize);
      });
    });

    el('btn-toggle-mode').addEventListener('click', () => {
      if (ui.mode === 'reparto') {
        requestEditAccess(() => {
          ui.mode = 'edicion';
          renderAll();
        });
      } else {
        ui.mode = 'reparto';
        ui.pinUnlocked = false;
        renderAll();
      }
    });

    el('btn-confirm-url-import').addEventListener('click', () => {
      if (ui.pendingUrlImportState) confirmPayloadImport(ui.pendingUrlImportState);
    });
    el('btn-cancel-url-import').addEventListener('click', () => {
      ui.pendingUrlImportState = null;
      el('import-banner').classList.add('hidden');
    });

    el('btn-toast-undo').addEventListener('click', () => {
      if (typeof ui.lastUndo === 'function') {
        const fn = ui.lastUndo;
        ui.lastUndo = null;
        el('toast-banner').classList.add('hidden');
        fn();
      }
    });

    document.querySelectorAll('.reparto-tab').forEach((btn) => {
      btn.addEventListener('click', () => switchRepartoTab(btn.dataset.tab));
    });

    el('btn-jump-stop').addEventListener('click', openJumpModal);
    el('btn-reset-day-top').addEventListener('click', resetDayDeliveries);

    document.querySelectorAll('.edit-tab').forEach((btn) => {
      btn.addEventListener('click', () => switchEditTab(btn.dataset.etab));
    });

    el('btn-add-client').addEventListener('click', () => openClientModal(null));
    el('edit-bakery-filter').addEventListener('change', (e) => {
      ui.editBakery = e.target.value;
      renderEditClientsPanel();
    });

    el('client-form').addEventListener('submit', saveClientForm);
    el('btn-get-gps').addEventListener('click', () => {
      if (!navigator.geolocation) {
        alert('Este dispositivo no permite obtener ubicación GPS.');
        return;
      }
      const btn = el('btn-get-gps');
      const labelEl = btn.querySelector('span') || btn;
      labelEl.textContent = 'Buscando...';
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          el('cf-coords').value = `${pos.coords.latitude.toFixed(6)}, ${pos.coords.longitude.toFixed(6)}`;
          labelEl.textContent = 'GPS guardado';
          setTimeout(() => { labelEl.textContent = 'Usar mi GPS'; }, 2500);
        },
        () => {
          labelEl.textContent = 'Usar mi GPS';
          alert('No se pudo obtener el GPS. Revisá que la ubicación esté prendida en el celular.');
        },
        { enableHighAccuracy: true, timeout: 10000 }
      );
    });

    el('jump-search').addEventListener('input', renderJumpList);

    el('btn-debt-full').addEventListener('click', () => {
      const c = state.clients.find((x) => x.id === ui.debtModalClientId);
      if (c) el('debt-pay-amount').value = c.debt;
    });
    el('btn-debt-half').addEventListener('click', () => {
      const c = state.clients.find((x) => x.id === ui.debtModalClientId);
      if (c) el('debt-pay-amount').value = Math.round(c.debt / 2);
    });
    el('btn-confirm-debt-pay').addEventListener('click', confirmDebtPayment);

    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
    });
  }

  initPWA();
  bindEvents();
  renderAll();
  checkUrlHashImport();
})();
