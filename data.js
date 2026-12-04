/* =========================================================
   REPARTO DE PAN — INITIAL DATA & DOMAIN HELPERS
   ========================================================= */

(function (global) {
  'use strict';

  const STORAGE_KEY = 'reparto_pan_state_v1';

  const DAYS_OF_WEEK = [
    { id: 1, short: 'Lun', full: 'Lunes' },
    { id: 2, short: 'Mar', full: 'Martes' },
    { id: 3, short: 'Mié', full: 'Miércoles' },
    { id: 4, short: 'Jue', full: 'Jueves' },
    { id: 5, short: 'Vie', full: 'Viernes' },
    { id: 6, short: 'Sáb', full: 'Sábado' },
    { id: 0, short: 'Dom', full: 'Domingo' }
  ];

  const PRESET_TRAITS = [
    '🐕 Perro suelto',
    '👂 Hablar fuerte',
    '🔥 Pan bien cocido',
    '🍞 Pan blanquito',
    '⚖️ Pesa el pan',
    '💰 Paga los viernes',
    '💳 Paga transferencia',
    '⏰ Llegar temprano',
    '📦 Dejar en canasto',
    '🔔 Tocar bocina'
  ];

  function createSeedState() {
    const rawClients = [
      // Panadería 1 (10 clientes + Rolando facturas)
      { id: 'c1',  bakeryId: 'p1', name: 'Cristina',   panQty: 8,  panPrice: 2900, factQty: 0, factPrice: 5000 },
      { id: 'c2',  bakeryId: 'p1', name: 'M. Elena',   panQty: 5,  panPrice: 2800 },
      { id: 'c3',  bakeryId: 'p1', name: 'Carniceria', panQty: 6,  panPrice: 2850, alias: 'Negocio' },
      { id: 'c4',  bakeryId: 'p1', name: 'Elda',       panQty: 4,  panPrice: 2900 },
      { id: 'c5',  bakeryId: 'p1', name: 'Chaco',      panQty: 3,  panPrice: 2850, debtNote: 'Planilla anterior decía Deudas: 62 (confirmar monto exacto en $)' },
      { id: 'c6',  bakeryId: 'p1', name: 'Facundo',    panQty: 10, panPrice: 2800, factQty: 0, factPrice: 5000 },
      { id: 'c7',  bakeryId: 'p1', name: 'Zulma',      panQty: 12, panPrice: 2850, factQty: 9, factPrice: 5000 },
      { id: 'c8',  bakeryId: 'p1', name: 'Carolina',   panQty: 5,  panPrice: 2800 },
      { id: 'c9',  bakeryId: 'p1', name: 'Carni 2',    panQty: 3,  panPrice: 2850, alias: 'Carnicería 2' },
      { id: 'c10', bakeryId: 'p1', name: 'Ramiro',     panQty: 2,  panPrice: 2900 },
      { id: 'c25', bakeryId: 'p1', name: 'Rolando',    panQty: 0,  panPrice: 2850, factQty: 0, factPrice: 5000, notes: 'Cliente de Facturas (planilla anterior)' },

      // Panadería 2 (6 clientes)
      { id: 'c11', bakeryId: 'p2', name: 'Dani',       panQty: 7,  panPrice: 2900 },
      { id: 'c12', bakeryId: 'p2', name: 'Gallego',    panQty: 6,  panPrice: 2800 },
      { id: 'c13', bakeryId: 'p2', name: 'Diego',      panQty: 5,  panPrice: 2200 },
      { id: 'c14', bakeryId: 'p2', name: 'Galletas',   panQty: 1,  panPrice: 2100 },
      { id: 'c15', bakeryId: 'p2', name: 'Hilda',      panQty: 3,  panPrice: 2850 },
      { id: 'c16', bakeryId: 'p2', name: 'Elena',      panQty: 5,  panPrice: 2500 },

      // Panadería 3 (8 clientes)
      { id: 'c17', bakeryId: 'p3', name: 'Moni',       panQty: 3,  panPrice: 1900 },
      { id: 'c18', bakeryId: 'p3', name: 'Mauro',      panQty: 6,  panPrice: 2700 },
      { id: 'c19', bakeryId: 'p3', name: 'Arnaldo',    panQty: 3,  panPrice: 2850 },
      { id: 'c20', bakeryId: 'p3', name: 'Jose',       panQty: 3,  panPrice: 2100 },
      { id: 'c21', bakeryId: 'p3', name: 'Alberto',    panQty: 3,  panPrice: 2100 },
      { id: 'c22', bakeryId: 'p3', name: 'Gandara',    panQty: 6,  panPrice: 2200 },
      { id: 'c23', bakeryId: 'p3', name: 'Camila',     panQty: 3,  panPrice: 2500 },
      { id: 'c24', bakeryId: 'p3', name: 'Noemi/Cris', panQty: 7,  panPrice: 2200 }
    ];

    const clients = rawClients.map((c, idx) => ({
      id: c.id,
      order: idx + 1,
      bakeryId: c.bakeryId,
      zone: '',
      name: c.name,
      alias: c.alias || '',
      phone: '',
      address: '',
      houseDesc: '',
      coords: '',
      traits: [],
      notes: c.notes || '',
      panQty: c.panQty ?? 0,
      panPrice: c.panPrice ?? 2850,
      factQty: c.factQty ?? 0,
      factPrice: c.factPrice ?? 5000,
      extras: [],
      allDays: true,
      days: [0, 1, 2, 3, 4, 5, 6],
      debt: 0,
      debtNote: c.debtNote || ''
    }));

    return {
      version: 2,
      bakeries: [
        { id: 'p1', name: 'Panadería 1', costPerPan: 2200, color: 'amber', address: '', notes: 'Revisar costo por kg en Precios y Panaderías' },
        { id: 'p2', name: 'Panadería 2', costPerPan: 1400, color: 'blue',  address: '', notes: '' },
        { id: 'p3', name: 'Panadería 3', costPerPan: 1500, color: 'purple', address: '', notes: '' }
      ],
      catalog: [],
      settings: {
        fontSize: 'large',
        editPinEnabled: false,
        editPin: '1234',
        facturasCostPerDoc: 2000,
        dailyExpense: 0,
        splitProfitInTwo: true
      },
      clients: clients,
      today: {
        dateKey: getTodayDateKey(),
        dayOfWeek: new Date().getDay(),
        loadedPanKg: 139,
        deliveries: {},
        debtPayments: [],
        drafts: {}
      },
      history: []
    };
  }

  function getTodayDateKey() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function formatCurrency(num) {
    const val = Math.round(Number(num) || 0);
    return '$' + val.toLocaleString('es-AR');
  }

  function formatQty(num) {
    const val = Number(num) || 0;
    return Number.isInteger(val) ? String(val) : val.toFixed(1).replace('.', ',');
  }

  global.RepartoData = {
    STORAGE_KEY,
    DAYS_OF_WEEK,
    PRESET_TRAITS,
    createSeedState,
    getTodayDateKey,
    formatCurrency,
    formatQty
  };
})(window);
