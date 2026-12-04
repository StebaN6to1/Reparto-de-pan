/* =========================================================
   REPARTO DE PAN — INITIAL DATA & DOMAIN HELPERS
   ========================================================= */

(function (global) {
  'use strict';

  const STORAGE_KEY = 'reparto_pan_state_v2';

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
      { id: 'c20',             bakeryId: 'p3', name: 'Jose',       panQty: 3,  panPrice: 2100, breadType: 'lena' },
      { id: 'c15',             bakeryId: 'p2', name: 'Hilda',      panQty: 3,  panPrice: 2850, houseDesc: 'Casa ladrillo a la vista', coords: 'https://maps.app.goo.gl/oTK4ad8t7avfUA489' },
      { id: 'c17',             bakeryId: 'p3', name: 'Moni',       panQty: 3,  panPrice: 1900 },
      { id: 'c6',              bakeryId: 'p1', name: 'Facundo',    panQty: 10, panPrice: 2800 },
      { id: 'c10',             bakeryId: 'p1', name: 'Ramiro',     panQty: 2,  panPrice: 2900 },
      { id: 'c22',             bakeryId: 'p3', name: 'Gandara',    panQty: 6,  panPrice: 2200 },
      { id: 'c8',              bakeryId: 'p1', name: 'Carolina',   panQty: 5,  panPrice: 2800 },
      { id: 'c2',              bakeryId: 'p1', name: 'M. Elena',   panQty: 5,  panPrice: 2800 },
      { id: 'c24',             bakeryId: 'p3', name: 'Noemi/Cris', panQty: 7,  panPrice: 2200 },
      { id: 'c23',             bakeryId: 'p3', name: 'Camila',     panQty: 3,  panPrice: 2500 },
      { id: 'c13',             bakeryId: 'p2', name: 'Diego',      panQty: 5,  panPrice: 2200, debt: 11000 },
      { id: 'c1',              bakeryId: 'p1', name: 'Cristina',   panQty: 8,  panPrice: 2900, debt: 23200 },
      { id: 'c7',              bakeryId: 'p1', name: 'Zulma',      panQty: 12, panPrice: 2850 },
      { id: 'c19',             bakeryId: 'p3', name: 'Arnaldo',    panQty: 3,  panPrice: 2850, debt: 8550 },
      { id: 'c_1796354401762', bakeryId: 'p1', name: 'Loma',       panQty: 6,  panPrice: 1900 },
      { id: 'c21',             bakeryId: 'p3', name: 'Alberto',    panQty: 3,  panPrice: 2100, debt: 6300 },
      { id: 'c5',              bakeryId: 'p1', name: 'Chaco',      panQty: 3,  panPrice: 2850, debt: 8550, debtNote: 'Planilla anterior decía Deudas: 62 (confirmar monto exacto en $)' },
      { id: 'c9',              bakeryId: 'p1', name: 'Carni 2',    panQty: 3,  panPrice: 2850, alias: 'Carnicería 2' },
      { id: 'c3',              bakeryId: 'p1', name: 'Carniceria', panQty: 6,  panPrice: 2850, alias: 'Negocio' },
      { id: 'c18',             bakeryId: 'p3', name: 'Mauro',      panQty: 6,  panPrice: 2700, debt: 16200 },
      { id: 'c16',             bakeryId: 'p2', name: 'Elena',      panQty: 5,  panPrice: 2500, debt: 12500 },
      { id: 'c12',             bakeryId: 'p2', name: 'Gallego',    panQty: 6,  panPrice: 2800 },
      { id: 'c4',              bakeryId: 'p1', name: 'Elda',       panQty: 4,  panPrice: 2900 },
      { id: 'c11',             bakeryId: 'p2', name: 'Dani',       panQty: 7,  panPrice: 2900, debt: 20300 }
    ];

    const clients = rawClients.map((c, idx) => ({
      id: c.id,
      order: idx + 1,
      bakeryId: c.bakeryId,
      zone: c.zone || '',
      name: c.name,
      alias: c.alias || '',
      phone: c.phone || '',
      address: c.address || '',
      houseDesc: c.houseDesc || '',
      coords: c.coords || '',
      traits: Array.isArray(c.traits) ? c.traits : [],
      notes: c.notes || '',
      breadType: c.breadType || '',
      panQty: c.panQty ?? 0,
      panPrice: c.panPrice ?? 2850,
      factQty: c.factQty ?? 0,
      factPrice: c.factPrice ?? 5000,
      extras: Array.isArray(c.extras) ? c.extras : [],
      allDays: c.allDays !== undefined ? c.allDays : true,
      days: Array.isArray(c.days) ? c.days : [0, 1, 2, 3, 4, 5, 6],
      debt: c.debt ?? 0,
      debtNote: c.debtNote || ''
    }));

    return {
      version: 2,
      bakeries: [
        { id: 'p1', name: 'Rizzo',  costPerPan: 2230, color: 'amber', address: '', notes: 'Revisar costo por kg en Precios y Panaderías' },
        { id: 'p2', name: 'Julian', costPerPan: 1400, color: 'blue',  address: '', notes: '' },
        { id: 'p3', name: 'Pepe',   costPerPan: 1500, color: 'teal',  address: '', notes: '' }
      ],
      catalog: [
        { id: 'p_galleta', name: 'Galletas (kg)', defaultPrice: 2100 }
      ],
      settings: {
        fontSize: 'normal',
        editPinEnabled: false,
        editPin: '1234',
        facturasCostPerDoc: 3000,
        dailyExpense: 7000,
        splitProfitInTwo: true
      },
      clients: clients,
      today: {
        dateKey: getTodayDateKey(),
        dayOfWeek: new Date().getDay(),
        loadedPanKg: 119,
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
