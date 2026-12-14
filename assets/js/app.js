/* ==========================================================================
   Reporte regional de ausencias no cubiertas · Grupo Rolsa · CANAM
   Lógica del tablero: filtros, KPIs, gráficos SVG y tabla de datos.
   ========================================================================== */
(function () {
  'use strict';

  var D = window.DATOS;
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  if (!D) {
    var aviso = document.getElementById('alertas');
    if (aviso) aviso.innerHTML = '<div class="alerta alerta--bad"><span class="alerta__icon">!</span><div>No se pudieron cargar los datos del reporte (data/datos.js).</div></div>';
    return;
  }

  /* ------------------------------------------------------------------------
     Catálogos y constantes
     ------------------------------------------------------------------------ */
  var PAISES = D.paises;
  var MESES = D.meses;
  var PAIS_BY_ID = {};
  var MES_BY_ID = {};
  var MES_INDEX = {};
  var MES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

  PAISES.forEach(function (p) { PAIS_BY_ID[p.id] = p; });
  MESES.forEach(function (m, i) { MES_BY_ID[m.id] = m; MES_INDEX[m.id] = i; });

  var PAIS_IDS = PAISES.map(function (p) { return p.id; });

  var COLORS = { NI: '#1d6a8a', HN: '#c8811f', SV: '#b8433a', GT: '#6554a3', CR: '#23815f' };
  var MARKERS = { NI: 'circle', HN: 'square', SV: 'triangle', GT: 'diamond', CR: 'ring' };

  var METRICAS = {
    pctNoCubiertas: {
      label: '% no cubiertas', corto: '% no cub.', tipo: 'pct', polaridad: 'menor', heat: 'bad',
      help: 'Porcentaje de ausencias no cubiertas sobre el total de ausencias. Se muestra tal como está en la fuente.'
    },
    noCubiertas: {
      label: 'No cubiertas', corto: 'No cub.', tipo: 'int', polaridad: 'menor',
      help: 'Cantidad de ausencias que no se pudieron cubrir. La columna del mes seleccionado se resalta.'
    },
    totalAusencias: {
      label: 'Total ausencias', corto: 'Total', tipo: 'int', polaridad: 'neutral',
      help: 'Total de ausencias reportadas en cada país y mes.'
    },
    pctCubiertas: {
      label: '% cubiertas', corto: '% cub.', tipo: 'pct', polaridad: 'mayor', heat: 'good',
      help: 'Porcentaje de ausencias cubiertas sobre el total de ausencias, según la fuente.'
    },
    cubiertas: {
      label: 'Cubiertas', corto: 'Cubiertas', tipo: 'int', polaridad: 'neutral',
      help: 'Cantidad de ausencias que sí se cubrieron.'
    },
    colaboradoresActivos: {
      label: 'Colaboradores activos', corto: 'Activos', tipo: 'int', polaridad: 'neutral',
      help: 'Colaboradores activos reportados para el mes. Marzo y abril solo traen el total, sin apertura por tipo.'
    },
    ausenciasPorColaborador: {
      label: 'Ausencias / colaborador', corto: 'Promedio', tipo: 'dec', polaridad: 'menor',
      help: 'Total de ausencias dividido entre colaboradores activos (cifra de la fuente).'
    }
  };
  var METRICAS_ORDEN = ['pctNoCubiertas', 'noCubiertas', 'totalAusencias', 'pctCubiertas', 'cubiertas', 'colaboradoresActivos', 'ausenciasPorColaborador'];

  var DELTA_POLARIDAD = {
    noCubiertas: 'menor', pctNoCubiertas: 'menor', ausenciasPorColaborador: 'menor',
    pctCubiertas: 'mayor', cubiertas: 'mayor',
    totalAusencias: 'neutral', colaboradoresActivos: 'neutral', comodinesFijos: 'neutral', supervisores: 'neutral'
  };

  var REDUCED_MOTION = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ------------------------------------------------------------------------
     Estado (sincronizado con la URL)
     ------------------------------------------------------------------------ */
  var state = {
    mes: MESES[MESES.length - 1].id,
    pais: 'todos',
    trendMetric: 'pct',
    metrica: 'pctNoCubiertas',
    hidden: {}
  };

  (function initFromUrl() {
    var params = new URLSearchParams(window.location.search);
    var pm = params.get('mes');
    if (pm && MES_BY_ID[pm]) state.mes = pm;
    var pp = params.get('pais');
    if (pp === 'todos' || PAIS_BY_ID[pp]) state.pais = pp || 'todos';
    var ver = params.get('ver');
    if (ver === 'pct' || ver === 'count') state.trendMetric = ver;
    var ind = params.get('ind');
    if (ind && METRICAS[ind]) state.metrica = ind;
  })();

  function updateUrl() {
    try {
      var params = new URLSearchParams();
      params.set('mes', state.mes);
      if (state.pais !== 'todos') params.set('pais', state.pais);
      if (state.trendMetric !== 'pct') params.set('ver', state.trendMetric);
      if (state.metrica !== 'pctNoCubiertas') params.set('ind', state.metrica);
      var qs = params.toString();
      window.history.replaceState(null, '', window.location.pathname + (qs ? '?' + qs : '') + window.location.hash);
    } catch (e) { /* file:// u otros entornos sin history */ }
  }

  /* ------------------------------------------------------------------------
     Formato y utilidades
     ------------------------------------------------------------------------ */
  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }
  function fmtInt(v) {
    if (!isNum(v)) return '—';
    var n = Math.round(v);
    var s = String(Math.abs(n));
    s = s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (n < 0 ? '−' : '') + s;
  }
  function fmtPct(v, dec) {
    if (!isNum(v)) return '—';
    return (v * 100).toFixed(dec == null ? 2 : dec) + '%';
  }
  function fmtDec(v, dec) {
    if (!isNum(v)) return '—';
    return v.toFixed(dec == null ? 2 : dec);
  }
  function fmtSigned(v) {
    if (!isNum(v)) return String(v == null ? '—' : v);
    if (Math.abs(v) < 0.0000001) return '0';
    return (v > 0 ? '+' : '−') + fmtInt(Math.abs(v));
  }
  function fmtSignedPct(v) {
    if (!isNum(v)) return '—';
    return (v > 0 ? '+' : '−') + Math.abs(v * 100).toFixed(2) + '%';
  }
  function fmtFecha(iso) {
    if (!iso) return '—';
    var p = String(iso).split('-');
    if (p.length < 3) return iso;
    var d = parseInt(p[2], 10), m = parseInt(p[1], 10) - 1, y = p[0];
    return d + ' ' + (MES_CORTOS[m] || '') + ' ' + y;
  }
  function fmtMetric(campo, v) {
    var t = (METRICAS[campo] || {}).tipo;
    if (!isNum(v)) return '—';
    if (t === 'pct') return fmtPct(v);
    if (t === 'dec') return fmtDec(v, 2);
    return fmtInt(v);
  }
  function pct1(v) {
    if (!isNum(v)) return '—';
    var x = v * 100;
    return (Math.abs(x - Math.round(x)) < 0.05 ? String(Math.round(x)) : x.toFixed(1)) + '%';
  }
  function markerHtml(pid) {
    return '<i class="marker marker--' + (MARKERS[pid] || 'circle') + '" style="--dot:' + (COLORS[pid] || '#666') + '" aria-hidden="true"></i>';
  }
  function markerSvg(pid, x, y, r, color) {
    var shape = MARKERS[pid] || 'circle';
    var halo = 'stroke="#fffdf9" stroke-width="1.6"';
    if (shape === 'square') {
      return '<rect class="serie-point" x="' + (x - r).toFixed(1) + '" y="' + (y - r).toFixed(1) + '" width="' + (r * 2).toFixed(1) + '" height="' + (r * 2).toFixed(1) + '" rx="1.6" fill="' + color + '" ' + halo + '/>';
    }
    if (shape === 'triangle') {
      return '<path class="serie-point" d="M ' + x.toFixed(1) + ' ' + (y - r - 1.2).toFixed(1) + ' L ' + (x + r + 1.2).toFixed(1) + ' ' + (y + r).toFixed(1) + ' L ' + (x - r - 1.2).toFixed(1) + ' ' + (y + r).toFixed(1) + ' Z" fill="' + color + '" ' + halo + ' stroke-linejoin="round"/>';
    }
    if (shape === 'diamond') {
      return '<path class="serie-point" d="M ' + x.toFixed(1) + ' ' + (y - r - 1.4).toFixed(1) + ' L ' + (x + r + 1.4).toFixed(1) + ' ' + y.toFixed(1) + ' L ' + x.toFixed(1) + ' ' + (y + r + 1.4).toFixed(1) + ' L ' + (x - r - 1.4).toFixed(1) + ' ' + y.toFixed(1) + ' Z" fill="' + color + '" ' + halo + ' stroke-linejoin="round"/>';
    }
    if (shape === 'ring') {
      return '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' + (r + 0.8).toFixed(1) + '" fill="#fffdf9"/><circle class="serie-point" cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' + (r - 0.4).toFixed(1) + '" fill="none" stroke="' + color + '" stroke-width="2.8"/>';
    }
    return '<circle class="serie-point" cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' + r + '" fill="' + color + '" ' + halo + '/>';
  }

  /* ------------------------------------------------------------------------
     Acceso a datos y agregados
     ------------------------------------------------------------------------ */
  function rec(mes, pid) {
    return (D.mensual[mes] && D.mensual[mes][pid]) ? D.mensual[mes][pid] : null;
  }
  function selectedPaises() {
    return state.pais === 'todos' ? PAIS_IDS.slice() : [state.pais];
  }
  function scopeLabel() {
    return state.pais === 'todos' ? 'Región' : PAIS_BY_ID[state.pais].nombre;
  }
  function prevMes(mes) {
    var i = MES_INDEX[mes];
    return i > 0 ? MESES[i - 1].id : null;
  }
  function aggregateField(mes, paises, campo) {
    var usados = [], faltantes = [];
    if (campo === 'pctNoCubiertas' || campo === 'pctCubiertas') {
      var numF = campo === 'pctNoCubiertas' ? 'noCubiertas' : 'cubiertas';
      var n = 0, d = 0;
      paises.forEach(function (p) {
        var r = rec(mes, p);
        if (r && isNum(r[numF]) && isNum(r.totalAusencias) && r.totalAusencias > 0) {
          n += r[numF]; d += r.totalAusencias; usados.push(p);
        } else { faltantes.push(p); }
      });
      return { valor: d > 0 ? n / d : null, usados: usados, faltantes: faltantes };
    }
    if (campo === 'ausenciasPorColaborador') {
      var tn = 0, td = 0;
      paises.forEach(function (p) {
        var r = rec(mes, p);
        if (r && isNum(r.totalAusencias) && isNum(r.colaboradoresActivos) && r.colaboradoresActivos > 0) {
          tn += r.totalAusencias; td += r.colaboradoresActivos; usados.push(p);
        } else { faltantes.push(p); }
      });
      return { valor: td > 0 ? tn / td : null, usados: usados, faltantes: faltantes };
    }
    var sum = 0;
    paises.forEach(function (p) {
      var r = rec(mes, p);
      var v = r ? r[campo] : null;
      if (isNum(v)) { sum += v; usados.push(p); } else { faltantes.push(p); }
    });
    return { valor: usados.length ? sum : null, usados: usados, faltantes: faltantes };
  }
  function valueFor(mes, campo) {
    if (state.pais === 'todos') return aggregateField(mes, PAIS_IDS, campo).valor;
    var r = rec(mes, state.pais);
    if (!r) return null;
    if (campo === 'pctNoCubiertas' && !isNum(r.pctNoCubiertas) && isNum(r.noCubiertas) && isNum(r.totalAusencias) && r.totalAusencias > 0) return r.noCubiertas / r.totalAusencias;
    if (campo === 'pctCubiertas' && !isNum(r.pctCubiertas) && isNum(r.cubiertas) && isNum(r.totalAusencias) && r.totalAusencias > 0) return r.cubiertas / r.totalAusencias;
    return isNum(r[campo]) ? r[campo] : null;
  }
  function paisesConFaltantes(mes, campo) {
    if (state.pais !== 'todos') return valueFor(mes, campo) == null ? [state.pais] : [];
    return aggregateField(mes, PAIS_IDS, campo).faltantes;
  }
  function faltanTexto(pids) {
    if (!pids || !pids.length) return '';
    return ' · Sin dato: ' + pids.map(function (p) { return PAIS_BY_ID[p].nombre; }).join(', ');
  }
  function validForDelta(mes, pid, campo) {
    var r = rec(mes, pid);
    if (!r) return false;
    if (campo === 'pctNoCubiertas') return isNum(r.noCubiertas) && isNum(r.totalAusencias) && r.totalAusencias > 0;
    if (campo === 'pctCubiertas') return isNum(r.cubiertas) && isNum(r.totalAusencias) && r.totalAusencias > 0;
    if (campo === 'ausenciasPorColaborador') return isNum(r.totalAusencias) && isNum(r.colaboradoresActivos) && r.colaboradoresActivos > 0;
    return isNum(r[campo]);
  }
  function getDelta(campo) {
    var pm = prevMes(state.mes);
    if (!pm) return null;
    var paises = selectedPaises();
    var comunes = paises.filter(function (p) { return validForDelta(pm, p, campo) && validForDelta(state.mes, p, campo); });
    if (!comunes.length) return null;
    var curr = aggregateField(state.mes, comunes, campo).valor;
    var prev = aggregateField(pm, comunes, campo).valor;
    if (curr == null || prev == null) return null;
    return {
      diff: curr - prev, curr: curr, prev: prev, comunes: comunes, prevMes: pm,
      excluidos: paises.filter(function (p) { return comunes.indexOf(p) === -1; })
    };
  }
  function deltaTone(campo, diff) {
    if (!isNum(diff) || Math.abs(diff) < 0.0000001) return 'neutral';
    var pol = DELTA_POLARIDAD[campo] || 'neutral';
    if (pol === 'neutral') return 'neutral';
    var sube = diff > 0;
    if (pol === 'menor') return sube ? 'bad' : 'good';
    return sube ? 'good' : 'bad';
  }
  function deltaBadge(campo, opts) {
    opts = opts || {};
    var pm = prevMes(state.mes);
    var d = getDelta(campo);
    var tipo = (METRICAS[campo] || {}).tipo || 'int';
    var title = '';
    if (!d) {
      var txt = !pm ? 'Primer mes del reporte' : ('Sin comparativo con ' + MES_BY_ID[pm].abrev.toLowerCase());
      return '<span class="' + (opts.cls || 'kpi__delta') + ' is-neutral" title="No hay datos suficientes en ambos meses para comparar">' + txt + '</span>';
    }
    var prevNombre = MES_BY_ID[d.prevMes].abrev.toLowerCase();
    if (d.excluidos.length) {
      title = 'Comparado con ' + MES_BY_ID[d.prevMes].nombre.toLowerCase() + ' usando ' + d.comunes.length + ' de ' + selectedPaises().length + ' países con dato (sin dato: ' + d.excluidos.map(function (p) { return PAIS_BY_ID[p].nombre; }).join(', ') + ').';
    }
    var tone = deltaTone(campo, d.diff);
    var arrow = Math.abs(d.diff) < 0.0000001 ? '' : (d.diff > 0 ? '▲ ' : '▼ ');
    var texto = '';
    if (Math.abs(d.diff) < 0.0000001) {
      texto = 'Sin cambio vs. ' + prevNombre;
    } else if (tipo === 'pct') {
      texto = arrow + Math.abs(d.diff * 100).toFixed(2) + ' pp vs. ' + prevNombre;
    } else if (tipo === 'dec') {
      texto = arrow + Math.abs(d.diff).toFixed(2) + ' vs. ' + prevNombre;
    } else {
      var rel = d.prev > 0 ? (d.diff / d.prev) * 100 : null;
      texto = arrow + fmtInt(Math.abs(d.diff)) + (rel != null ? ' (' + (rel > 0 ? '+' : '−') + Math.abs(rel).toFixed(1) + '%)' : '') + ' vs. ' + prevNombre;
    }
    if (opts.short) {
      // Versión compacta para tarjetas de país: "▼ 3 vs. sep"
      if (Math.abs(d.diff) < 0.0000001) texto = 'Sin cambio vs. ' + prevNombre;
      else if (tipo === 'pct') texto = arrow + Math.abs(d.diff * 100).toFixed(2) + ' pp vs. ' + prevNombre;
      else if (tipo === 'dec') texto = arrow + Math.abs(d.diff).toFixed(2) + ' vs. ' + prevNombre;
      else texto = arrow + fmtInt(Math.abs(d.diff)) + ' vs. ' + prevNombre;
    }
    return '<span class="' + (opts.cls || 'kpi__delta') + ' is-' + tone + '"' + (title ? ' title="' + esc(title) + '"' : '') + '>' + texto + '</span>';
  }

  /* ------------------------------------------------------------------------
     Gráfica de evolución (SVG)
     ------------------------------------------------------------------------ */
  function niceScale(maxVal, isPct) {
    if (!(maxVal > 0)) {
      return isPct ? { max: 0.1, ticks: [0, 0.05, 0.1] } : { max: 10, ticks: [0, 5, 10] };
    }
    var rough = maxVal / 4;
    var mag = Math.pow(10, Math.floor(Math.log10(rough)));
    var norm = rough / mag;
    var step = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
    step *= mag;
    var max = Math.ceil(maxVal / step - 1e-9) * step;
    var ticks = [];
    for (var v = 0; v <= max + step * 0.001; v += step) ticks.push(Math.round(v * 1e9) / 1e9);
    return { max: max, ticks: ticks };
  }

  function showTip(html, x, y) {
    var tip = $('#tooltip');
    if (!tip) return;
    tip.innerHTML = html;
    tip.classList.add('is-visible');
    tip.setAttribute('aria-hidden', 'false');
    var r = tip.getBoundingClientRect();
    var left = x - r.width / 2;
    left = Math.max(8, Math.min(left, window.innerWidth - r.width - 8));
    var top = y - r.height - 12;
    if (top < 8) top = y + 22;
    tip.style.left = left + 'px';
    tip.style.top = top + 'px';
  }
  function hideTip() {
    var tip = $('#tooltip');
    if (!tip) return;
    tip.classList.remove('is-visible');
    tip.setAttribute('aria-hidden', 'true');
  }

  function renderTendencia() {
    var metric = state.trendMetric;
    var isPct = metric === 'pct';
    var field = isPct ? 'pctNoCubiertas' : 'noCubiertas';
    var wrap = $('#chart-tendencia');
    var legend = $('#leyenda-tendencia');
    hideTip();

    $('#trend-sub').textContent = isPct
      ? 'Ausencias no cubiertas como % del total de ausencias de cada país'
      : 'Número de ausencias no cubiertas por país y mes';

    $$('#seg-tendencia button').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.dataset.metrica === metric));
    });

    // Leyenda (botones para ocultar/mostrar series)
    legend.innerHTML = PAISES.map(function (p) {
      var r = rec(state.mes, p.id);
      var val = r ? r[field] : null;
      var cls = ['leyenda__item'];
      if (state.hidden[p.id]) cls.push('is-off');
      if (state.pais === p.id) cls.push('is-focus');
      return '<button type="button" class="' + cls.join(' ') + '" data-pais="' + p.id + '" aria-pressed="' + (!state.hidden[p.id]) + '" title="' +
        (state.hidden[p.id] ? 'Mostrar ' : 'Ocultar ') + esc(p.nombre) + ' en la gráfica">' +
        markerHtml(p.id) + '<span>' + esc(p.nombre) + '</span><b>' + (isNum(val) ? (isPct ? fmtPct(val) : fmtInt(val)) : 'Sin dato') + '</b></button>';
    }).join('');

    $$('button', legend).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.dataset.pais;
        if (state.hidden[id]) delete state.hidden[id]; else state.hidden[id] = true;
        renderTendencia();
      });
    });

    var series = PAISES.map(function (p) {
      return {
        id: p.id, nombre: p.nombre, color: COLORS[p.id],
        values: MESES.map(function (m) { var r = rec(m.id, p.id); return r ? r[field] : null; }),
        hidden: !!state.hidden[p.id],
        dim: state.pais !== 'todos' && state.pais !== p.id
      };
    });
    var visible = series.filter(function (s) { return !s.hidden; });

    if (!visible.length) {
      wrap.innerHTML = '<div class="chart-empty">Todos los países están ocultos en la leyenda.<br>Activa al menos uno para ver la gráfica.</div>';
      return;
    }

    var maxData = 0;
    visible.forEach(function (s) { s.values.forEach(function (v) { if (isNum(v) && v > maxData) maxData = v; }); });
    var scale = niceScale(maxData, isPct);

    var W = 760, H = 340;
    var M = { top: 20, right: 24, bottom: 40, left: isPct ? 52 : 48 };
    var pw = W - M.left - M.right, ph = H - M.top - M.bottom, n = MESES.length;
    var X = function (i) { return n === 1 ? M.left + pw / 2 : M.left + (pw * i) / (n - 1); };
    var Y = function (v) { return M.top + ph * (1 - v / scale.max); };
    var stepX = n > 1 ? pw / (n - 1) : pw;
    var selIdx = MES_INDEX[state.mes];

    var svg = [];
    // Grilla y eje Y
    scale.ticks.forEach(function (t) {
      var yy = Y(t);
      svg.push('<line x1="' + M.left + '" x2="' + (W - M.right) + '" y1="' + yy.toFixed(1) + '" y2="' + yy.toFixed(1) + '" class="grid-line' + (t === 0 ? ' grid-line--base' : '') + '"/>');
      var label = isPct ? (+(t * 100).toFixed(1) + '%') : fmtInt(t);
      svg.push('<text x="' + (M.left - 10) + '" y="' + (yy + 4).toFixed(1) + '" text-anchor="end" class="axis-label">' + label + '</text>');
    });

    // Guía del mes seleccionado
    svg.push('<line x1="' + X(selIdx).toFixed(1) + '" x2="' + X(selIdx).toFixed(1) + '" y1="' + (M.top - 4) + '" y2="' + (M.top + ph) + '" class="guia-mes"/>');

    // Etiquetas de mes
    MESES.forEach(function (m, i) {
      var sel = m.id === state.mes;
      svg.push('<text x="' + X(i).toFixed(1) + '" y="' + (H - 14) + '" text-anchor="middle" class="axis-label axis-label--month' + (sel ? ' axis-label--sel' : '') + '">' + esc(m.abrev) + '</text>');
    });

    // Series (primero las atenuadas, al final la seleccionada)
    var ordered = visible.slice().sort(function (a, b) {
      var sa = a.dim ? 0 : (state.pais === a.id ? 2 : 1);
      var sb = b.dim ? 0 : (state.pais === b.id ? 2 : 1);
      return sa - sb;
    });
    ordered.forEach(function (s) {
      var cls = 'serie' + (s.dim ? ' is-dim' : '') + (state.pais === s.id ? ' is-selected' : '');
      var inner = '';
      var seg = [];
      var flush = function () {
        if (!seg.length) return;
        var d = 'M ' + seg.map(function (p) { return p[0].toFixed(1) + ' ' + p[1].toFixed(1); }).join(' L ');
        if (seg.length === 1) d += ' L ' + (seg[0][0] + 0.01).toFixed(2) + ' ' + seg[0][1].toFixed(1);
        inner += '<path class="serie-line" d="' + d + '" stroke="' + s.color + '"/>';
        seg = [];
      };
      s.values.forEach(function (v, i) {
        if (isNum(v)) seg.push([X(i), Y(v)]); else flush();
      });
      flush();
      if (!s.dim) {
        s.values.forEach(function (v, i) {
          if (!isNum(v)) return;
          var r = MESES[i].id === state.mes ? 5.4 : 4.1;
          inner += markerSvg(s.id, X(i), Y(v), r, s.color);
        });
      }
      svg.push('<g class="' + cls + '" data-pais="' + s.id + '">' + inner + '</g>');
    });

    // Zonas de interacción por mes
    MESES.forEach(function (m, i) {
      var x0 = Math.max(M.left, X(i) - stepX / 2);
      var x1 = Math.min(W - M.right, X(i) + stepX / 2);
      svg.push('<rect class="hit" data-i="' + i + '" x="' + x0.toFixed(1) + '" y="' + M.top + '" width="' + (x1 - x0).toFixed(1) + '" height="' + ph + '" tabindex="0" role="button" aria-label="Ver ' + esc(m.nombre) + ' 2026"/>');
    });

    wrap.innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Evolución mensual de ' +
      (isPct ? 'ausencias no cubiertas como porcentaje del total' : 'ausencias no cubiertas') +
      ' por país, de marzo a octubre de 2026">' + svg.join('') + '</svg>';

    var tipHtml = function (i) {
      var m = MESES[i];
      var rows = visible.map(function (s) {
        var v = s.values[i];
        return '<div class="chart-tooltip__row' + (isNum(v) ? '' : ' is-null') + '"><span>' + markerHtml(s.id) + esc(s.nombre) + '</span><b>' +
          (isNum(v) ? (isPct ? fmtPct(v) : fmtInt(v)) : 'Sin dato') + '</b></div>';
      }).join('');
      return '<div class="chart-tooltip__title">' + esc(m.nombre) + ' 2026</div>' + rows;
    };

    $$('.hit', wrap).forEach(function (el) {
      var i = parseInt(el.dataset.i, 10);
      var show = function () {
        var r = el.getBoundingClientRect();
        showTip(tipHtml(i), r.left + r.width / 2, r.top + 16);
      };
      el.addEventListener('mouseenter', show);
      el.addEventListener('focus', show);
      el.addEventListener('mouseleave', hideTip);
      el.addEventListener('blur', hideTip);
      el.addEventListener('click', function () { setMes(MESES[i].id); });
      el.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); setMes(MESES[i].id); }
      });
    });
  }

  /* ------------------------------------------------------------------------
     Volumen y cobertura
     ------------------------------------------------------------------------ */
  function renderVolumen() {
    var mes = state.mes, mi = MES_BY_ID[mes];
    var pids = selectedPaises();
    var wrap = $('#chart-volumen');
    var rows = pids.map(function (pid) {
      var r = rec(mes, pid);
      var ok = r && isNum(r.totalAusencias) && isNum(r.cubiertas) && isNum(r.noCubiertas);
      return { pid: pid, r: r, ok: !!ok };
    });
    var conDato = rows.filter(function (x) { return x.ok; });
    var maxTotal = 0;
    conDato.forEach(function (x) { if (x.r.totalAusencias > maxTotal) maxTotal = x.r.totalAusencias; });

    $('#volumen-sub').textContent = mi.nombre + ' 2026 · ' + (state.pais === 'todos' ? 'los cinco países' : PAIS_BY_ID[state.pais].nombre);

    if (!conDato.length) {
      wrap.innerHTML = '<div class="chart-empty">Sin dato de ausencias para ' + esc(mi.nombre.toLowerCase()) + ' en la selección.</div>';
      $('#volumen-foot').textContent = 'La fuente no registra ausencias para la selección en este mes.';
      return;
    }

    wrap.innerHTML = rows.map(function (x) {
      var p = PAIS_BY_ID[x.pid];
      if (!x.ok) {
        return '<div class="vol-row vol-row--null">' +
          '<div class="vol-row__pais">' + esc(p.nombre) + '</div>' +
          '<div><div class="vol-row__track" role="img" aria-label="' + esc(p.nombre) + ': sin dato en la fuente"></div>' +
          '<div class="vol-null">Sin dato en la fuente para ' + esc(mi.nombre.toLowerCase()) + '.</div></div></div>';
      }
      var r = x.r;
      var base = r.cubiertas + r.noCubiertas;
      var covPct = base > 0 ? (r.cubiertas / base) * 100 : 0;
      var noPct = base > 0 ? (r.noCubiertas / base) * 100 : 0;
      var widthPct = maxTotal > 0 ? Math.min(100, (r.totalAusencias / maxTotal) * 100) : 0;
      var pctNo = isNum(r.pctNoCubiertas) ? r.pctNoCubiertas : (r.totalAusencias > 0 ? r.noCubiertas / r.totalAusencias : null);
      var aria = p.nombre + ': ' + fmtInt(r.totalAusencias) + ' ausencias, ' + fmtInt(r.cubiertas) + ' cubiertas y ' + fmtInt(r.noCubiertas) + ' no cubiertas (' + fmtPct(pctNo) + ').';
      return '<div class="vol-row">' +
        '<div class="vol-row__pais"><i class="tabla-pais-dot" style="display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:7px;background:' + COLORS[x.pid] + '"></i>' + esc(p.nombre) + '</div>' +
        '<div><div class="vol-row__track" role="img" aria-label="' + esc(aria) + '"><div class="vol-row__bar" style="width:' + widthPct.toFixed(2) + '%">' +
        '<div class="vol-row__seg vol-row__seg--cov" style="width:' + covPct.toFixed(2) + '%"></div>' +
        '<div class="vol-row__seg vol-row__seg--nocov" style="width:' + noPct.toFixed(2) + '%"></div>' +
        '</div></div>' +
        '<div class="vol-row__nums"><span><b>' + fmtInt(r.totalAusencias) + '</b> ausencias</span>' +
        '<span class="' + (r.noCubiertas > 0 ? 'is-bad' : '') + '">' + fmtInt(r.noCubiertas) + ' sin cubrir · ' + fmtPct(pctNo) + '</span></div>' +
        '</div></div>';
    }).join('');

    var desc = (D.control.descuadres || []).filter(function (d) { return d.mes === mes && pids.indexOf(d.pais) !== -1; });
    if (desc.length) {
      $('#volumen-foot').textContent = 'La barra representa la composición cubiertas / no cubiertas. En ' + desc.map(function (d) { return d.paisNombre; }).join(' y ') + ' la fuente tiene un descuadre entre el total y la suma de cubiertas + no cubiertas (ver Notas).';
    } else {
      $('#volumen-foot').textContent = 'La barra compara el volumen de ausencias del mes; el tramo terracota son las ausencias no cubiertas.';
    }
  }

  /* ------------------------------------------------------------------------
     Resumen: KPIs, tira secundaria y alertas
     ------------------------------------------------------------------------ */
  function sparkSeries(campo) {
    return MESES.map(function (m) {
      if (state.pais === 'todos') return aggregateField(m.id, PAIS_IDS, campo).valor;
      var r = rec(m.id, state.pais);
      return r ? r[campo] : null;
    });
  }
  function sparkSvg(vals, color, label) {
    var nums = vals.filter(isNum);
    if (!nums.length) return '';
    var min = Math.min.apply(null, nums), max = Math.max.apply(null, nums);
    var span = max - min || 1;
    var W = 200, H = 40, padY = 5, n = vals.length;
    var X = function (i) { return n === 1 ? W / 2 : (i * W) / (n - 1); };
    var Y = function (v) { return H - padY - ((v - min) / span) * (H - padY * 2); };
    var segs = [], cur = [];
    vals.forEach(function (v, i) {
      if (isNum(v)) cur.push([X(i), Y(v)]);
      else { if (cur.length) segs.push(cur); cur = []; }
    });
    if (cur.length) segs.push(cur);
    var line = '', area = '';
    segs.forEach(function (seg) {
      var pts = seg.map(function (p) { return p[0].toFixed(1) + ' ' + p[1].toFixed(1); }).join(' L ');
      if (seg.length === 1) {
        line += '<path d="M ' + (seg[0][0] - 0.6).toFixed(1) + ' ' + seg[0][1].toFixed(1) + ' L ' + (seg[0][0] + 0.6).toFixed(1) + ' ' + seg[0][1].toFixed(1) + '" fill="none" stroke="' + color + '" stroke-width="2" stroke-linecap="round" vector-effect="non-scaling-stroke"/>';
      } else {
        line += '<path d="M ' + pts + '" fill="none" stroke="' + color + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>';
        area += '<path d="M ' + seg[0][0].toFixed(1) + ' ' + H + ' L ' + pts + ' L ' + seg[seg.length - 1][0].toFixed(1) + ' ' + H + ' Z" fill="' + color + '" opacity=".10"/>';
      }
    });
    return '<div class="kpi__spark"><svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" role="img" aria-label="' + esc(label) + '">' + area + line + '</svg></div>';
  }

  function renderAlertas() {
    var mes = state.mes, mi = MES_BY_ID[mes];
    var pids = selectedPaises();
    var html = [];

    var desc = (D.control.descuadres || []).filter(function (d) { return d.mes === mes && pids.indexOf(d.pais) !== -1; });
    if (desc.length) {
      var txt = desc.map(function (d) {
        return '<strong>' + esc(d.paisNombre) + ':</strong> total ' + fmtInt(d.total) + ' vs. cubiertas + no cubiertas = ' + fmtInt(d.suma) + ' (diferencia ' + fmtSigned(d.diferencia) + ')';
      }).join('; ');
      html.push('<div class="alerta alerta--warn" role="note"><span class="alerta__icon" aria-hidden="true">!</span><div><strong>Descuadre en la fuente · ' + esc(mi.nombre) + ':</strong> ' + txt + '. Los porcentajes se muestran tal como están en el archivo. <a href="#notas">Ver notas</a>.</div></div>');
    }

    var sin = (D.control.sinDato || []).filter(function (s) { return s.mes === mes && pids.indexOf(s.pais) !== -1; });
    if (sin.length) {
      var nombres = sin.map(function (s) { return esc(s.paisNombre); }).join(', ');
      if (state.pais !== 'todos') {
        html.push('<div class="alerta alerta--info" role="note"><span class="alerta__icon" aria-hidden="true">i</span><div><strong>Sin dato de ausencias:</strong> la hoja de ' + esc(mi.nombre.toLowerCase()) + ' no registra ausencias para ' + nombres + ' (celdas vacías en la fuente). Los indicadores de ausencias quedan como «Sin dato»; colaboradores activos, comodines y supervisores sí están disponibles.</div></div>');
      } else {
        var conDato = pids.length - sin.length;
        html.push('<div class="alerta alerta--info" role="note"><span class="alerta__icon" aria-hidden="true">i</span><div><strong>' + nombres + ' no registra ausencias en ' + esc(mi.nombre.toLowerCase()) + ':</strong> las celdas están vacías en la hoja fuente. Los totales de ausencias incluyen solo a los ' + conDato + ' países con dato; colaboradores activos sí suma los cinco países.</div></div>');
      }
    }

    $('#alertas').innerHTML = html.join('');
  }

  function renderKpis() {
    var mes = state.mes;
    var wrap = $('#kpis');
    var faltanNo = paisesConFaltantes(mes, 'noCubiertas');
    var faltanTotal = paisesConFaltantes(mes, 'totalAusencias');
    var noCub = valueFor(mes, 'noCubiertas');
    var total = valueFor(mes, 'totalAusencias');
    var cub = valueFor(mes, 'cubiertas');
    var pctNo = valueFor(mes, 'pctNoCubiertas');
    var pctCub = valueFor(mes, 'pctCubiertas');

    var cards = [
      {
        cls: 'kpi--uncovered', campo: 'noCubiertas', label: 'Ausencias no cubiertas',
        value: noCub, fmt: function (v) { return fmtInt(v); }, color: '#b9513a',
        foot: function () {
          if (noCub == null) return 'Sin dato de ausencias en la fuente para ' + (state.pais === 'todos' ? 'el mes seleccionado' : PAIS_BY_ID[state.pais].nombre) + '.';
          return fmtPct(pctNo) + ' de las ausencias del mes' + faltanTexto(faltanNo) + '.';
        }
      },
      {
        cls: 'kpi--pct', campo: 'pctNoCubiertas', label: '% ausencias no cubiertas',
        value: pctNo, fmt: function (v) { return fmtPct(v); }, color: '#b07a22',
        foot: function () {
          if (pctNo == null) return 'No hay ausencias registradas para calcular el indicador.';
          return 'Sobre ' + fmtInt(noCub) + ' no cubiertas de ' + fmtInt(total) + ' ausencias' + faltanTexto(faltanTotal) + '.';
        }
      },
      {
        cls: 'kpi--coverage', campo: 'pctCubiertas', label: '% ausencias cubiertas',
        value: pctCub, fmt: function (v) { return fmtPct(v); }, color: '#2c8a76',
        foot: function () {
          if (pctCub == null) return 'No hay ausencias registradas para calcular el indicador.';
          return fmtInt(cub) + ' ausencias cubiertas de ' + fmtInt(total) + '.';
        }
      },
      {
        cls: 'kpi--total', campo: 'totalAusencias', label: 'Total de ausencias',
        value: total, fmt: function (v) { return fmtInt(v); }, color: '#16586b',
        foot: function () {
          if (total == null) return 'Sin dato de ausencias en la fuente.';
          return 'Suma de los países con dato' + faltanTexto(faltanTotal) + '.';
        }
      }
    ];

    wrap.innerHTML = cards.map(function (c) {
      var has = isNum(c.value);
      var spark = sparkSvg(sparkSeries(c.campo), c.color, 'Tendencia mensual de ' + c.label.toLowerCase() + ' (' + scopeLabel() + ')');
      return '<article class="kpi ' + c.cls + '" aria-label="' + esc(c.label) + '">' +
        '<div class="kpi__label">' + esc(c.label) + '</div>' +
        '<div class="kpi__value' + (has ? '' : ' is-empty') + '">' + (has ? c.fmt(c.value) : 'Sin dato') + '</div>' +
        deltaBadge(c.campo) +
        spark +
        '<div class="kpi__foot">' + esc(c.foot()) + '</div>' +
        '</article>';
    }).join('');

    // Tira secundaria
    var tira = [];
    var act = valueFor(mes, 'colaboradoresActivos');
    var actSub = 'Plantilla activa reportada';
    if (state.pais !== 'todos') {
      var rr = rec(mes, state.pais);
      if (rr && isNum(rr.activosAdministrativos)) {
        actSub = 'Admin. ' + fmtInt(rr.activosAdministrativos) + ' · Operativos ' + fmtInt(rr.activosOperativos) + ' · Nómina ' + fmtInt(rr.activosNomina);
      } else {
        actSub = 'Sin desglose por tipo en la fuente';
      }
    } else {
      var faltanAct = paisesConFaltantes(mes, 'colaboradoresActivos');
      actSub = 'Suma de los países con dato' + faltanTexto(faltanAct);
    }
    tira.push({ label: 'Colaboradores activos', value: fmtInt(act), sub: actSub });
    var prom = valueFor(mes, 'ausenciasPorColaborador');
    tira.push({ label: 'Ausencias por colaborador', value: fmtDec(prom, 2), sub: 'Total de ausencias ÷ colaboradores activos' });
    tira.push({ label: 'Comodines fijos', value: fmtInt(valueFor(mes, 'comodinesFijos')), sub: 'Personal de reemplazo fijo' });
    tira.push({ label: 'Supervisores', value: fmtInt(valueFor(mes, 'supervisores')), sub: 'Número de supervisores' });
    if (state.pais !== 'todos') {
      var rp = rec(mes, state.pais);
      var per = rp && rp.personalCoberturas ? rp.personalCoberturas : 'Sin dato';
      tira.push({ label: 'Personal en coberturas', value: per, sub: 'Equipo que atiende las coberturas', text: true });
    }
    $('#tira').innerHTML = tira.map(function (t) {
      return '<div class="tira__item"><div class="tira__label">' + esc(t.label) + '</div>' +
        '<div class="tira__value' + (t.text ? ' tira__value--text' : '') + '">' + esc(t.value) + '</div>' +
        '<div class="tira__sub">' + esc(t.sub) + '</div></div>';
    }).join('');
  }

  /* ------------------------------------------------------------------------
     Tarjetas por país
     ------------------------------------------------------------------------ */
  function estadoPais(r) {
    if (!r || !isNum(r.noCubiertas) || !isNum(r.totalAusencias)) return { label: 'Sin dato', cls: 'pill--muted' };
    var p = isNum(r.pctNoCubiertas) ? r.pctNoCubiertas : (r.totalAusencias > 0 ? r.noCubiertas / r.totalAusencias : 0);
    if (r.noCubiertas === 0) return { label: 'Cobertura total', cls: 'pill--good' };
    if (p >= 0.2) return { label: 'Atención', cls: 'pill--bad' };
    if (p >= 0.1) return { label: 'Seguimiento', cls: 'pill--warn' };
    return { label: 'Bajo', cls: 'pill--good' };
  }

  function renderPaises() {
    var mes = state.mes, mi = MES_BY_ID[mes];
    var pids = selectedPaises();
    var pm = prevMes(mes);
    $('#t-paises').textContent = 'Comportamiento por país · ' + mi.nombre.toLowerCase();
    hideTip();

    // Para el badge de variación por país usamos una versión con el país como ámbito
    var html = pids.map(function (pid) {
      var p = PAIS_BY_ID[pid];
      var r = rec(mes, pid);
      var ok = r && isNum(r.noCubiertas) && isNum(r.totalAusencias);
      var pct = ok ? (isNum(r.pctNoCubiertas) ? r.pctNoCubiertas : (r.totalAusencias > 0 ? r.noCubiertas / r.totalAusencias : null)) : null;
      var pctC = ok ? (isNum(r.pctCubiertas) ? r.pctCubiertas : (r.totalAusencias > 0 ? r.cubiertas / r.totalAusencias : null)) : null;
      var estado = estadoPais(r);
      var tag = state.pais === 'todos' ? 'button' : 'article';
      var attrs = state.pais === 'todos'
        ? ' type="button" data-pais="' + pid + '" aria-label="Filtrar el tablero por ' + esc(p.nombre) + '"'
        : '';
      var cls = 'pais-card' + (state.pais === pid ? ' is-single' : '');
      var out = [];

      // Variación vs mes anterior (si ambos meses tienen dato)
      var deltaHtml = '';
      if (pm) {
        var rp = rec(pm, pid);
        if (ok && rp && isNum(rp.noCubiertas)) {
          var diff = r.noCubiertas - rp.noCubiertas;
          var tone = diff === 0 ? 'neutral' : (diff < 0 ? 'good' : 'bad');
          var prevAb = MES_BY_ID[pm].abrev.toLowerCase();
          var arrow = diff === 0 ? '' : (diff > 0 ? '▲ ' : '▼ ');
          deltaHtml = '<span class="pais-card__delta is-' + tone + '" title="Variación de ausencias no cubiertas frente a ' + esc(MES_BY_ID[pm].nombre.toLowerCase()) + '">' +
            (diff === 0 ? 'Sin cambio vs. ' + prevAb : arrow + fmtInt(Math.abs(diff)) + ' vs. ' + prevAb) + '</span>';
        } else {
          deltaHtml = '<span class="pais-card__delta" title="Sin dato comparable en el mes anterior">Sin comparativo</span>';
        }
      }

      out.push('<' + tag + ' class="' + cls + '" style="--pais-color:' + COLORS[pid] + '"' + attrs + '>');
      out.push('<div class="pais-card__top"><span class="pais-card__name"><i aria-hidden="true"></i>' + esc(p.nombre) + '</span><span class="pill ' + estado.cls + '">' + estado.label + '</span></div>');

      if (ok) {
        out.push('<div class="pais-card__big"><span class="pais-card__pct' + (estado.cls === 'pill--bad' ? ' is-bad' : '') + '">' + fmtPct(pct) + '</span>' +
          '<span class="pais-card__of">no cubiertas · ' + fmtInt(r.noCubiertas) + ' de ' + fmtInt(r.totalAusencias) + '</span></div>');
        out.push('<div class="pais-card__meter" aria-hidden="true"><i style="width:' + Math.max(0, Math.min(100, (pct || 0) * 100)).toFixed(1) + '%"></i></div>');
      } else {
        out.push('<div class="pais-card__big"><span class="pais-card__pct is-empty">Sin dato</span></div>');
        out.push('<p class="pais-card__of">La hoja de ' + esc(mi.nombre.toLowerCase()) + ' no registra ausencias para ' + esc(p.nombre) + '.</p>');
      }

      out.push('<div class="pais-card__rows">');
      out.push('<div class="pais-card__row"><span>Cubiertas</span><b>' + (ok ? fmtInt(r.cubiertas) + ' (' + fmtPct(pctC) + ')' : '—') + '</b></div>');
      out.push('<div class="pais-card__row"><span>Colaboradores activos</span><b>' + (r && isNum(r.colaboradoresActivos) ? fmtInt(r.colaboradoresActivos) : '—') + '</b></div>');
      out.push('<div class="pais-card__row"><span>Ausencias / colab.</span><b>' + (r && isNum(r.ausenciasPorColaborador) ? fmtDec(r.ausenciasPorColaborador, 2) : '—') + '</b></div>');
      out.push('<div class="pais-card__row"><span>Superv. · comodines</span><b>' + (r && isNum(r.supervisores) ? fmtInt(r.supervisores) : '—') + ' · ' + (r && isNum(r.comodinesFijos) ? fmtInt(r.comodinesFijos) : '—') + '</b></div>');
      out.push('</div>');

      if (r && r.personalCoberturas) {
        out.push('<p class="pais-card__personal"><strong>Personal en coberturas:</strong> ' + esc(r.personalCoberturas) + '</p>');
      }
      if (r && r.notas) {
        out.push('<p class="pais-card__notas"><strong>Contexto reportado:</strong> ' + esc(r.notas) + '</p>');
      }
      out.push('<div class="pais-card__foot">' + deltaHtml + (state.pais === 'todos' ? '<span class="pais-card__hint">Clic para filtrar</span>' : '') + '</div>');
      out.push('</' + tag + '>');
      return out.join('');
    });
    var grid = $('#paises-grid');
    grid.innerHTML = html.join('');
    grid.classList.toggle('is-single', pids.length === 1);
  }

  /* ------------------------------------------------------------------------
     Comparativos bimestrales
     ------------------------------------------------------------------------ */
  function renderComparativos() {
    var wrap = $('#comparativos-grid');
    var html = (D.comparativos || []).map(function (comp, idx) {
      var mA = MES_BY_ID[comp.mesA], mB = MES_BY_ID[comp.mesB];
      var current = state.mes === comp.mesA || state.mes === comp.mesB;
      var titulo = (mA ? mA.nombre : comp.mesA) + ' vs ' + (mB ? mB.nombre : comp.mesB) + ' 2026';
      var kicker = 'Bimestre ' + (idx + 1) + ' · ' + (mA ? mA.abrev : '') + '–' + (mB ? mB.abrev : '');
      var rows = (comp.resumen || []).map(function (row) {
        var p = PAIS_BY_ID[row.pais];
        if (!p) return '';
        var dim = state.pais !== 'todos' && state.pais !== row.pais;
        var varNum = isNum(row.variacion) ? row.variacion : null;
        var varCls = varNum == null ? 'neutral' : (varNum < 0 ? 'good' : (varNum > 0 ? 'bad' : 'neutral'));
        var varTxt = isNum(row.variacion) ? fmtSigned(row.variacion) : esc(row.variacion);
        return '<div class="comp-row' + (dim ? ' is-dim' : '') + '">' +
          '<div class="comp-row__line">' +
          '<span class="comp-row__pais" style="--pais-color:' + COLORS[row.pais] + '"><i aria-hidden="true"></i>' + esc(p.nombre) + '</span>' +
          '<span class="comp-row__nums"><b>' + fmtInt(row.antes) + '</b><span class="arrow" aria-hidden="true">→</span><b>' + fmtInt(row.despues) + '</b>' +
          '<span class="var var--' + varCls + '" title="Variación de ausencias no cubiertas">' + varTxt + '</span></span>' +
          '</div>' +
          (row.observacion ? '<p class="comp-row__obs">' + esc(row.observacion) + '</p>' : '') +
          '</div>';
      }).join('');

      // Contexto reportado en los meses del bimestre
      var notas = [];
      [comp.mesA, comp.mesB].forEach(function (mid) {
        if (!mid || !D.mensual[mid]) return;
        PAIS_IDS.forEach(function (pid) {
          var rr = D.mensual[mid][pid];
          if (rr && rr.notas) notas.push({ mes: mid, pais: pid, texto: rr.notas });
        });
      });
      var contexto = '';
      if (notas.length) {
        contexto = '<div class="comp-context"><h4>Contexto reportado en la fuente</h4><ul>' +
          notas.map(function (n) {
            var mn = MES_BY_ID[n.mes].nombre;
            return '<li><b>' + esc(mn) + ' · ' + esc(PAIS_BY_ID[n.pais].nombre) + ':</b> ' + esc(n.texto) + '</li>';
          }).join('') + '</ul></div>';
      }

      return '<article class="card comp-card' + (current ? ' is-current' : '') + '" aria-label="' + esc(titulo) + '">' +
        '<div class="comp-card__head"><div class="comp-card__kicker"><span>' + esc(kicker) + '</span>' +
        (current ? '<span class="comp-card__badge">Mes seleccionado</span>' : '') + '</div>' +
        '<h3>' + esc(titulo) + '</h3></div>' +
        '<div class="comp-card__cols"><span>País</span><span>No cubiertas · variación</span></div>' +
        '<div class="comp-rows">' + rows + '</div>' + contexto +
        '</article>';
    }).join('');
    wrap.innerHTML = html || '<div class="card chart-empty">Sin comparativos en la fuente.</div>';
  }

  /* ------------------------------------------------------------------------
     Tabla de datos (pivot por indicador)
     ------------------------------------------------------------------------ */
  function renderTabla() {
    var seg = $('#seg-metrica');
    if (!seg.dataset.ready) {
      seg.innerHTML = METRICAS_ORDEN.map(function (k) {
        return '<button type="button" data-metrica="' + k + '" aria-pressed="false">' + esc(METRICAS[k].label) + '</button>';
      }).join('');
      $$('button', seg).forEach(function (b) {
        b.addEventListener('click', function () {
          state.metrica = b.dataset.metrica;
          renderTabla();
          updateUrl();
        });
      });
      seg.dataset.ready = '1';
    }
    $$('button', seg).forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.dataset.metrica === state.metrica));
    });

    var campo = state.metrica;
    var def = METRICAS[campo];
    var pids = selectedPaises();
    var faltan = paisesConFaltantes(state.mes, campo);
    $('#tabla-hint').textContent = def.help + ' Celdas con «—» = sin dato en la fuente.';

    var rowsMeta = pids.map(function (pid) { return { pid: pid, nombre: PAIS_BY_ID[pid].nombre, total: false }; });
    if (pids.length > 1) rowsMeta.push({ pid: '__region', nombre: 'Total región', total: true });

    var values = {};
    rowsMeta.forEach(function (row) {
      values[row.pid] = MESES.map(function (m) {
        if (row.total) return aggregateField(m.id, PAIS_IDS, campo).valor;
        var r = rec(m.id, row.pid);
        if (!r) return null;
        if (campo === 'pctNoCubiertas' && !isNum(r.pctNoCubiertas) && isNum(r.noCubiertas) && isNum(r.totalAusencias) && r.totalAusencias > 0) return r.noCubiertas / r.totalAusencias;
        if (campo === 'pctCubiertas' && !isNum(r.pctCubiertas) && isNum(r.cubiertas) && isNum(r.totalAusencias) && r.totalAusencias > 0) return r.cubiertas / r.totalAusencias;
        return isNum(r[campo]) ? r[campo] : null;
      });
    });

    // Escala para mapa de calor
    var heatMax = 0, heatMin = Infinity;
    if (def.heat) {
      rowsMeta.forEach(function (row) {
        values[row.pid].forEach(function (v) {
          if (isNum(v)) { if (v > heatMax) heatMax = v; if (v < heatMin) heatMin = v; }
        });
      });
      if (!isFinite(heatMin)) heatMin = 0;
    }
    var heatBg = function (v) {
      if (!def.heat || !isNum(v)) return '';
      var alpha;
      if (def.heat === 'bad') alpha = 0.30 * (v / (heatMax || 1));
      else alpha = 0.06 + 0.28 * ((v - heatMin) / ((heatMax - heatMin) || 1));
      var rgb = def.heat === 'bad' ? '200,90,64' : '44,138,118';
      return 'background-color:rgba(' + rgb + ',' + alpha.toFixed(3) + ');';
    };

    var th = MESES.map(function (m) {
      return '<th scope="col" class="' + (m.id === state.mes ? 'is-sel' : '') + '">' + esc(m.abrev) + '</th>';
    }).join('');
    var body = rowsMeta.map(function (row) {
      var tds = MESES.map(function (m, i) {
        var v = values[row.pid][i];
        var classes = [];
        if (m.id === state.mes) classes.push('is-sel');
        if (!isNum(v)) classes.push('is-null');
        var title = row.nombre + ' · ' + m.nombre + ' 2026 · ' + def.label + ': ' + fmtMetric(campo, v) + (isNum(v) ? '' : ' (sin dato en la fuente)');
        return '<td class="' + classes.join(' ') + '" style="' + heatBg(v) + '" title="' + esc(title) + '">' + fmtMetric(campo, v) + '</td>';
      }).join('');
      var nombreCelda = row.total
        ? '<th scope="row">' + esc(row.nombre) + '</th>'
        : '<th scope="row"><span class="tabla-pais" style="--pais-color:' + COLORS[row.pid] + '"><i aria-hidden="true"></i>' + esc(row.nombre) + '</span></th>';
      return '<tr' + (row.total ? ' class="fila-total"' : '') + '>' + nombreCelda + tds + '</tr>';
    }).join('');

    var caption = 'Tabla de ' + def.label + ' por país y mes, marzo a octubre de 2026. ' + (faltan.length ? 'Sin dato en ' + faltan.map(function (p) { return PAIS_BY_ID[p].nombre; }).join(', ') + ' para el mes seleccionado.' : '');
    var foot = 'Los meses se leen en columnas; la columna de ' + MES_BY_ID[state.mes].nombre.toLowerCase() + ' está resaltada. ';
    if (def.tipo === 'pct') foot += 'Los porcentajes se muestran con dos decimales tal como en la fuente. ';
    if (pids.length > 1) foot += '«Total región» suma los países con dato; en indicadores porcentuales se calcula sobre la suma de ausencias, no como promedio de porcentajes. ';
    if (faltan.length) foot += 'Sin dato en la selección para ' + MES_BY_ID[state.mes].nombre.toLowerCase() + ': ' + faltan.map(function (p) { return PAIS_BY_ID[p].nombre; }).join(', ') + '.';
    $('#tabla-contenedor').innerHTML = '<table class="tabla-datos"><caption class="sr-only">' + esc(caption) + '</caption><thead><tr><th scope="col">País</th>' + th + '</tr></thead><tbody>' + body + '</tbody></table>' +
      '<p class="tabla-foot">' + esc(foot.trim()) + '</p>';
  }

  function downloadCsv() {
    var campo = state.metrica;
    var def = METRICAS[campo];
    var pids = selectedPaises();
    var rows = pids.map(function (pid) { return { pid: pid, nombre: PAIS_BY_ID[pid].nombre, total: false }; });
    if (pids.length > 1) rows.push({ pid: '__region', nombre: 'Total región', total: true });
    var lines = [];
    lines.push(['País'].concat(MESES.map(function (m) { return m.nombre + ' 2026'; })).join(';'));
    rows.forEach(function (row) {
      var cells = [row.nombre];
      MESES.forEach(function (m) {
        var v;
        if (row.total) v = aggregateField(m.id, PAIS_IDS, campo).valor;
        else {
          var r = rec(m.id, row.pid);
          if (!r) v = null;
          else if (campo === 'pctNoCubiertas' && !isNum(r.pctNoCubiertas) && isNum(r.noCubiertas) && isNum(r.totalAusencias) && r.totalAusencias > 0) v = r.noCubiertas / r.totalAusencias;
          else if (campo === 'pctCubiertas' && !isNum(r.pctCubiertas) && isNum(r.cubiertas) && isNum(r.totalAusencias) && r.totalAusencias > 0) v = r.cubiertas / r.totalAusencias;
          else v = isNum(r[campo]) ? r[campo] : null;
        }
        if (isNum(v)) {
          if (def.tipo === 'pct') cells.push((v * 100).toFixed(2).replace('.', ',') + '%');
          else if (def.tipo === 'dec') cells.push(v.toFixed(2).replace('.', ','));
          else cells.push(String(Math.round(v)));
        } else cells.push('');
      });
      lines.push(cells.join(';'));
    });
    var csv = '\uFEFF' + lines.join('\r\n') + '\r\n';
    var blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'ausencias-no-cubiertas_' + campo + '_' + state.pais + '_2026.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
  }

  /* ------------------------------------------------------------------------
     Notas, criterios y metadatos
     ------------------------------------------------------------------------ */
  function renderNotas() {
    var ctrl = D.control || {};
    var items = [];
    var desc = ctrl.descuadres || [];
    desc.forEach(function (d) {
      var p1 = 'Total de ausencias: <b>' + fmtInt(d.total) + '</b>; cubiertas (<b>' + fmtInt(d.cubiertas) + '</b>) + no cubiertas (<b>' + fmtInt(d.noCubiertas) + '</b>) = <b>' + fmtInt(d.suma) + '</b>. Diferencia: <b>' + fmtSigned(d.diferencia) + '</b> (' + fmtInt(d.suma) + ' − ' + fmtInt(d.total) + ').';
      var p2 = 'Porcentajes en la fuente: ' + fmtPct(d.pctCubiertas) + ' cubiertas y ' + fmtPct(d.pctNoCubiertas) + ' no cubiertas; suman ' + fmtPct(d.sumaPct) + '.';
      var p3 = 'El tablero conserva las cifras tal como están en el archivo: no se recalcula ni se ajusta el total.';
      items.push('<div class="nota-item"><h4>' + esc(d.mesNombre) + ' · ' + esc(d.paisNombre) + ' <span class="nota-tag nota-tag--bad">Descuadre en la fuente</span></h4>' +
        '<p>' + p1 + '</p><p>' + p2 + '</p><p>' + p3 + '</p></div>');
    });
    (ctrl.sinDato || []).forEach(function (s) {
      var texto = s.mes === 'octubre' && s.pais === 'GT'
        ? 'Las celdas de ausencias cubiertas y no cubiertas están vacías en la hoja de octubre (el total calculado muestra 0 y los porcentajes, #¡DIV/0!). Se muestra «Sin dato» y Guatemala se excluye de los totales de ausencias del mes; sus colaboradores activos (2,639), comodines y supervisores sí se contabilizan.'
        : s.detalle + ' Se muestra «Sin dato» y el país se excluye de los totales de ausencias del mes.';
      items.push('<div class="nota-item"><h4>' + esc(s.mesNombre) + ' · ' + esc(s.paisNombre) + ' <span class="nota-tag">Sin dato</span></h4><p>' + esc(texto) + '</p></div>');
    });
    var etq = ctrl.etiquetasCorregidas || [];
    if (etq.length) {
      var lis = etq.map(function (e) {
        return 'Hoja «' + esc(e.hoja) + '», celda ' + esc(e.celda) + ': la fuente dice «' + esc(e.etiquetaFuente) + '». ' + esc(e.tratamiento);
      }).join('<br>');
      items.push('<div class="nota-item"><h4>Etiquetas de mes desactualizadas <span class="nota-tag nota-tag--info">Normalizado</span></h4><p>' + lis + '</p></div>');
    }
    var df = ctrl.desgloseFaltante || [];
    if (df.length) {
      var nombres = df.map(function (id) { return (MES_BY_ID[id] || {}).nombre || id; }).join(' y ');
      items.push('<div class="nota-item"><h4>Desglose de colaboradores incompleto <span class="nota-tag nota-tag--info">No disponible</span></h4><p>Las hojas de ' + esc(nombres.toLowerCase()) + ' no traen la apertura de colaboradores administrativos, operativos y administración de nómina; solo el total de colaboradores activos. El tablero muestra el total y no inventa la apertura.</p></div>');
    }
    if (!items.length) items.push('<div class="nota-item"><p>Sin observaciones de calidad registradas.</p></div>');
    $('#notas-calidad').innerHTML = '<div class="notas-lista">' + items.join('') + '</div>';

    var criterios = [
      '<b>% de ausencias cubiertas</b> = ausencias cubiertas ÷ total de ausencias del país y mes.',
      '<b>% de ausencias no cubiertas</b> = ausencias no cubiertas ÷ total de ausencias. En abril, El Salvador y Guatemala no suman 100% porque la fuente tiene un descuadre; se muestran los porcentajes del archivo.',
      '<b>Total región</b> = suma de los países con dato. Los porcentajes regionales se calculan sobre la suma de ausencias (no es el promedio de los porcentajes).',
      '<b>Comparación mensual</b>: solo se usan los países con dato en ambos meses. En octubre, Guatemala queda fuera de los comparativos de ausencias.',
      '<b>«Sin dato»</b> significa celda vacía o con error en el archivo fuente; no se imputa ni se asume cero.',
      '<b>Clasificación visual</b> por % de ausencias no cubiertas: Atención ≥ 20%, Seguimiento 10–20%, Bajo < 10% (con al menos una ausencia) y Cobertura total = 0%. Es una ayuda de lectura del tablero, no un criterio del archivo fuente.'
    ];
    var fuente = '<div class="fuente-box"><b>Fuente:</b> «' + esc(D.meta.fuente) + '», última modificación ' + esc(fmtFecha(D.meta.fuenteActualizada)) + '. ' +
      'Huella del archivo (SHA-256): <code>' + esc(D.meta.fuenteSha256) + '…</code>.<br>' +
      'Sitio estático generado con <code>tools/extract-data.ps1</code> y publicado con GitHub Pages. Para actualizar los datos, reemplaza el Excel y ejecuta <code>tools/publicar.ps1</code>.</div>';
    $('#notas-criterios').innerHTML = '<ul class="lista-criterios">' + criterios.map(function (c) { return '<li>' + c + '</li>'; }).join('') + '</ul>' + fuente;
  }

  function initFijos() {
    document.title = 'Ausencias no cubiertas · ' + scopeLabel() + ' 2026 | Grupo Rolsa';
    var fecha = fmtFecha(D.meta.fuenteActualizada);
    var el;
    if ((el = $('#meta-actualizado'))) el.textContent = fecha;
    if ((el = $('#footer-actualizado'))) el.textContent = fecha;
    if ((el = $('#footer-credito'))) el.textContent = 'Elaborado por ' + D.meta.elaboradoPor + '. ' + D.meta.organizacion + '.';
    var dl = D.meta.descarga || 'descargas/reporte-ausencias-no-cubiertas-region.xlsx';
    if ((el = $('#btn-descargar'))) el.setAttribute('href', dl);
    if ((el = $('#link-excel'))) el.setAttribute('href', dl);
  }

  function initEventos() {
    var el;
    if ((el = $('#btn-imprimir'))) el.addEventListener('click', function () { window.print(); });
    if ((el = $('#btn-csv'))) el.addEventListener('click', downloadCsv);
    if ((el = $('#paises-grid'))) el.addEventListener('click', function (ev) {
      var card = ev.target.closest ? ev.target.closest('button[data-pais]') : null;
      if (!card) return;
      setPais(card.dataset.pais);
      var destino = document.getElementById('resumen');
      if (destino) destino.scrollIntoView({ behavior: REDUCED_MOTION ? 'auto' : 'smooth', block: 'start' });
    });
    $$('#seg-tendencia button').forEach(function (b) {
      b.addEventListener('click', function () {
        state.trendMetric = b.dataset.metrica;
        renderTendencia();
        updateUrl();
      });
    });
  }

  /* ------------------------------------------------------------------------
     Filtros y render general
     ------------------------------------------------------------------------ */
  function renderChips() {
    var cm = $('#chips-mes');
    cm.innerHTML = MESES.map(function (m) {
      return '<button type="button" class="chip" data-mes="' + m.id + '" aria-pressed="' + (m.id === state.mes) + '">' + esc(m.nombre) + '</button>';
    }).join('');
    $$('button', cm).forEach(function (b) {
      b.addEventListener('click', function () { setMes(b.dataset.mes); });
    });

    var cp = $('#chips-pais');
    var opts = [{ id: 'todos', nombre: 'Todos' }].concat(PAISES);
    cp.innerHTML = opts.map(function (p) {
      var dot = p.id === 'todos' ? '' : '<span class="chip__dot" style="--dot:' + COLORS[p.id] + '" aria-hidden="true"></span>';
      return '<button type="button" class="chip" data-pais="' + p.id + '" aria-pressed="' + (p.id === state.pais) + '">' + dot + esc(p.nombre) + '</button>';
    }).join('');
    $$('button', cp).forEach(function (b) {
      b.addEventListener('click', function () { setPais(b.dataset.pais); });
    });
  }

  function renderAll() {
    hideTip();
    renderChips();
    var mi = MES_BY_ID[state.mes];
    $('#resumen-kicker').textContent = mi.nombre + ' 2026 · ' + scopeLabel();
    $('#resumen-nota').textContent = state.pais === 'todos'
      ? 'Indicadores agregados de los países con dato en el mes seleccionado.'
      : 'Detalle de ' + PAIS_BY_ID[state.pais].nombre + ' para el mes seleccionado.';
    renderAlertas();
    renderKpis();
    renderTendencia();
    renderVolumen();
    renderPaises();
    renderComparativos();
    renderTabla();
    initFijos();
    updateUrl();
  }

  function setMes(mes) {
    if (!MES_BY_ID[mes] || state.mes === mes) return;
    state.mes = mes;
    renderAll();
  }
  function setPais(pais) {
    if (pais !== 'todos' && !PAIS_BY_ID[pais]) return;
    if (state.pais === pais) return;
    state.pais = pais;
    renderAll();
  }

  /* ------------------------------------------------------------------------
     Inicio
     ------------------------------------------------------------------------ */
  renderNotas();
  initEventos();
  renderAll();
})();
