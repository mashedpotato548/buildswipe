/* Acme CRM — shared shell, sample data and helpers (vanilla JS, no build step). */
(function () {
  'use strict';

  var ICONS = {
    home: '<path d="M3 9.5 10 4l7 5.5V16a1 1 0 0 1-1 1h-3.5v-4.5h-5V17H4a1 1 0 0 1-1-1z"/>',
    users: '<circle cx="7.5" cy="7" r="2.8"/><path d="M2.5 16c.4-2.8 2.4-4.3 5-4.3s4.600 1.500 5 4.300"/><circle cx="14" cy="6.500" r="2.200"/><path d="M14.500 11.300c1.800.2 3 1.500 3.300 3.700"/>',
    target: '<circle cx="10" cy="10" r="7"/><circle cx="10" cy="10" r="3.500"/><circle cx="10" cy="10" r=".6"/>',
    doc: '<path d="M5 2.500h6.500L15 6v11a.5.5 0 0 1-.5.500h-9A.5.5 0 0 1 5 17z"/><path d="M11.500 2.500V6H15M7.500 10h5M7.500 13h5"/>',
    box: '<path d="M3 6.500 10 3l7 3.500v7L10 17l-7-3.500z"/><path d="M3 6.500 10 10l7-3.500M10 10v7"/>',
    receipt: '<path d="M5 2.500h10V17l-2.500-1.500L10 17l-2.500-1.500L5 17z"/><path d="M7.500 6.500h5M7.500 9.500h5M7.500 12.500h3"/>',
    gear: '<circle cx="10" cy="10" r="2.600"/><path d="M10 2.500v2M10 15.500v2M2.500 10h2M15.500 10h2M4.700 4.700l1.400 1.400M13.900 13.900l1.400 1.400M4.700 15.300l1.400-1.400M13.900 6.100l1.400-1.400"/>',
    bell: '<path d="M5 14V9a5 5 0 0 1 10 0v5l1.500 1.500h-13z"/><path d="M8.500 17.500h3"/>',
    search: '<circle cx="9" cy="9" r="5.500"/><path d="m13.500 13.500 3.500 3.500"/>',
    download: '<path d="M10 3v9.500M6 9l4 4 4-4M4 16.500h12"/>',
    plus: '<path d="M10 4v12M4 10h12"/>',
    check: '<path d="m4.500 10.500 3.500 3.500 7.500-8"/>',
    pdf: '<path d="M5 2.500h6.500L15 6v11a.5.5 0 0 1-.5.500h-9A.5.5 0 0 1 5 17z"/><path d="M11.500 2.500V6H15"/>',
    send: '<path d="M17 3 3 9l5.500 2.200L17 3zM17 3l-6 14-2.500-5.800"/>'
  };

  function icon(name, stroke) {
    return '<svg viewBox="0 0 20 20" fill="none" stroke="' + (stroke || 'currentColor') +
      '" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICONS[name] + '</svg>';
  }

  var NAV = [
    { id: 'dashboard', label: 'Dashboard', icon: 'home', href: '#' },
    { id: 'customers', label: 'Customers', icon: 'users', href: 'customers.html', count: 128 },
    { id: 'leads', label: 'Leads', icon: 'target', href: 'leads.html', count: 9 },
    { id: 'quotes', label: 'Quotes', icon: 'doc', href: 'quote.html' },
    { id: 'orders', label: 'Orders', icon: 'box', href: 'orders.html' },
    { id: 'invoices', label: 'Invoices', icon: 'receipt', href: 'invoice-email.html' }
  ];

  /** Writes the sidebar + top bar and opens the content area. Call inline at the top of <body>. */
  function shell(active, crumbs) {
    var nav = NAV.map(function (n) {
      return '<a href="' + n.href + '"' + (n.id === active ? ' class="active"' : '') + '>' + icon(n.icon) +
        '<span>' + n.label + '</span>' + (n.count ? '<span class="count">' + n.count + '</span>' : '') + '</a>';
    }).join('');
    var trail = crumbs.map(function (c, i) {
      return i === crumbs.length - 1 ? '<b>' + c + '</b>' : c;
    }).join('<span>/</span>');
    document.write(
      '<div class="loadbar"></div>' +
      '<div class="shell">' +
        '<aside class="sidebar">' +
          '<div class="brand"><div class="brand-mark">A</div>Acme CRM</div>' +
          '<nav class="nav"><div class="nav-label">Workspace</div>' + nav +
          '<div class="nav-label">Admin</div><a href="#">' + icon('gear') + '<span>Settings</span></a></nav>' +
          '<div class="sidebar-foot"><div class="avatar">SB</div><div class="who">Salma Bennani<small>Sales Operations</small></div></div>' +
        '</aside>' +
        '<div class="main">' +
          '<header class="topbar"><div class="crumbs">' + trail + '</div><div class="spacer"></div>' +
            '<div class="org">Acme Maroc SARL</div><div class="bell">' + icon('bell') + '</div><div class="avatar">SB</div></header>' +
          '<div class="content" id="content">'
    );
  }

  function shellEnd() { document.write('</div></div></div>'); }

  // ---------- formatting ----------
  function money(n, decimals) {
    var d = decimals == null ? 2 : decimals;
    var s = Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
    return (n < 0 ? '−' : '') + s;
  }
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function fmtDate(iso) {
    var p = iso.split('-');
    return MONTHS[+p[1] - 1] + ' ' + +p[2] + ', ' + p[0];
  }
  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; });
  }

  // ---------- toast ----------
  var toastTimer;
  function toast(msg) {
    var el = document.querySelector('.toast');
    if (!el) {
      el = document.createElement('div');
      el.className = 'toast';
      el.setAttribute('role', 'status');
      document.body.appendChild(el);
    }
    el.innerHTML = '<span class="ok">' + icon('check', '#fff') + '</span><span>' + esc(msg) + '</span>';
    void el.offsetWidth;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 6000);
  }

  function downloadCsv(filename, header, rows) {
    var lines = [header].concat(rows).map(function (r) {
      return r.map(function (v) {
        v = String(v);
        return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
      }).join(',');
    });
    var blob = new Blob([lines.join('\n') + '\n'], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  }

  // ---------- sample data ----------
  var HEAD_CUSTOMERS = [
    ['Atlas Logistique SARL', 'Imane Berrada', 'Tangier', 'Enterprise', 412600, 'Active'],
    ['Anfa Pharma Distribution', 'Yasmine El Fassi', 'Casablanca', 'Enterprise', 386250, 'Active'],
    ['Bouregreg Engineering', 'Mehdi Tazi', 'Rabat', 'Business', 198400, 'Active'],
    ['Menara Travel & Events', 'Hajar Ouazzani', 'Marrakech', 'Starter', 46900, 'Trial'],
    ['Souss Citrus Coop', 'Salma Idrissi', 'Agadir', 'Business', 132750, 'Active'],
    ['Rif Textiles SA', 'Omar Chraibi', 'Tétouan', 'Business', 88300, 'At risk'],
    ['Fès Leather Works', 'Nadia Lahlou', 'Fès', 'Starter', 27450, 'Active'],
    ['Chaouia Grain Mills', 'Youssef Amrani', 'Settat', 'Enterprise', 274100, 'Active']
  ];
  var PREFIX = ['Maghreb', 'Sahara', 'Toubkal', 'Tensift', 'Zellige', 'Argan', 'Majorelle', 'Kasbah', 'Medina', 'Oasis',
    'Draa', 'Sebou', 'Loukkos', 'Moulouya', 'Atlantic', 'Zagora', 'Hassan', 'Al Boraq', 'Cap Spartel', 'Ourika'];
  var SECTOR = ['Steel Trading', 'Agro Export', 'Packaging', 'Freight', 'Hotels', 'Construction', 'Foods',
    'Energy', 'Auto Parts', 'Telecom', 'Consulting', 'Fisheries', 'Ceramics', 'Cold Storage', 'Media',
    'Medical', 'Irrigation'];
  var FORM = ['SARL', 'SA', '', 'SARL', '', 'Group', ''];
  var FIRST = ['Karim', 'Fatima', 'Rachid', 'Khadija', 'Amine', 'Meryem', 'Hamza', 'Sanaa', 'Reda', 'Loubna',
    'Anas', 'Houda', 'Tarik', 'Ghita', 'Ismail', 'Zineb', 'Othmane', 'Asmae', 'Younes'];
  var LAST = ['Benjelloun', 'Alaoui', 'El Amrani', 'Bennis', 'Cherkaoui', 'Tahiri', 'Naciri', 'Filali', 'Sqalli',
    'Kettani', 'El Idrissi', 'Bouzidi', 'Hajji', 'Lamrani', 'Mansouri', 'Zniber', 'Benkirane'];
  var OTHER_CITIES = ['Rabat', 'Tangier', 'Marrakech', 'Fès', 'Agadir', 'Meknès', 'Rabat', 'Oujda', 'Kenitra', 'Tangier',
    'Tétouan', 'Marrakech', 'El Jadida', 'Mohammedia', 'Rabat', 'Nador', 'Safi'];
  var PLANS = ['Business', 'Starter', 'Business', 'Enterprise', 'Starter'];
  var STATUSES = ['Active', 'Active', 'Active', 'Trial', 'Active', 'At risk', 'Active'];

  function buildCustomers() {
    var out = HEAD_CUSTOMERS.map(function (c) {
      return { name: c[0], contact: c[1], city: c[2], plan: c[3], revenue: c[4], status: c[5] };
    });
    for (var i = 8; i < 128; i++) {
      var form = FORM[i % FORM.length];
      out.push({
        name: PREFIX[i % PREFIX.length] + ' ' + SECTOR[(i * 7) % SECTOR.length] + (form ? ' ' + form : ''),
        contact: FIRST[(i * 5) % FIRST.length] + ' ' + LAST[(i * 3) % LAST.length],
        // exactly 12 of the 128 customers are based in Casablanca (index 1, 12, 23 … 122)
        city: i % 11 === 1 ? 'Casablanca' : OTHER_CITIES[(i * 3) % OTHER_CITIES.length],
        plan: PLANS[(i * 2 + 1) % PLANS.length],
        revenue: 18000 + ((i * 7919) % 3620) * 100 + ((i * 31) % 20) * 50,
        status: STATUSES[(i * 5) % STATUSES.length]
      });
    }
    out.forEach(function (c, i) { c.id = 'C-' + (1041 + i * 3); });
    return out;
  }

  var LEADS = [
    { name: 'Yasmine El Fassi', company: 'Anfa Pharma Distribution', city: 'Casablanca', stage: 'Proposal', value: 86000, last: '2026-11-18' },
    { name: 'Karim Benjelloun', company: 'Tanger Med Freight', city: 'Tangier', stage: 'Qualified', value: 42500, last: '2026-12-02' },
    { name: 'Hajar Ouazzani', company: 'Menara Travel & Events', city: 'Marrakech', stage: 'New', value: 18000, last: '2026-10-29' },
    { name: 'Mehdi Tazi', company: 'Bouregreg Engineering', city: 'Rabat', stage: 'Negotiation', value: 124000, last: '2026-12-04' },
    { name: 'Salma Idrissi', company: 'Souss Citrus Coop', city: 'Agadir', stage: 'Qualified', value: 33200, last: '2026-11-06' },
    { name: 'Omar Chraibi', company: 'Rif Textiles SA', city: 'Tétouan', stage: 'Proposal', value: 57800, last: '2026-11-27' },
    { name: 'Nadia Lahlou', company: 'Fès Leather Works', city: 'Fès', stage: 'New', value: 12400, last: '2026-09-14' },
    { name: 'Youssef Amrani', company: 'Chaouia Grain Mills', city: 'Settat', stage: 'Negotiation', value: 96500, last: '2026-12-01' },
    { name: 'Imane Berrada', company: 'Atlas Logistique SARL', city: 'Tangier', stage: 'Qualified', value: 48000, last: '2026-11-21' }
  ];

  var ORDERS = [
    ['SO-10482', 'Bouregreg Engineering', 'Rabat', '2026-12-04', 38400, 'Processing'],
    ['SO-10481', 'Anfa Pharma Distribution', 'Casablanca', '2026-12-04', 14880, 'Shipped'],
    ['SO-10479', 'Hassan Medical Supplies', 'Rabat', '2026-12-03', 22650, 'Shipped'],
    ['SO-10476', 'Atlas Logistique SARL', 'Tangier', '2026-12-02', 61200, 'Delivered'],
    ['SO-10474', 'Menara Travel & Events', 'Marrakech', '2026-12-02', 9750, 'Pending'],
    ['SO-10471', 'Oasis Print & Media', 'Rabat', '2026-12-01', 7320, 'Shipped'],
    ['SO-10468', 'Chaouia Grain Mills', 'Casablanca', '2026-11-30', 45900, 'Delivered'],
    ['SO-10465', 'Tanger Med Freight', 'Tangier', '2026-11-28', 28150, 'Shipped'],
    ['SO-10463', 'Sebou Irrigation SARL', 'Rabat', '2026-11-27', 17400, 'Delivered'],
    ['SO-10460', 'Majorelle Hospitality Group', 'Marrakech', '2026-11-26', 53600, 'Shipped'],
    ['SO-10457', 'Maghreb Steel Trading', 'Casablanca', '2026-11-25', 94300, 'Processing'],
    ['SO-10455', 'Bouregreg Engineering', 'Rabat', '2026-11-24', 12900, 'Shipped'],
    ['SO-10452', 'Cap Spartel Fisheries', 'Tangier', '2026-11-23', 31750, 'Cancelled'],
    ['SO-10450', 'Zellige Ceramics SA', 'Marrakech', '2026-11-21', 19800, 'Delivered'],
    ['SO-10447', 'Loukkos Agro Export', 'Rabat', '2026-11-20', 26400, 'Pending'],
    ['SO-10444', 'Anfa Pharma Distribution', 'Casablanca', '2026-11-19', 33100, 'Delivered']
  ].map(function (o) { return { id: o[0], customer: o[1], city: o[2], date: o[3], total: o[4], status: o[5] }; });

  window.Acme = {
    icon: icon, shell: shell, shellEnd: shellEnd, money: money, fmtDate: fmtDate, esc: esc,
    toast: toast, downloadCsv: downloadCsv,
    customers: buildCustomers(), leads: LEADS, orders: ORDERS
  };
})();
