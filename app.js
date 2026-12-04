/* =========================================================
   REPARTO DE PAN — APPLICATION LOGIC
   ========================================================= */

(function () {
  'use strict';

  const {
    STORAGE_KEY,
    DAYS_OF_WEEK,
    PRESET_TRAITS,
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
    editTab: 'clients', // 'clients' | 'prices' | 'sync' | 'print'
    guidedBakery: 'all',
    selectedDay: String(new Date().getDay()), // 'all' or '0'..'6'
    onlyPending: false,
    currentClientId: null,
    debtSearch: '',
    debtShowAll: false,
    editingDebtClientId: null,
    editSearch: '',
    editBakery: 'all',
    printTemplate: 'route', // 'route' | 'prices' | 'debts'
    printBakery: 'all',
    printGroupBy: 'route', // 'route' | 'bakery'
    printIncludeLocation: true,
    printIncludeNotes: true,
    printOnlyToday: false,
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

  function getSummaryMetrics() {
    const activeDay = ui.selectedDay;
    const activeClients = state.clients.filter((c) => clientMatchesDay(c, activeDay));

    const bakeryLoads = {};
    state.bakeries.forEach((b) => {
      bakeryLoads[b.id] = {
        id: b.id,
        name: b.name,
        color: b.color || 'amber',
        costPerPan: Number(b.costPerPan) || 0,
        plannedPan: 0,
        deliveredPan: 0,
        plannedSales: 0,
        deliveredSales: 0,
        costToPay: 0
      };
    });

    let plannedPanTotal = 0;
    let plannedFactTotal = 0;
    const plannedExtras = {};

    let deliveredPanTotal = 0;
    let deliveredFactTotal = 0;
    let cashSales = 0;
    let transferSales = 0;
    let fiadoSales = 0;
    let deliveredCount = 0;
    let skippedCount = 0;

    activeClients.forEach((c) => {
      const o = getEffectiveOrder(c);
      plannedPanTotal += o.panQty;
      plannedFactTotal += o.factQty;
      if (bakeryLoads[c.bakeryId]) {
        bakeryLoads[c.bakeryId].plannedPan += o.panQty;
        bakeryLoads[c.bakeryId].plannedSales += computeOrderTotal(c, o);
      }
      (o.extras || []).forEach((ex) => {
        if (ex.qty > 0) plannedExtras[ex.name] = (plannedExtras[ex.name] || 0) + ex.qty;
      });
    });

    state.clients.forEach((c) => {
      const del = state.today.deliveries[c.id];
      if (!del) return;
      if (del.status === 'skipped') {
        skippedCount++;
        return;
      }
      deliveredCount++;
      deliveredPanTotal += Number(del.panQty) || 0;
      deliveredFactTotal += Number(del.factQty) || 0;
      if (bakeryLoads[c.bakeryId]) {
        bakeryLoads[c.bakeryId].deliveredPan += Number(del.panQty) || 0;
        bakeryLoads[c.bakeryId].deliveredSales += Number(del.total) || 0;
      }

      if (del.status === 'paid') {
        if (del.method === 'transfer') transferSales += del.total;
        else cashSales += del.total;
      } else if (del.status === 'fiado') {
        fiadoSales += del.total;
      }
    });

    let cashDebtPay = 0;
    let transferDebtPay = 0;
    state.today.debtPayments.forEach((p) => {
      if (p.method === 'transfer') transferDebtPay += p.amount;
      else cashDebtPay += p.amount;
    });

    const totalSold = cashSales + transferSales + fiadoSales;
    const totalCashInHand = cashSales + cashDebtPay;
    const totalTransfers = transferSales + transferDebtPay;
    const totalCollected = totalCashInHand + totalTransfers;

    const useDelivered = deliveredCount > 0;
    let bakeryPanCost = 0;
    Object.values(bakeryLoads).forEach((bl) => {
      const kg = useDelivered ? bl.deliveredPan : bl.plannedPan;
      bl.costToPay = Math.round(kg * bl.costPerPan);
      bakeryPanCost += bl.costToPay;
    });

    const factCost = Math.round(
      (useDelivered ? deliveredFactTotal : plannedFactTotal) * (Number(state.settings.facturasCostPerDoc) || 0)
    );
    const expense = Number(state.settings.dailyExpense) || 0;
    const totalBakeryAndExpense = Math.round(bakeryPanCost + factCost + expense);

    const baseSalesForProfit = useDelivered
      ? totalSold
      : activeClients.reduce((s, c) => s + computeOrderTotal(c), 0);
    const estimatedProfit = Math.round(baseSalesForProfit - totalBakeryAndExpense);

    const loadedPan = Number(state.today.loadedPanKg) || 0;
    const remainingPan = Math.max(0, loadedPan - deliveredPanTotal);
    const totalDebtsOwed = state.clients.reduce((s, c) => s + (Number(c.debt) || 0), 0);

    return {
      activeClientsCount: activeClients.length,
      deliveredCount,
      skippedCount,
      bakeryLoads: Object.values(bakeryLoads),
      plannedPanTotal,
      plannedFactTotal,
      plannedExtras,
      deliveredPanTotal,
      deliveredFactTotal,
      loadedPan,
      remainingPan,
      cashSales,
      transferSales,
      fiadoSales,
      cashDebtPay,
      transferDebtPay,
      totalCashInHand,
      totalTransfers,
      totalCollected,
      totalSold,
      useDelivered,
      bakeryPanCost: Math.round(bakeryPanCost),
      factCost,
      expense,
      totalBakeryAndExpense,
      estimatedProfit,
      halfProfit: Math.round(estimatedProfit / 2),
      totalDebtsOwed
    };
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

    const debtVisible = current.debt > 0 || (current.debtNote && current.debtNote.trim());
    const debtHtml = debtVisible
      ? `
        <div class="debt-box">
          <div class="debt-header">
            <span class="debt-title">💳 DEBE DE ANTES (Fiado)</span>
            <span class="debt-amount">${formatCurrency(current.debt)}</span>
          </div>
          ${current.debtNote ? `<div style="font-weight:700;color:#7F1D1D">📌 ${escapeHtml(current.debtNote)}</div>` : ''}
          ${current.debt > 0 ? `
            <div class="debt-grand-total">
              Pedido de hoy (${formatCurrency(orderTotal)}) + Deuda (${formatCurrency(current.debt)}) = <strong>${formatCurrency(orderTotal + current.debt)}</strong>
            </div>
            <button type="button" class="btn btn-success" id="btn-open-debt-modal">💵 Cobrar deuda / Anotar abono</button>
          ` : ''}
        </div>
      `
      : '';

    const deliveryBlockHtml = delivery
      ? `
        <div class="delivery-done-banner ${delivery.status === 'fiado' ? 'fiado' : delivery.status === 'skipped' ? 'skipped' : ''}">
          <span>
            ${delivery.status === 'paid' ? `✅ Marcado: PAGÓ EFECTIVO — ${formatCurrency(delivery.total)}` : ''}
            ${delivery.status === 'fiado' ? `📝 Marcado: NO PAGÓ — Se sumaron ${formatCurrency(delivery.debtAdded)} a su deuda` : ''}
          </span>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-undo-current-delivery">🔄 Cambiar</button>
        </div>
      `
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

        <div class="order-box">
          ${(order.panQty > 0 || current.panQty > 0) ? `
            <div class="product-stepper-row">
              <div class="product-info">
                <span class="product-name">🥖 ${escapeHtml(getBreadTypeLabel(current.breadType))}</span>
                <span class="product-unit-price">${formatCurrency(current.panPrice)} c/kg</span>
              </div>
              <span class="order-qty-readonly">${formatQty(order.panQty)} Kg</span>
            </div>
          ` : ''}

          ${(order.factQty > 0 || current.factQty > 0 || (order.panQty === 0 && current.panQty === 0)) ? `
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

        ${debtHtml}
        ${deliveryBlockHtml}
      </article>

      <div class="stop-nav-footer">
        <button type="button" class="btn btn-nav-stop btn-nav-prev" id="btn-prev-stop" ${!prevClient ? 'disabled' : ''}>
          <span class="nav-stop-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>
          </span>
          <span class="nav-stop-text">
            <span class="nav-stop-kicker">Anterior</span>
            <span class="nav-stop-name">${prevClient ? escapeHtml(prevClient.name) : 'Inicio'}</span>
          </span>
        </button>
        <button type="button" class="btn btn-nav-stop btn-nav-next" id="btn-next-stop" ${!nextClient ? 'disabled' : ''}>
          <span class="nav-stop-text">
            <span class="nav-stop-kicker">Siguiente</span>
            <span class="nav-stop-name">${nextClient ? escapeHtml(nextClient.name) : 'Fin'}</span>
          </span>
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

    if (el('btn-open-debt-modal')) {
      el('btn-open-debt-modal').addEventListener('click', () => openDebtModal(current.id));
    }

    if (el('btn-mark-cash')) {
      el('btn-mark-cash').addEventListener('click', () => recordDelivery(current, 'paid', 'cash', filtered));
      el('btn-mark-fiado').addEventListener('click', () => recordDelivery(current, 'fiado', null, filtered));
    }

    if (el('btn-undo-current-delivery')) {
      el('btn-undo-current-delivery').addEventListener('click', () => undoDelivery(current.id));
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
    const term = ui.debtSearch.trim().toLowerCase();

    const listClients = state.clients.filter((c) => {
      if (!ui.debtShowAll && !((Number(c.debt) || 0) > 0 || (c.debtNote && c.debtNote.trim()))) {
        return false;
      }
      if (term) {
        const hay = `${c.name} ${c.alias} ${getClientBakeryName(c.bakeryId)} ${c.debtNote || ''}`.toLowerCase();
        if (!hay.includes(term)) return false;
      }
      return true;
    });

    const rowsHtml = listClients.map((c) => {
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

      <div class="list-controls">
        <input type="search" id="debt-search-input" class="big-input" value="${escapeHtml(ui.debtSearch)}" placeholder="🔍 Buscar cliente en deudas..." />
        <div class="filter-pills">
          <button type="button" class="pill ${!ui.debtShowAll ? 'active' : ''}" id="btn-debt-only">Solo con deuda</button>
          <button type="button" class="pill ${ui.debtShowAll ? 'active' : ''}" id="btn-debt-all">Todos los clientes</button>
        </div>
      </div>

      <div class="route-list">
        ${rowsHtml || '<div class="panel-card">No hay deudas registradas con este filtro.</div>'}
      </div>
    `;

    el('debt-search-input').addEventListener('input', (e) => {
      ui.debtSearch = e.target.value;
      const pos = e.target.selectionStart;
      renderDebtsPanel();
      const inp = el('debt-search-input');
      if (inp) {
        inp.focus();
        if (typeof pos === 'number') inp.setSelectionRange(pos, pos);
      }
    });

    el('btn-debt-only').addEventListener('click', () => {
      ui.debtShowAll = false;
      renderDebtsPanel();
    });
    el('btn-debt-all').addEventListener('click', () => {
      ui.debtShowAll = true;
      renderDebtsPanel();
    });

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
    const term = ui.editSearch.trim().toLowerCase();

    const filtered = state.clients.filter((c) => {
      if (ui.editBakery !== 'all' && c.bakeryId !== ui.editBakery) return false;
      if (term) {
        const hay = `${c.name} ${getBreadTypeLabel(c.breadType)} ${getClientBakeryName(c.bakeryId)} ${c.address} ${c.houseDesc} ${c.notes}`.toLowerCase();
        if (!hay.includes(term)) return false;
      }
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
            🥖 ${formatQty(c.panQty)} kg × ${formatCurrency(c.panPrice)}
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
          <button type="button" class="btn btn-secondary btn-sm" data-move-up="${escapeHtml(c.id)}" ${idx === 0 ? 'disabled' : ''}>⬆️ Subir</button>
          <button type="button" class="btn btn-secondary btn-sm" data-move-down="${escapeHtml(c.id)}" ${idx === filtered.length - 1 ? 'disabled' : ''}>⬇️ Bajar</button>
          <button type="button" class="btn btn-primary btn-sm" data-edit-client="${escapeHtml(c.id)}">✏️ Editar</button>
          <button type="button" class="btn btn-danger btn-sm" data-delete-client="${escapeHtml(c.id)}">🗑️</button>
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

    const bakeryRows = state.bakeries.map((b, idx) => `
      <div class="stat-row">
        <div style="flex:1;display:flex;gap:8px;flex-wrap:wrap;align-items:center">
          <input type="text" data-bakery-name="${idx}" value="${escapeHtml(b.name)}" style="max-width:210px" />
          <select data-bakery-color="${idx}" style="max-width:130px">
            <option value="amber" ${b.color === 'amber' ? 'selected' : ''}>🟠 Naranja</option>
            <option value="blue" ${b.color === 'blue' ? 'selected' : ''}>🔵 Azul</option>
            <option value="purple" ${b.color === 'purple' ? 'selected' : ''}>🟣 Violeta</option>
            <option value="teal" ${b.color === 'teal' ? 'selected' : ''}>🟢 Verde</option>
          </select>
          <span>Costo $/kg:</span>
          <input type="number" data-bakery-cost="${idx}" value="${Number(b.costPerPan) || 0}" class="inline-num-input" min="0" step="50" />
        </div>
      </div>
    `).join('');

    const catalogRows = state.catalog.map((p, idx) => `
      <div class="stat-row">
        <div style="flex:1;display:flex;gap:8px;flex-wrap:wrap;align-items:center">
          <input type="text" data-cat-name="${idx}" value="${escapeHtml(p.name)}" style="max-width:240px" />
          <input type="number" data-cat-price="${idx}" value="${Number(p.defaultPrice) || 0}" class="inline-num-input" min="0" step="50" />
          <button type="button" class="btn btn-danger btn-sm" data-cat-del="${idx}">🗑️</button>
        </div>
      </div>
    `).join('');

    const clientPriceRows = state.clients.map((c) => `
      <tr>
        <td><strong>#${c.order} ${escapeHtml(c.name)}</strong></td>
        <td>
          <select data-quick-bakery="${escapeHtml(c.id)}" style="min-width:130px;padding:6px 8px">
            ${state.bakeries.map((b) => `<option value="${escapeHtml(b.id)}" ${b.id === c.bakeryId ? 'selected' : ''}>${escapeHtml(b.name)}</option>`).join('')}
          </select>
        </td>
        <td>
          <select data-quick-bread-type="${escapeHtml(c.id)}" style="min-width:140px;padding:6px 8px">
            <option value="" ${!c.breadType ? 'selected' : ''}>Pan (sin esp.)</option>
            <option value="lena" ${c.breadType === 'lena' ? 'selected' : ''}>Pan de leña</option>
            <option value="rotativo" ${c.breadType === 'rotativo' ? 'selected' : ''}>Pan rotativo</option>
            <option value="ambos" ${c.breadType === 'ambos' ? 'selected' : ''}>Leña y rotativo</option>
          </select>
        </td>
        <td><input type="number" data-quick-pan-qty="${escapeHtml(c.id)}" value="${c.panQty}" min="0" step="0.5" /></td>
        <td><input type="number" data-quick-pan-price="${escapeHtml(c.id)}" value="${c.panPrice}" min="0" step="50" /></td>
        <td><input type="number" data-quick-fact-qty="${escapeHtml(c.id)}" value="${c.factQty}" min="0" step="0.5" /></td>
        <td><input type="number" data-quick-fact-price="${escapeHtml(c.id)}" value="${c.factPrice}" min="0" step="100" /></td>
      </tr>
    `).join('');

    container.innerHTML = `
      <div class="panel-card">
        <h2>🏭 Mis Panaderías (Donde comprás el pan)</h2>
        <p class="field-hint">Poneles el nombre real de cada panadería, el color para que papá distinga las bolsas/canastos, y cuánto te cobran el kilo.</p>
        ${bakeryRows}
        <div style="margin-top:10px">
          <button type="button" id="btn-add-bakery" class="btn btn-secondary btn-sm">➕ Agregar otra panadería</button>
        </div>
        <div class="stat-row" style="margin-top:12px">
          <span>Costo Facturas ($ / docena):</span>
          <input type="number" id="cfg-fact-cost" class="inline-num-input" value="${Number(state.settings.facturasCostPerDoc) || 0}" min="0" step="100" />
        </div>
        <div class="stat-row">
          <label class="toggle-chip">
            <input type="checkbox" id="cfg-split-two" ${state.settings.splitProfitInTwo ? 'checked' : ''} />
            <span>Mostrar división de ganancia ÷ 2 en el cierre</span>
          </label>
        </div>
      </div>

      <div class="panel-card">
        <h2>📈 Aumento Rápido de Precios</h2>
        <p class="field-hint">Cuando sube una panadería, ajustá los precios de sus clientes en un toque (redondeado a $50):</p>
        <div class="form-grid">
          <label class="field">
            <span>Panadería</span>
            <select id="bulk-bakery">
              <option value="all">Todas las panaderías</option>
              ${state.bakeries.map((b) => `<option value="${escapeHtml(b.id)}">${escapeHtml(b.name)}</option>`).join('')}
            </select>
          </label>
          <label class="field">
            <span>Producto</span>
            <select id="bulk-product">
              <option value="pan">Pan ($/kg)</option>
              <option value="fact">Facturas ($/doc)</option>
            </select>
          </label>
          <label class="field">
            <span>Tipo de aumento</span>
            <select id="bulk-type">
              <option value="fixed">Sumar monto fijo ($)</option>
              <option value="percent">Subir porcentaje (%)</option>
            </select>
          </label>
          <label class="field">
            <span>Valor (ej: 100 o 10)</span>
            <input type="number" id="bulk-value" value="100" step="10" />
          </label>
        </div>
        <div style="margin-top:12px">
          <button type="button" id="btn-apply-bulk-price" class="btn btn-primary btn-lg">🚀 Aplicar aumento ahora</button>
        </div>
      </div>

      <div class="panel-card">
        <h2>📋 Tabla Rápida por Cliente</h2>
        <div class="price-table-wrap">
          <table class="price-table">
            <thead>
              <tr>
                <th>Cliente</th>
                <th>Panadería</th>
                <th>Tipo Pan</th>
                <th>Pan (kg)</th>
                <th>Precio Pan ($)</th>
                <th>Fact. (doc)</th>
                <th>Precio Fact. ($)</th>
              </tr>
            </thead>
            <tbody>${clientPriceRows}</tbody>
          </table>
        </div>
      </div>

      <div class="panel-card">
        <h2>🥐 Otros Productos del Catálogo</h2>
        <p class="field-hint">Productos extra que podés sumar en cualquier cliente (galletas, pan de salvado, prepizzas, etc.).</p>
        ${catalogRows || '<p>Sin productos extra.</p>'}
        <div style="margin-top:10px">
          <button type="button" id="btn-add-catalog" class="btn btn-secondary">➕ Nuevo Producto</button>
        </div>
      </div>
    `;

    el('btn-apply-bulk-price').addEventListener('click', applyBulkPriceIncrease);

    container.querySelectorAll('[data-quick-bakery]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const client = state.clients.find((c) => c.id === sel.dataset.quickBakery);
        if (!client) return;
        client.bakeryId = sel.value;
        saveState();
        showToast(`🏭 ${client.name} ahora es de ${getClientBakeryName(sel.value)}`);
      });
    });

    container.querySelectorAll('[data-quick-bread-type]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const client = state.clients.find((c) => c.id === sel.dataset.quickBreadType);
        if (!client) return;
        client.breadType = sel.value;
        saveState();
        showToast(`🥖 ${client.name}: ${getBreadTypeLabel(sel.value) || 'Sin especificar'}`);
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
      });
    });
    container.querySelectorAll('[data-bakery-cost]').forEach((inp) => {
      inp.addEventListener('change', () => {
        state.bakeries[Number(inp.dataset.bakeryCost)].costPerPan = Math.max(0, Number(inp.value) || 0);
        saveState();
        showToast('💾 Costo de panadería actualizado');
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
    el('cfg-split-two').addEventListener('change', (e) => {
      state.settings.splitProfitInTwo = e.target.checked;
      saveState();
    });

    container.querySelectorAll('[data-cat-name]').forEach((inp) => {
      inp.addEventListener('change', () => {
        state.catalog[Number(inp.dataset.catName)].name = inp.value.trim() || 'Producto';
        saveState();
      });
    });
    container.querySelectorAll('[data-cat-price]').forEach((inp) => {
      inp.addEventListener('change', () => {
        state.catalog[Number(inp.dataset.catPrice)].defaultPrice = Math.max(0, Number(inp.value) || 0);
        saveState();
      });
    });
    container.querySelectorAll('[data-cat-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.catalog.splice(Number(btn.dataset.catDel), 1);
        saveState();
        renderEditPricesPanel();
      });
    });
    el('btn-add-catalog').addEventListener('click', () => {
      state.catalog.push({ id: 'p_' + Date.now(), name: 'Nuevo Pan', defaultPrice: 2500 });
      saveState();
      renderEditPricesPanel();
    });
  }

  function updateClientInlineField(clientId, field, rawVal) {
    const client = state.clients.find((c) => c.id === clientId);
    if (!client) return;
    client[field] = Math.max(0, Number(rawVal) || 0);
    saveState();
    showToast(`💾 Actualizado ${client.name}`);
  }

  function applyBulkPriceIncrease() {
    const bakery = el('bulk-bakery').value;
    const prod = el('bulk-product').value;
    const type = el('bulk-type').value;
    const val = Number(el('bulk-value').value) || 0;
    if (val === 0) return;
    if (!confirm('¿Confirmás aplicar este cambio de precio?')) return;

    const field = prod === 'pan' ? 'panPrice' : 'factPrice';
    let count = 0;
    state.clients.forEach((c) => {
      if (bakery !== 'all' && c.bakeryId !== bakery) return;
      const base = Number(c[field]) || 0;
      const next = type === 'fixed'
        ? base + val
        : Math.round((base * (1 + val / 100)) / 50) * 50;
      c[field] = Math.max(0, next);
      count++;
    });
    saveState();
    renderEditPricesPanel();
    showToast(`✅ Precios actualizados en ${count} clientes`);
  }

  // =========================================================
  // RENDERING: MODO EDICIÓN — SYNC, EXCEL, PIN & HISTORY
  // =========================================================

  function renderEditSyncPanel() {
    const container = el('sync-panel-container');

    container.innerHTML = `
      <div class="panel-card">
        <h2>📲 Pasar la Ruta Actualizada al Celular de Papá</h2>
        <p class="field-hint">
          Cuando cargues direcciones, descripciones de casas o precios nuevos, mandáselo por WhatsApp en 1 toque:
        </p>
        <div class="cash-actions-stack">
          <button type="button" id="btn-share-whatsapp-link" class="btn btn-success btn-lg">
            📲 Enviar actualización por WhatsApp
          </button>
          <button type="button" id="btn-copy-sync-code" class="btn btn-secondary">
            📋 Copiar código de ruta (por si la abrís sin internet/link)
          </button>
        </div>
        <div style="margin-top:14px">
          <label class="field">
            <span>📥 Si recibiste un código de ruta, pegalo acá para cargarlo:</span>
            <textarea id="txt-paste-code" rows="2" placeholder="Pegá acá el texto que empieza con PAN1:... o el enlace #r=..."></textarea>
          </label>
          <button type="button" id="btn-import-pasted-code" class="btn btn-primary" style="margin-top:8px">Cargar código pegado</button>
        </div>
      </div>

      <div class="panel-card">
        <h2>📊 Excel (CSV) y Respaldo en Archivo</h2>
        <div class="delivery-actions">
          <button type="button" id="btn-export-csv" class="btn btn-teal">📥 Descargar Excel (.csv)</button>
          <label class="btn btn-secondary" style="cursor:pointer">
            📤 Importar desde Excel (.csv)
            <input type="file" id="file-import-csv" accept=".csv,.txt" class="hidden" />
          </label>
          <button type="button" id="btn-export-json" class="btn btn-secondary">💾 Guardar Respaldo (.json)</button>
          <label class="btn btn-secondary" style="cursor:pointer">
            📂 Restaurar Respaldo (.json)
            <input type="file" id="file-import-json" accept=".json" class="hidden" />
          </label>
        </div>
      </div>

      <div class="panel-card">
        <h2>🔠 Tamaño de Letra y 🔒 Protección para Papá</h2>
        <div class="stat-row">
          <span>Tamaño de letra en pantalla:</span>
          <select id="cfg-font-size" style="max-width:200px">
            <option value="normal" ${state.settings.fontSize === 'normal' ? 'selected' : ''}>Normal (A)</option>
            <option value="large" ${state.settings.fontSize === 'large' ? 'selected' : ''}>Grande (A+)</option>
            <option value="xlarge" ${state.settings.fontSize === 'xlarge' ? 'selected' : ''}>Muy Grande (A++)</option>
          </select>
        </div>
        <label class="toggle-chip" style="margin:12px 0 10px">
          <input type="checkbox" id="cfg-pin-enabled" ${state.settings.editPinEnabled ? 'checked' : ''} />
          <span>Pedir clave para entrar a Modo Edición (evita toques por error en la calle)</span>
        </label>
        <label class="field" style="max-width:220px">
          <span>Clave numérica (ej: 1234):</span>
          <input type="text" id="cfg-pin-value" inputmode="numeric" maxlength="8" value="${escapeHtml(state.settings.editPin || '1234')}" />
        </label>
      </div>

      <div class="panel-card">
        <h2>❓ Cómo poner esta App como Ícono en el Celular de Papá (Gratis)</h2>
        <ol style="padding-left:20px;margin:0;line-height:1.6">
          <li>En tu compu, entrá a <strong>app.netlify.com/drop</strong> (o GitHub Pages) y arrastrá toda la carpeta <strong>"Reparto de pan"</strong>. En 10 segundos te da un link web gratis.</li>
          <li>Mandale ese link a tu papá por WhatsApp. Cuando lo abra en Chrome (Android) o Safari (iPhone), tocá <strong>"Agregar a pantalla de inicio"</strong>.</li>
          <li>¡Listo! Le queda un ícono en la pantalla como cualquier app, <strong>funciona incluso sin señal en la calle</strong>, y cada vez que vos cambies algo usás el botón verde <em>"Enviar actualización por WhatsApp"</em> de arriba.</li>
        </ol>
      </div>
    `;

    el('btn-share-whatsapp-link').addEventListener('click', () => shareRouteUpdate(true));
    el('btn-copy-sync-code').addEventListener('click', () => shareRouteUpdate(false));
    el('btn-import-pasted-code').addEventListener('click', handleManualCodeImport);
    el('btn-export-csv').addEventListener('click', exportCSV);
    el('file-import-csv').addEventListener('change', handleCSVFileImport);
    el('btn-export-json').addEventListener('click', exportJSON);
    el('file-import-json').addEventListener('change', handleJSONFileImport);

    el('cfg-font-size').addEventListener('change', (e) => {
      state.settings.fontSize = e.target.value;
      saveState();
      applyFontSize(state.settings.fontSize);
    });
    el('cfg-pin-enabled').addEventListener('change', (e) => {
      state.settings.editPinEnabled = e.target.checked;
      saveState();
      renderHeader();
    });
    el('cfg-pin-value').addEventListener('change', (e) => {
      state.settings.editPin = e.target.value.trim() || '1234';
      saveState();
      showToast('🔒 Clave guardada');
    });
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
  // RENDERING: MODO EDICIÓN — PRINT CENTER
  // =========================================================

  function renderPrintCenter() {
    const container = el('print-center-container');
    container.innerHTML = `
      <div class="panel-card">
        <h2>🖨️ Imprimir Hojas de Reparto para Papá</h2>
        <div class="form-grid">
          <label class="field">
            <span>¿Qué hoja querés imprimir?</span>
            <select id="pr-template">
              <option value="route">📋 Hoja de Ruta Completa (para marcar en la calle)</option>
              <option value="prices">🏭 Lista de Carga por Panadería y Precios</option>
              <option value="debts">💳 Lista de Deudas / Fiados pendientes</option>
            </select>
          </label>
          <label class="field">
            <span>Panadería</span>
            <select id="pr-bakery">
              <option value="all">Todas las panaderías</option>
              ${state.bakeries.map((b) => `<option value="${escapeHtml(b.id)}">${escapeHtml(b.name)}</option>`).join('')}
            </select>
          </label>
          <label class="field">
            <span>Ordenar Hoja de Ruta</span>
            <select id="pr-groupby">
              <option value="route">🚗 En orden de recorrido en la calle (#1, #2, #3...)</option>
              <option value="bakery">🏭 Agrupado por Panadería (como el Excel)</option>
            </select>
          </label>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:14px;margin:12px 0">
          <label class="toggle-chip">
            <input type="checkbox" id="pr-inc-loc" ${ui.printIncludeLocation ? 'checked' : ''} />
            <span>Incluir dirección y descripción de casa</span>
          </label>
          <label class="toggle-chip">
            <input type="checkbox" id="pr-inc-notes" ${ui.printIncludeNotes ? 'checked' : ''} />
            <span>Incluir características del cliente</span>
          </label>
          <label class="toggle-chip">
            <input type="checkbox" id="pr-only-today" ${ui.printOnlyToday ? 'checked' : ''} />
            <span>Solo clientes de hoy</span>
          </label>
        </div>
        <div style="display:flex;gap:10px;flex-wrap:wrap">
          <button type="button" id="btn-do-print" class="btn btn-primary btn-lg">🖨️ IMPRIMIR / GUARDAR PDF</button>
          <button type="button" id="btn-print-back-reparto" class="btn btn-secondary btn-lg">🚚 Volver a Modo Papá</button>
        </div>
      </div>

      <div class="panel-card">
        <h3>Vista Previa de Impresión</h3>
        <div id="print-preview-wrapper" class="print-preview-box"></div>
      </div>
    `;

    el('pr-template').value = ui.printTemplate;
    el('pr-bakery').value = ui.printBakery;
    el('pr-groupby').value = ui.printGroupBy;

    const refreshPreview = () => {
      ui.printTemplate = el('pr-template').value;
      ui.printBakery = el('pr-bakery').value;
      ui.printGroupBy = el('pr-groupby').value;
      ui.printIncludeLocation = el('pr-inc-loc').checked;
      ui.printIncludeNotes = el('pr-inc-notes').checked;
      ui.printOnlyToday = el('pr-only-today').checked;
      const html = buildPrintHtml();
      el('print-preview-wrapper').innerHTML = html;
      el('print-area').innerHTML = html;
    };

    ['pr-template', 'pr-bakery', 'pr-groupby', 'pr-inc-loc', 'pr-inc-notes', 'pr-only-today'].forEach((id) => {
      el(id).addEventListener('change', refreshPreview);
    });

    el('btn-do-print').addEventListener('click', () => {
      el('print-area').innerHTML = buildPrintHtml();
      window.print();
    });

    el('btn-print-back-reparto').addEventListener('click', () => {
      ui.mode = 'reparto';
      ui.pinUnlocked = false;
      renderAll();
    });

    refreshPreview();
  }

  function renderPrintClientRow(c, showBakeryColumn) {
    const orderTot = computeOrderTotal(c);
    const locParts = [];
    if (c.address) locParts.push(`<strong>${escapeHtml(c.address)}</strong>${c.zone ? ` (${escapeHtml(c.zone)})` : ''}`);
    if (c.houseDesc) locParts.push(`Casa: ${escapeHtml(c.houseDesc)}`);
    if (c.phone) locParts.push(`Tel: ${escapeHtml(c.phone)}`);

    const noteParts = [...(c.traits || [])];
    if (c.notes) noteParts.push(c.notes);
    if (c.debtNote) noteParts.push(`Deuda: ${c.debtNote}`);

    return `
      <tr class="print-row-${escapeHtml(getClientBakeryColor(c.bakeryId))}">
        <td style="width:32px;text-align:center"><strong>${c.order}</strong></td>
        <td>
          <strong style="font-size:14px">${escapeHtml(c.name)}</strong>
          ${showBakeryColumn ? `<span style="margin-left:6px;padding:1px 6px;border:1px solid #333;font-size:11px;font-weight:700">${escapeHtml(getClientBakeryName(c.bakeryId))}</span>` : ''}
          ${c.alias ? `<div><small>${escapeHtml(c.alias)}</small></div>` : ''}
          ${ui.printIncludeLocation && locParts.length ? `<div style="margin-top:3px">${locParts.join('<br>')}</div>` : ''}
          ${ui.printIncludeNotes && noteParts.length ? `<div style="margin-top:3px;font-style:italic">Ojo: ${escapeHtml(noteParts.join(' · '))}</div>` : ''}
        </td>
        <td style="width:130px">
          <strong>${formatQty(c.panQty)} kg</strong> ${escapeHtml(getBreadTypeLabel(c.breadType))} (${formatCurrency(c.panPrice)})
          ${c.factQty > 0 ? `<br><strong>${formatQty(c.factQty)} doc</strong> fact (${formatCurrency(c.factPrice)})` : ''}
        </td>
        <td style="width:95px">
          <strong>${formatCurrency(orderTot)}</strong>
          ${c.debt > 0 ? `<br><small>Debe: ${formatCurrency(c.debt)}</small>` : ''}
        </td>
        <td class="print-check-col">
          <div><span class="print-box-line"></span> Pagó</div>
          <div><span class="print-box-line"></span> Fiado</div>
          <div><span class="print-box-line"></span> No pidió</div>
        </td>
      </tr>
    `;
  }

  function buildPrintHtml() {
    const todayLabel = new Date().toLocaleDateString('es-AR', {
      weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
    });
    const dayNum = String(new Date().getDay());

    const clients = state.clients.filter((c) => {
      if (ui.printBakery !== 'all' && c.bakeryId !== ui.printBakery) return false;
      if (ui.printOnlyToday && !clientMatchesDay(c, dayNum)) return false;
      return true;
    });

    if (ui.printTemplate === 'prices') {
      const m = getSummaryMetrics();
      const rows = clients.map((c) => `
        <tr>
          <td><strong>#${c.order}</strong></td>
          <td><strong>${escapeHtml(c.name)}</strong><br><small>${escapeHtml(getClientBakeryName(c.bakeryId))}</small></td>
          <td>${formatQty(c.panQty)} kg</td>
          <td><strong>${formatCurrency(c.panPrice)}</strong></td>
          <td>${c.factQty > 0 ? `${formatQty(c.factQty)} doc` : '—'}</td>
          <td>${formatCurrency(c.factPrice)}</td>
        </tr>
      `).join('');

      return `
        <div class="print-sheet">
          <div class="print-header">
            <div>
              <h1>🏭 Lista de Carga por Panadería y Precios</h1>
              <div>${escapeHtml(todayLabel)}</div>
            </div>
            <div><strong>Total Pan: ${formatQty(m.plannedPanTotal)} kg · Facturas: ${formatQty(m.plannedFactTotal)} doc</strong></div>
          </div>
          <div style="margin-bottom:10px;padding:8px;border:1px solid #333">
            <strong>Compra / Carga por Panadería:</strong><br>
            ${m.bakeryLoads.map((b) => `${escapeHtml(b.name)}: <strong>${formatQty(b.plannedPan)} kg</strong> (A pagar: ${formatCurrency(b.costToPay)})`).join(' &nbsp;|&nbsp; ')}
          </div>
          <table class="print-table">
            <thead>
              <tr>
                <th>#</th><th>Cliente</th><th>Pan Hab.</th><th>Precio Pan</th><th>Facturas</th><th>Precio Fact.</th>
              </tr>
            </thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      `;
    }

    if (ui.printTemplate === 'debts') {
      const debtors = clients.filter((c) => c.debt > 0 || (c.debtNote && c.debtNote.trim()));
      const totalDebt = debtors.reduce((s, c) => s + (Number(c.debt) || 0), 0);
      const rows = debtors.map((c) => `
        <tr>
          <td>#${c.order}</td>
          <td><strong>${escapeHtml(c.name)}</strong>${c.phone ? `<br>Tel: ${escapeHtml(c.phone)}` : ''}</td>
          <td>${escapeHtml(c.address || '—')}</td>
          <td><strong>${formatCurrency(c.debt)}</strong></td>
          <td>${escapeHtml(c.debtNote || '')}</td>
          <td style="width:120px"></td>
        </tr>
      `).join('');

      return `
        <div class="print-sheet">
          <div class="print-header">
            <div><h1>💳 Lista de Deudas / Cuenta Corriente</h1><div>${escapeHtml(todayLabel)}</div></div>
            <div><strong>Total a cobrar: ${formatCurrency(totalDebt)}</strong></div>
          </div>
          <table class="print-table">
            <thead>
              <tr><th>#</th><th>Cliente</th><th>Dirección</th><th>Deuda</th><th>Nota</th><th>Abonó hoy ($)</th></tr>
            </thead>
            <tbody>${rows || '<tr><td colspan="6">No hay deudas registradas.</td></tr>'}</tbody>
          </table>
        </div>
      `;
    }

    const totalPanAll = clients.reduce((s, c) => s + (Number(c.panQty) || 0), 0);
    const totalFactAll = clients.reduce((s, c) => s + (Number(c.factQty) || 0), 0);

    let bodyHtml = '';
    if (ui.printGroupBy === 'bakery') {
      const bakeriesToShow = ui.printBakery === 'all' ? state.bakeries : state.bakeries.filter((b) => b.id === ui.printBakery);
      bodyHtml = bakeriesToShow.map((b) => {
        const bClients = clients.filter((c) => c.bakeryId === b.id);
        if (!bClients.length) return '';
        const bPan = bClients.reduce((s, c) => s + (Number(c.panQty) || 0), 0);
        const bSales = bClients.reduce((s, c) => s + computeOrderTotal(c), 0);
        const bCost = Math.round(bPan * (Number(b.costPerPan) || 0));
        return `
          <div class="print-zone-title">${escapeHtml(b.name)} — ${formatQty(bPan)} kg pan · A pagar panadería: ${formatCurrency(bCost)} · Venta est.: ${formatCurrency(bSales)}</div>
          <table class="print-table">
            <thead>
              <tr><th>#</th><th>Cliente / Dirección / Casa / Características</th><th>Pedido</th><th>Total</th><th>Estado</th></tr>
            </thead>
            <tbody>${bClients.map((c) => renderPrintClientRow(c, false)).join('')}</tbody>
          </table>
        `;
      }).join('');
    } else {
      bodyHtml = `
        <table class="print-table">
          <thead>
            <tr><th>#</th><th>Cliente / Panadería / Dirección / Características</th><th>Pedido</th><th>Total</th><th>Estado</th></tr>
          </thead>
          <tbody>${clients.map((c) => renderPrintClientRow(c, true)).join('')}</tbody>
        </table>
      `;
    }

    return `
      <div class="print-sheet">
        <div class="print-header">
          <div>
            <h1>🥖 Hoja de Ruta — Reparto de Pan</h1>
            <div>${escapeHtml(todayLabel)}</div>
          </div>
          <div style="text-align:right">
            <strong>Carga total: ${formatQty(totalPanAll)} kg pan · ${formatQty(totalFactAll)} doc. facturas</strong><br>
            <small>Clientes en hoja: ${clients.length}</small>
          </div>
        </div>
        ${bodyHtml}
      </div>
    `;
  }

  // =========================================================
  // MODALS: CLIENT EDITOR, JUMP STOP, DEBT PAYMENT, PIN
  // =========================================================

  function openClientModal(clientId) {
    const client = clientId ? state.clients.find((c) => c.id === clientId) : null;
    el('client-modal-title').textContent = client ? `Editar: ${client.name}` : '➕ Nuevo Cliente';
    el('cf-id').value = client ? client.id : '';
    el('cf-name').value = client ? client.name : '';
    populateBakerySelect(el('cf-bakery'), client ? client.bakeryId : state.bakeries[0].id, null);
    el('cf-phone').value = client ? client.phone : '';
    el('cf-address').value = client ? client.address : '';
    el('cf-house').value = client ? client.houseDesc : '';
    el('cf-coords').value = client ? client.coords : '';
    el('cf-notes').value = client ? client.notes : '';
    el('cf-pan-qty').value = client ? client.panQty : 1;
    el('cf-bread-type').value = client ? (client.breadType || '') : '';
    el('cf-pan-price').value = client ? client.panPrice : 2850;
    el('cf-fact-qty').value = client ? client.factQty : 0;
    el('cf-fact-price').value = client ? client.factPrice : 5000;
    el('cf-debt').value = client ? client.debt : 0;
    el('cf-debt-note').value = client ? client.debtNote : '';

    const selectedTraits = new Set(client ? client.traits : []);
    const tagsEl = el('cf-tags-container');
    tagsEl.innerHTML = PRESET_TRAITS.map((t) => `
      <button type="button" class="tag-option ${selectedTraits.has(t) ? 'selected' : ''}" data-trait="${escapeHtml(t)}">${escapeHtml(t)}</button>
    `).join('');
    tagsEl.querySelectorAll('.tag-option').forEach((btn) => {
      btn.addEventListener('click', () => btn.classList.toggle('selected'));
    });

    const allDays = client ? client.allDays : true;
    const selectedDays = new Set(client ? client.days : [0, 1, 2, 3, 4, 5, 6]);
    el('cf-all-days').checked = allDays;
    const daysEl = el('cf-days-picker');
    daysEl.classList.toggle('hidden', allDays);
    daysEl.innerHTML = DAYS_OF_WEEK.map((d) => `
      <button type="button" class="day-btn ${selectedDays.has(d.id) ? 'selected' : ''}" data-day-id="${d.id}">${d.short}</button>
    `).join('');
    daysEl.querySelectorAll('.day-btn').forEach((btn) => {
      btn.addEventListener('click', () => btn.classList.toggle('selected'));
    });

    renderClientFormExtras(client ? client.extras : []);
    el('client-modal').classList.remove('hidden');
  }

  function renderClientFormExtras(extras) {
    const list = el('cf-extras-list');
    list.innerHTML = (extras || []).map((ex, i) => `
      <div class="extra-edit-row" data-extra-row="${i}">
        <input type="text" class="ex-name" value="${escapeHtml(ex.name)}" placeholder="Producto" />
        <input type="number" class="ex-qty" value="${ex.qty}" min="0" step="0.5" placeholder="Cant." />
        <input type="number" class="ex-price" value="${ex.price}" min="0" step="50" placeholder="Precio $" />
        <button type="button" class="btn btn-danger btn-sm ex-del">✕</button>
      </div>
    `).join('');
    list.querySelectorAll('.ex-del').forEach((btn) => {
      btn.addEventListener('click', () => btn.closest('.extra-edit-row').remove());
    });
  }

  function saveClientForm(e) {
    e.preventDefault();
    const id = el('cf-id').value;
    const traits = Array.from(el('cf-tags-container').querySelectorAll('.tag-option.selected')).map((b) => b.dataset.trait);
    const allDays = el('cf-all-days').checked;
    const days = allDays
      ? [0, 1, 2, 3, 4, 5, 6]
      : Array.from(el('cf-days-picker').querySelectorAll('.day-btn.selected')).map((b) => Number(b.dataset.dayId));

    const extras = Array.from(el('cf-extras-list').querySelectorAll('.extra-edit-row')).map((row) => ({
      name: row.querySelector('.ex-name').value.trim() || 'Otro',
      qty: Number(row.querySelector('.ex-qty').value) || 0,
      price: Number(row.querySelector('.ex-price').value) || 0
    })).filter((ex) => ex.name);

    const data = {
      name: el('cf-name').value.trim(),
      bakeryId: el('cf-bakery').value,
      phone: el('cf-phone').value.trim(),
      address: el('cf-address').value.trim(),
      houseDesc: el('cf-house').value.trim(),
      coords: el('cf-coords').value.trim(),
      traits,
      notes: el('cf-notes').value.trim(),
      breadType: el('cf-bread-type').value,
      panQty: Math.max(0, Number(el('cf-pan-qty').value) || 0),
      panPrice: Math.max(0, Number(el('cf-pan-price').value) || 0),
      factQty: Math.max(0, Number(el('cf-fact-qty').value) || 0),
      factPrice: Math.max(0, Number(el('cf-fact-price').value) || 0),
      extras,
      allDays,
      days,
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
    el('guided-panel').classList.toggle('hidden', nextTab !== 'guided');
    el('debts-panel').classList.toggle('hidden', nextTab !== 'debts');

    if (nextTab === 'guided') renderGuidedPanel();
    else renderDebtsPanel();
  }

  function switchEditTab(etabName) {
    if (etabName !== 'print' && state.settings.editPinEnabled && !ui.pinUnlocked) {
      requestEditAccess(() => switchEditTab(etabName));
      return;
    }
    ui.editTab = etabName;
    document.querySelectorAll('.edit-tab').forEach((b) => {
      b.classList.toggle('active', b.dataset.etab === etabName);
    });
    el('edit-clients-panel').classList.toggle('hidden', etabName !== 'clients');
    el('edit-prices-panel').classList.toggle('hidden', etabName !== 'prices');
    el('edit-sync-panel').classList.toggle('hidden', etabName !== 'sync');
    el('edit-print-panel').classList.toggle('hidden', etabName !== 'print');

    if (etabName === 'clients') renderEditClientsPanel();
    else if (etabName === 'prices') renderEditPricesPanel();
    else if (etabName === 'sync') renderEditSyncPanel();
    else if (etabName === 'print') renderPrintCenter();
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
          if (ui.editTab === 'print') ui.editTab = 'clients';
          renderAll();
        });
      } else {
        ui.mode = 'reparto';
        ui.pinUnlocked = false;
        renderAll();
      }
    });

    el('btn-open-print').addEventListener('click', () => {
      ui.mode = 'edicion';
      ui.editTab = 'print';
      renderAll();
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
    el('edit-client-search').addEventListener('input', (e) => {
      ui.editSearch = e.target.value;
      renderEditClientsPanel();
    });
    el('edit-bakery-filter').addEventListener('change', (e) => {
      ui.editBakery = e.target.value;
      renderEditClientsPanel();
    });

    el('client-form').addEventListener('submit', saveClientForm);
    el('cf-all-days').addEventListener('change', (e) => {
      el('cf-days-picker').classList.toggle('hidden', e.target.checked);
    });
    el('btn-add-client-extra').addEventListener('click', () => {
      const def = state.catalog[0] || { name: 'Otro producto', defaultPrice: 2000 };
      const currentRows = Array.from(el('cf-extras-list').querySelectorAll('.extra-edit-row')).map((row) => ({
        name: row.querySelector('.ex-name').value,
        qty: Number(row.querySelector('.ex-qty').value) || 0,
        price: Number(row.querySelector('.ex-price').value) || 0
      }));
      currentRows.push({ name: def.name, qty: 1, price: def.defaultPrice });
      renderClientFormExtras(currentRows);
    });
    el('btn-get-gps').addEventListener('click', () => {
      if (!navigator.geolocation) {
        alert('Este dispositivo no permite obtener ubicación GPS.');
        return;
      }
      const btn = el('btn-get-gps');
      btn.textContent = '⏳ Buscando ubicación...';
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          el('cf-coords').value = `${pos.coords.latitude.toFixed(6)}, ${pos.coords.longitude.toFixed(6)}`;
          btn.textContent = '✅ ¡Ubicación GPS capturada!';
          setTimeout(() => { btn.textContent = '📍 Guardar mi ubicación GPS actual'; }, 2500);
        },
        () => {
          btn.textContent = '📍 Guardar mi ubicación GPS actual';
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
