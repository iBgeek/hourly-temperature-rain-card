const CARD_TAG = 'hourly-temperature-rain-card';
const EDITOR_TAG = 'hourly-temperature-rain-card-editor';
const DEFAULT_TITLE = '24-Hour Temperature & Rain';
const HOUR_CHOICES = [12, 24, 36, 48];
const DENSITIES = ['compact', 'standard', 'comfortable'];
const TIME_FORMATS = ['auto', '12h', '24h'];
const HEADER_LAYOUTS = ['stacked', 'inline'];
const LEGEND_POSITIONS = ['bottom', 'top'];
const TOGGLE_KEYS = [
  'show_header',
  'show_title_icon',
  'show_summary',
  'show_pill_now',
  'show_pill_high',
  'show_pill_low',
  'show_pill_range',
  'show_pill_peak_rain',
  'show_pill_rain_total',
  'show_rain_bars',
  'show_rain_labels',
  'show_temp_labels',
  'show_legend',
];
const FORECAST_CACHE_MS = 10 * 60 * 1000;
const FORECAST_RETRY_MS = 60 * 1000;
const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif';

const DROP_SVG = '<svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor" aria-hidden="true"><path d="M12 2.2S5.5 9.6 5.5 14.2a6.5 6.5 0 0 0 13 0C18.5 9.6 12 2.2 12 2.2z"/></svg>';
const CHART_SVG = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 15c3 0 3.5-7 6.5-7s3 5 5.5 5 3.5-6 6-6"/><path d="M3 20h18" stroke-opacity="0.55"/></svg>';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function toNumber(value) {
  if (value === null || value === undefined || typeof value === 'boolean') return null;
  const text = String(value).trim();
  if (!text || text === 'unavailable' || text === 'unknown' || text === 'none') return null;
  const num = Number(text);
  return Number.isFinite(num) ? num : null;
}

function normalizeConfig(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const hoursNum = Number(src.hours);
  const out = {
    ...src,
    type: src.type || 'custom:' + CARD_TAG,
    title: src.title !== undefined && src.title !== null ? String(src.title) : DEFAULT_TITLE,
    weather_entity: typeof src.weather_entity === 'string' ? src.weather_entity.trim() : '',
    temperature_entity: typeof src.temperature_entity === 'string' ? src.temperature_entity.trim() : '',
    hours: HOUR_CHOICES.includes(hoursNum) ? hoursNum : 24,
    density: DENSITIES.includes(src.density) ? src.density : 'standard',
    time_format: TIME_FORMATS.includes(src.time_format) ? src.time_format : 'auto',
    header_layout: HEADER_LAYOUTS.includes(src.header_layout) ? src.header_layout : 'stacked',
    legend_position: LEGEND_POSITIONS.includes(src.legend_position) ? src.legend_position : 'bottom',
  };
  TOGGLE_KEYS.forEach((key) => {
    if (key === 'show_pill_range') out[key] = src[key] === true;
    else out[key] = src[key] !== false;
  });
  return out;
}

function isInsidePicker(el) {
  let node = el;
  let guard = 0;
  while (node && guard < 60) {
    guard += 1;
    const name = String(node.localName || '').toLowerCase();
    if (name === 'hui-card-picker' || name === 'hui-card-preview' || name === 'hui-dialog-create-card') return true;
    if (node.parentNode) node = node.parentNode;
    else if (node.host) node = node.host;
    else break;
    if (node && node.nodeType === 11 && node.host) node = node.host;
  }
  return false;
}

function tempUnitKind(unit) {
  const u = String(unit || '').replace(/\s+/g, '').toUpperCase();
  if (u.includes('C') && !u.includes('F')) return 'C';
  if (u.includes('F')) return 'F';
  if (u.includes('K')) return 'K';
  return '';
}

function convertTemp(value, from, to) {
  if (value === null) return null;
  if (!from || !to || from === to) return value;
  let c = value;
  if (from === 'F') c = (value - 32) * 5 / 9;
  else if (from === 'K') c = value - 273.15;
  if (to === 'F') return c * 9 / 5 + 32;
  if (to === 'K') return c + 273.15;
  return c;
}

function precipKind(unit) {
  const u = String(unit || '').toLowerCase().replace(/\s+/g, '');
  if (u.startsWith('mm') || u.includes('millimet')) return 'mm';
  if (u.startsWith('cm')) return 'cm';
  return 'in';
}

function formatAmount(value, kind) {
  if (value === null || value === undefined) return '—';
  if (kind === 'mm') return value.toFixed(1) + ' mm';
  if (kind === 'cm') return value.toFixed(2) + ' cm';
  return value.toFixed(2) + '"';
}

function niceStep(range, target) {
  const raw = Math.max(range, 0.0001) / Math.max(1, target);
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const candidates = [1, 2, 2.5, 5, 10];
  for (const c of candidates) {
    if (c * pow >= raw - 1e-9) return c * pow;
  }
  return 10 * pow;
}

function buildDemoForecast(count) {
  const start = new Date();
  start.setMinutes(0, 0, 0);
  start.setHours(start.getHours() + 1);
  const temps = [52, 51, 50, 49, 48, 47, 47, 46, 46, 47, 49, 52, 55, 57, 59, 60, 60, 59, 57, 55, 54, 53, 52, 51];
  const pops = [0, 0, 0, 0, 5, 10, 15, 20, 30, 45, 60, 70, 65, 55, 40, 30, 20, 15, 10, 5, 0, 0, 0, 0];
  const rains = [0, 0, 0, 0, 0, 0, 0, 0.01, 0.03, 0.06, 0.11, 0.14, 0.09, 0.05, 0.02, 0.01, 0, 0, 0, 0, 0, 0, 0, 0];
  const out = [];
  for (let i = 0; i < count; i += 1) {
    const k = i % 24;
    const dayShift = Math.floor(i / 24);
    const pop = clamp(pops[k] - dayShift * 15, 0, 100);
    const rain = pop > 0 ? Math.max(0, rains[k] - dayShift * 0.02) : 0;
    out.push({
      datetime: new Date(start.getTime() + i * 3600000).toISOString(),
      temperature: temps[k] + (dayShift ? 1 : 0),
      precipitation_probability: pop,
      precipitation: Math.round(rain * 100) / 100,
      condition: pop >= 40 ? 'rainy' : pop > 0 ? 'cloudy' : 'partlycloudy',
    });
  }
  return out;
}

function autoDetectEntities(hass) {
  if (!hass || !hass.states) return {};
  const states = Object.values(hass.states);
  const patch = {};
  const weathers = states.filter((s) => String(s.entity_id || '').startsWith('weather.'));
  if (weathers.length) {
    const score = (s) => {
      const a = s.attributes || {};
      let v = 0;
      if (s.state === 'unavailable' || s.state === 'unknown') v += 4;
      if (Array.isArray(a.forecast) && a.forecast.length) v -= 1;
      const feats = Number(a.supported_features);
      if (Number.isFinite(feats) && (feats & 2)) v -= 1;
      return v;
    };
    const sorted = weathers.slice().sort((a, b) => score(a) - score(b) || a.entity_id.length - b.entity_id.length);
    patch.weather_entity = sorted[0].entity_id;
  }
  const sensors = states.filter((s) => String(s.entity_id || '').startsWith('sensor.') && s.state !== 'unavailable' && s.state !== 'unknown');
  const dc = (s) => String(s.attributes?.device_class || '').toLowerCase();
  const text = (s) => (s.entity_id + ' ' + String(s.attributes?.friendly_name || '')).toLowerCase().replace(/[_-]+/g, ' ');
  const isTemp = (s) => dc(s) === 'temperature' && toNumber(s.state) !== null;
  const excluded = /feel|apparent|dew|wet bulb|heat index|wind chill|indoor|inside|battery|cpu|gpu|disk|water|soil|year|record|swing|high|low|max|min|average|forecast/;
  const candidates = [
    (s) => isTemp(s) && /weather|outside|outdoor|exterior/.test(text(s)) && !excluded.test(text(s)),
    (s) => isTemp(s) && /temperature/.test(text(s)) && !excluded.test(text(s)) && !/living|bed|kitchen|bath|office|garage|hall/.test(text(s)),
  ];
  for (const fn of candidates) {
    const hits = sensors.filter(fn).sort((a, b) => a.entity_id.length - b.entity_id.length);
    if (hits.length) {
      patch.temperature_entity = hits[0].entity_id;
      break;
    }
  }
  return patch;
}

let measureCtx = null;
function textWidth(text, font) {
  try {
    if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
    if (measureCtx) {
      measureCtx.font = font;
      return measureCtx.measureText(text).width;
    }
  } catch (_) {}
  return String(text).length * 7;
}

function smoothPath(pts) {
  const n = pts.length;
  if (!n) return '';
  if (n === 1) return 'M' + pts[0][0].toFixed(1) + ',' + pts[0][1].toFixed(1);
  const dx = [];
  const slope = [];
  for (let i = 0; i < n - 1; i += 1) {
    dx.push(pts[i + 1][0] - pts[i][0]);
    slope.push(dx[i] !== 0 ? (pts[i + 1][1] - pts[i][1]) / dx[i] : 0);
  }
  const t = new Array(n);
  t[0] = slope[0];
  t[n - 1] = slope[n - 2];
  for (let i = 1; i < n - 1; i += 1) {
    t[i] = slope[i - 1] * slope[i] <= 0 ? 0 : (slope[i - 1] + slope[i]) / 2;
  }
  for (let i = 0; i < n - 1; i += 1) {
    if (slope[i] === 0) {
      t[i] = 0;
      t[i + 1] = 0;
      continue;
    }
    const a = t[i] / slope[i];
    const b = t[i + 1] / slope[i];
    const s = a * a + b * b;
    if (s > 9) {
      const tau = 3 / Math.sqrt(s);
      t[i] = tau * a * slope[i];
      t[i + 1] = tau * b * slope[i];
    }
  }
  let d = 'M' + pts[0][0].toFixed(1) + ',' + pts[0][1].toFixed(1);
  for (let i = 0; i < n - 1; i += 1) {
    const c1x = pts[i][0] + dx[i] / 3;
    const c1y = pts[i][1] + (t[i] * dx[i]) / 3;
    const c2x = pts[i + 1][0] - dx[i] / 3;
    const c2y = pts[i + 1][1] - (t[i + 1] * dx[i]) / 3;
    d += ' C' + c1x.toFixed(1) + ',' + c1y.toFixed(1) + ' ' + c2x.toFixed(1) + ',' + c2y.toFixed(1) + ' ' + pts[i + 1][0].toFixed(1) + ',' + pts[i + 1][1].toFixed(1);
  }
  return d;
}

function overlaps(a, b, gap) {
  const g = gap || 0;
  return a.x1 < b.x2 + g && a.x2 > b.x1 - g && a.y1 < b.y2 + g && a.y2 > b.y1 - g;
}

class HourlyTemperatureRainCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this._config = normalizeConfig({});
    this._hass = null;
    this._rendered = false;
    this._forecast = [];
    this._forecastFor = '';
    this._lastFetch = 0;
    this._lastAttemptFor = '';
    this._lastAttemptAt = 0;
    this._fetching = false;
    this._fetchFailed = false;
    this._subscribedFor = '';
    this._subscribingFor = '';
    this._subToken = 0;
    this._subFailedFor = '';
    this._subFailedAt = 0;
    this._unsub = null;
    this._resizeObs = null;
    this._lastSig = '';
    this._chartSig = '';
    this._active = -1;
    this._points = [];
    this._raf = 0;
  }

  static getConfigElement() {
    return document.createElement(EDITOR_TAG);
  }

  static getStubConfig() {
    return { title: DEFAULT_TITLE, hours: 24, density: 'standard' };
  }

  setConfig(config) {
    if (!config || typeof config !== 'object') throw new Error('Invalid configuration');
    const prev = this._config.weather_entity;
    this._config = normalizeConfig(config);
    if (prev !== this._config.weather_entity) {
      this._forecast = [];
      this._forecastFor = '';
      this._lastFetch = 0;
      this._lastAttemptFor = '';
      this._lastAttemptAt = 0;
      this._fetchFailed = false;
      this._subFailedFor = '';
      this._subFailedAt = 0;
      this._unsubscribe();
    }
    this._active = -1;
    this._lastSig = '';
    this._chartSig = '';
    this._renderShell();
    this._update();
    this._ensureForecast();
  }

  set hass(hass) {
    this._hass = hass;
    if (!this._rendered) this._renderShell();
    const sig = this._signature();
    if (sig !== this._lastSig) {
      this._lastSig = sig;
      this._update();
    }
    this._ensureForecast();
  }

  connectedCallback() {
    if (!this._rendered) this._renderShell();
    if (!this._resizeObs && typeof ResizeObserver !== 'undefined') {
      this._resizeObs = new ResizeObserver(() => this._scheduleDraw());
      this._resizeObs.observe(this);
    }
    this._chartSig = '';
    this._scheduleDraw();
    this._ensureForecast();
  }

  disconnectedCallback() {
    if (this._resizeObs) {
      this._resizeObs.disconnect();
      this._resizeObs = null;
    }
    if (this._raf) {
      cancelAnimationFrame(this._raf);
      this._raf = 0;
    }
    this._unsubscribe();
  }

  getCardSize() {
    const d = this._config.density;
    return d === 'compact' ? 4 : d === 'comfortable' ? 7 : 5;
  }

  getGridOptions() {
    return { columns: 12, rows: 'auto', min_columns: 6 };
  }

  _isDemo() {
    return !this._config.weather_entity || isInsidePicker(this);
  }

  _state(id) {
    if (!id || !this._hass || !this._hass.states) return null;
    return this._hass.states[id] || null;
  }

  _signature() {
    if (this._isDemo()) return 'demo|' + JSON.stringify(this._config) + '|' + new Date().getHours();
    const w = this._state(this._config.weather_entity);
    const t = this._state(this._config.temperature_entity);
    const wa = w && w.attributes ? w.attributes : {};
    const attrForecast = Array.isArray(wa.forecast) ? wa.forecast.length + ':' + JSON.stringify(wa.forecast[0] || null) : '';
    return [
      JSON.stringify(this._config),
      w ? w.state : 'none',
      wa.temperature_unit,
      wa.precipitation_unit,
      attrForecast,
      t ? t.state + ':' + (t.attributes && t.attributes.unit_of_measurement) : 'none',
      this._forecastFor,
      this._forecast.length,
      this._forecast.length ? JSON.stringify(this._forecast[0]) + JSON.stringify(this._forecast[this._forecast.length - 1]) : '',
      this._fetchFailed ? 'fail' : '',
    ].join('|');
  }

  _ensureForecast() {
    const id = this._config.weather_entity;
    if (!this.isConnected || !id || this._isDemo() || !this._hass) return;
    if (typeof this._hass.connection?.subscribeMessage === 'function') {
      this._maybeSubscribe();
      return;
    }
    this._maybeFetch();
  }

  _maybeFetch() {
    const id = this._config.weather_entity;
    if (!id || this._isDemo() || !this._hass || typeof this._hass.callWS !== 'function' || this._fetching) return;
    const haveData = this._forecastFor === id && Array.isArray(this._forecast) && this._forecast.length > 0;
    const waitMs = haveData && !this._fetchFailed ? FORECAST_CACHE_MS : FORECAST_RETRY_MS;
    if (this._lastAttemptFor === id && Date.now() - this._lastAttemptAt < waitMs) return;
    this._fetchForecast();
  }

  async _fetchForecast() {
    const id = this._config.weather_entity;
    this._fetching = true;
    this._lastAttemptFor = id;
    this._lastAttemptAt = Date.now();
    try {
      const res = await this._hass.callWS({
        type: 'call_service',
        domain: 'weather',
        service: 'get_forecasts',
        service_data: { type: 'hourly' },
        target: { entity_id: id },
        return_response: true,
      }).catch(() => null);
      if (id !== this._config.weather_entity) return;
      const list = res && res.response && res.response[id] && res.response[id].forecast;
      if (Array.isArray(list) && list.length) {
        this._forecast = list;
        this._forecastFor = id;
        this._fetchFailed = false;
      } else {
        this._fetchFailed = true;
      }
      const now = Date.now();
      this._lastFetch = now;
      this._lastAttemptFor = id;
      this._lastAttemptAt = now;
      this._lastSig = '';
      this._update();
    } catch (_) {
      if (id === this._config.weather_entity) {
        this._fetchFailed = true;
        const now = Date.now();
        this._lastFetch = now;
        this._lastAttemptFor = id;
        this._lastAttemptAt = now;
      }
    } finally {
      this._fetching = false;
      if (this._config.weather_entity && this._config.weather_entity !== id) this._ensureForecast();
    }
  }

  _maybeSubscribe() {
    const id = this._config.weather_entity;
    if (!this.isConnected || !id || this._isDemo() || !this._hass || typeof this._hass.connection?.subscribeMessage !== 'function') return;
    if (this._subscribedFor === id && this._unsub) return;
    if (this._subscribingFor === id) return;
    if (this._subFailedFor === id && Date.now() - this._subFailedAt < FORECAST_RETRY_MS) {
      this._maybeFetch();
      return;
    }
    this._unsubscribe();
    const token = ++this._subToken;
    this._subscribingFor = id;
    try {
      const p = this._hass.connection.subscribeMessage(
        (msg) => {
          if (token !== this._subToken || id !== this._config.weather_entity) return;
          if (msg && Array.isArray(msg.forecast) && msg.forecast.length) {
            const now = Date.now();
            this._forecast = msg.forecast;
            this._forecastFor = id;
            this._fetchFailed = false;
            this._lastFetch = now;
            this._lastAttemptFor = id;
            this._lastAttemptAt = now;
            this._subFailedFor = '';
            this._subFailedAt = 0;
            this._lastSig = '';
            this._update();
          }
        },
        { type: 'weather/subscribe_forecast', forecast_type: 'hourly', entity_id: id },
      );
      Promise.resolve(p).then((unsub) => {
        if (token !== this._subToken || !this.isConnected || id !== this._config.weather_entity) {
          if (typeof unsub === 'function') {
            try {
              const r = unsub();
              if (r && typeof r.catch === 'function') r.catch(() => {});
            } catch (_) {}
          }
          return;
        }
        this._subscribingFor = '';
        this._subscribedFor = id;
        this._unsub = typeof unsub === 'function' ? unsub : null;
        this._subFailedFor = '';
        this._subFailedAt = 0;
      }).catch(() => {
        if (token !== this._subToken) return;
        this._subscribingFor = '';
        this._subscribedFor = '';
        this._unsub = null;
        this._subFailedFor = id;
        this._subFailedAt = Date.now();
        this._maybeFetch();
      });
    } catch (_) {
      if (token === this._subToken) {
        this._subscribingFor = '';
        this._subscribedFor = '';
        this._unsub = null;
        this._subFailedFor = id;
        this._subFailedAt = Date.now();
        this._maybeFetch();
      }
    }
  }

  _unsubscribe() {
    this._subToken += 1;
    const unsub = this._unsub;
    this._unsub = null;
    this._subscribedFor = '';
    this._subscribingFor = '';
    if (typeof unsub === 'function') {
      try {
        const r = unsub();
        if (r && typeof r.catch === 'function') r.catch(() => {});
      } catch (_) {}
    }
  }

  _hour12() {
    const tf = this._config.time_format;
    if (tf === '12h') return true;
    if (tf === '24h') return false;
    const loc = this._hass && this._hass.locale ? this._hass.locale : null;
    if (loc && loc.time_format === '12') return true;
    if (loc && loc.time_format === '24') return false;
    try {
      const lang = loc && loc.language && loc.language !== 'system' ? loc.language : undefined;
      const opts = new Intl.DateTimeFormat(lang, { hour: 'numeric' }).resolvedOptions();
      if (typeof opts.hour12 === 'boolean') return opts.hour12;
      if (opts.hourCycle) return opts.hourCycle === 'h11' || opts.hourCycle === 'h12';
    } catch (_) {}
    return true;
  }

  _language() {
    const loc = this._hass && this._hass.locale ? this._hass.locale : null;
    return loc && loc.language && loc.language !== 'system' ? loc.language : undefined;
  }

  _timeLabel(date, hour12, withMinutes) {
    if (!date || Number.isNaN(date.getTime())) return '';
    try {
      if (hour12) {
        return date.toLocaleTimeString(this._language(), withMinutes ? { hour: 'numeric', minute: '2-digit', hour12: true } : { hour: 'numeric', hour12: true }).replace(/\s+/g, ' ');
      }
      return date.toLocaleTimeString(this._language(), { hour: '2-digit', minute: '2-digit', hour12: false, hourCycle: 'h23' });
    } catch (_) {
      const h = date.getHours();
      if (!hour12) return String(h).padStart(2, '0') + ':00';
      const hh = h % 12 === 0 ? 12 : h % 12;
      return hh + ' ' + (h < 12 ? 'AM' : 'PM');
    }
  }

  _collect() {
    const c = this._config;
    const demo = this._isDemo();
    let list = [];
    let tempUnit = '°F';
    let precipUnit = 'in';
    let status = 'ok';
    let liveTemp = null;
    if (demo) {
      list = buildDemoForecast(c.hours);
      liveTemp = 52;
    } else {
      const w = this._state(c.weather_entity);
      const wa = w && w.attributes ? w.attributes : {};
      if (wa.temperature_unit) tempUnit = String(wa.temperature_unit);
      if (wa.precipitation_unit) precipUnit = String(wa.precipitation_unit);
      if (this._forecastFor === c.weather_entity && this._forecast.length) list = this._forecast;
      else if (Array.isArray(wa.forecast) && wa.forecast.length) list = wa.forecast;
      if (!w) status = 'missing';
      else if (!list.length) status = this._fetchFailed ? 'empty' : 'loading';
      if (c.temperature_entity) {
        const t = this._state(c.temperature_entity);
        const v = t ? toNumber(t.state) : null;
        if (v !== null) {
          const from = tempUnitKind(t.attributes && t.attributes.unit_of_measurement);
          const to = tempUnitKind(tempUnit);
          liveTemp = convertTemp(v, from || to, to);
        }
      } else {
        liveTemp = toNumber(wa.temperature);
      }
    }
    const now = Date.now();
    let rows = list.map((h) => {
      const d = h && h.datetime ? new Date(h.datetime) : null;
      return {
        date: d && !Number.isNaN(d.getTime()) ? d : null,
        temp: toNumber(h && h.temperature),
        pop: toNumber(h && h.precipitation_probability),
        rain: toNumber(h && h.precipitation),
        condition: h && h.condition ? String(h.condition) : '',
      };
    });
    if (!demo) {
      const future = rows.filter((r) => !r.date || r.date.getTime() >= now - 60 * 60 * 1000);
      if (future.length) rows = future;
    }
    rows = rows.slice(0, c.hours);
    rows.forEach((r) => {
      if (r.pop !== null) r.pop = clamp(r.pop, 0, 100);
      if (r.rain !== null) r.rain = Math.max(0, r.rain);
    });
    return {
      demo,
      status: rows.length ? 'ok' : status,
      rows,
      tempUnit,
      tempSymbol: tempUnitKind(tempUnit) === 'C' ? '°C' : tempUnitKind(tempUnit) === 'K' ? 'K' : '°F',
      precipKind: precipKind(precipUnit),
      liveTemp,
      liveIsSensor: Boolean(c.temperature_entity),
    };
  }

  _renderShell() {
    this._rendered = true;
    this.shadowRoot.innerHTML = '<style>' + this._styles() + '</style>' +
      '<ha-card class="host-card"><div class="card" id="card">' +
        '<div class="head" id="head"></div>' +
        '<div class="summary" id="summary"></div>' +
        '<div class="chart" id="chart"><svg id="svg" role="img"></svg><div class="tip" id="tip" hidden></div></div>' +
        '<div class="legend" id="legend"></div>' +
        '<div class="empty" id="empty" hidden></div>' +
      '</div></ha-card>';
    const chart = this.shadowRoot.getElementById('chart');
    chart.addEventListener('pointermove', (ev) => this._onPointer(ev));
    chart.addEventListener('pointerdown', (ev) => this._onPointer(ev));
    chart.addEventListener('pointerleave', () => this._setActive(-1));
    chart.addEventListener('pointercancel', () => this._setActive(-1));
  }

  _styles() {
    return [
      ':host { display: block; container-type: inline-size; container-name: htr-card; font-family: ' + FONT + '; color: #f8fafc; }',
      'ha-card.host-card { display: block; background: none; border: none; box-shadow: none; }',
      '*, *::before, *::after { box-sizing: border-box; }',
      '.card { position: relative; background: linear-gradient(160deg, #0f192d, #0a1222); border: 1px solid rgba(148, 163, 184, 0.17); border-radius: 16px; box-shadow: 0 8px 26px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.04); padding: 16px 18px 14px; display: flex; flex-direction: column; gap: 12px; overflow: hidden; }',
      '.head { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; min-width: 0; }',
      '.head-right { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-left: auto; }',
      '.head-range { font-size: 14px; font-weight: 700; color: #38bdf8; letter-spacing: 0.3px; white-space: nowrap; font-variant-numeric: tabular-nums; }',
      '.head-legend { display: inline-flex; align-items: center; gap: 12px; font-size: 12.5px; font-weight: 600; color: #94a3b8; white-space: nowrap; padding: 4px 13px; border-radius: 999px; background: rgba(30, 41, 59, 0.72); border: 1px solid rgba(148, 163, 184, 0.22); line-height: 1.15; box-sizing: border-box; flex: 0 0 auto; }',
      '.card.header-inline { gap: 8px; }',
      '.card.header-inline .pill { padding: 3px 10px; font-size: 12.5px; }',
      '.title-wrap { display: flex; align-items: center; gap: 8px; min-width: 0; color: #38bdf8; }',
      '.title-wrap svg { flex: 0 0 auto; }',
      '.title { font-size: clamp(14px, 2.6cqw, 16px); font-weight: 800; letter-spacing: 1px; text-transform: uppercase; color: #cbd5e1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
      '.demo-badge { flex: 0 0 auto; font-size: 11px; font-weight: 800; letter-spacing: 0.8px; padding: 2px 8px; border-radius: 999px; color: #fde68a; background: rgba(245, 158, 11, 0.14); border: 1px solid rgba(245, 158, 11, 0.4); }',
      '.summary { display: flex; flex-wrap: wrap; gap: 7px; }',
      '.pill { display: inline-flex; align-items: center; gap: 6px; padding: 4px 11px; border-radius: 999px; background: rgba(30, 41, 59, 0.72); border: 1px solid rgba(148, 163, 184, 0.2); color: #e2e8f0; font-size: 13px; font-weight: 700; white-space: nowrap; font-variant-numeric: tabular-nums; line-height: 1.3; }',
      '.pill .k { color: #94a3b8; font-weight: 700; letter-spacing: 0.3px; }',
      '.pill .v { font-weight: 800; }',
      '.pill.high .v { color: #fb923c; }',
      '.pill.low .v { color: #7dd3fc; }',
      '.pill.now .v { color: #f8fafc; }',
      '.pill.rain { background: rgba(56, 189, 248, 0.15); border-color: rgba(56, 189, 248, 0.4); color: #7dd3fc; }',
      '.pill.rain .k { color: #7dd3fc; }',
      '.pill.rain .v { color: #e0f2fe; }',
      '.chart { position: relative; width: 100%; height: 320px; touch-action: pan-y; }',
      '.chart svg { display: block; width: 100%; height: 100%; overflow: visible; }',
      '.chart svg text { font-family: ' + FONT + '; font-variant-numeric: tabular-nums; }',
      '.tip { position: absolute; z-index: 3; pointer-events: none; min-width: 120px; padding: 8px 10px; border-radius: 10px; background: rgba(8, 15, 28, 0.96); border: 1px solid rgba(56, 189, 248, 0.45); box-shadow: 0 6px 18px rgba(0, 0, 0, 0.5); color: #f8fafc; font-size: 12.5px; line-height: 1.45; white-space: nowrap; font-variant-numeric: tabular-nums; }',
      '.tip .t-time { font-weight: 800; color: #e0f2fe; margin-bottom: 2px; }',
      '.tip .t-row { display: flex; justify-content: space-between; gap: 14px; }',
      '.tip .t-row span:first-child { color: #94a3b8; font-weight: 600; }',
      '.tip .t-row span:last-child { font-weight: 800; }',
      '.legend { display: flex; flex-wrap: wrap; gap: 6px 16px; align-items: center; font-size: 12.5px; font-weight: 700; color: #cbd5e1; }',
      '.leg { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; }',
      '.leg-line { width: 18px; height: 3px; border-radius: 2px; background: #38bdf8; box-shadow: 0 0 6px rgba(56, 189, 248, 0.6); }',
      '.leg-bar { width: 10px; height: 13px; border-radius: 3px; background: linear-gradient(180deg, rgba(56, 189, 248, 0.75), rgba(3, 105, 161, 0.35)); border: 1px solid rgba(56, 189, 248, 0.4); }',
      '.leg-bar.soft { background: linear-gradient(180deg, rgba(56, 189, 248, 0.4), rgba(2, 132, 199, 0.16)); }',
      '.leg-hi { width: 10px; height: 10px; border-radius: 50%; background: #fb923c; }',
      '.leg-lo { width: 10px; height: 10px; border-radius: 50%; background: #38bdf8; }',
      '.empty { padding: 36px 12px; text-align: center; color: #94a3b8; font-size: 14px; font-weight: 600; }',
      '.card.density-compact { padding: 12px 14px 10px; gap: 8px; }',
      '.card.density-compact .chart { height: 230px; }',
      '.card.density-compact .pill { font-size: 12px; padding: 3px 9px; }',
      '.card.density-comfortable { padding: 20px 22px 18px; gap: 14px; }',
      '.card.density-comfortable .chart { height: 400px; }',
      '.card.density-comfortable .pill { font-size: 14px; padding: 5px 13px; }',
      '@container htr-card (max-width: 520px) {',
      '  .chart { height: 290px; }',
      '  .card.density-compact .chart { height: 220px; }',
      '  .card.density-comfortable .chart { height: 340px; }',
      '}',
      '@container htr-card (max-width: 420px) {',
      '  .card { padding: 13px 12px 12px; gap: 10px; }',
      '  .chart { height: 270px; }',
      '  .card.density-compact .chart { height: 210px; }',
      '  .card.density-comfortable .chart { height: 310px; }',
      '  .title { letter-spacing: 0.6px; }',
      '  .pill { font-size: 12px; padding: 3px 9px; }',
      '}',
      '[hidden] { display: none !important; }',
    ].join('\n');
  }

  _update() {
    if (!this._rendered) return;
    const c = this._config;
    const root = this.shadowRoot;
    const card = root.getElementById('card');
    const inlineHead = c.header_layout === 'inline';
    card.className = 'card density-' + c.density + (inlineHead ? ' header-inline' : '');
    const data = this._collect();
    this._data = data;

    const head = root.getElementById('head');
    head.hidden = !c.show_header;
    const titleHtml = '<div class="title-wrap">' + (c.show_title_icon ? CHART_SVG : '') + '<span class="title">' + escapeHtml(c.title || DEFAULT_TITLE) + '</span></div>';

    const summary = root.getElementById('summary');
    const chart = root.getElementById('chart');
    const legend = root.getElementById('legend');
    const empty = root.getElementById('empty');

    if (data.status !== 'ok') {
      head.innerHTML = titleHtml + (data.demo ? '<span class="demo-badge">DEMO</span>' : '');
      summary.hidden = true;
      chart.hidden = true;
      legend.hidden = true;
      empty.hidden = false;
      empty.textContent = data.status === 'missing'
        ? 'Weather entity not found.'
        : data.status === 'loading'
          ? 'Loading hourly forecast…'
          : 'No hourly forecast available for this weather entity.';
      this._points = [];
      return;
    }
    empty.hidden = true;
    chart.hidden = false;

    const rows = data.rows;
    const temps = rows.map((r) => r.temp).filter((t) => t !== null);
    const hi = temps.length ? Math.max(...temps) : null;
    const lo = temps.length ? Math.min(...temps) : null;
    const pops = rows.map((r) => r.pop).filter((p) => p !== null);
    const peakPop = pops.length ? Math.max(...pops) : null;
    const hasRain = rows.some((r) => r.rain !== null);
    const totalRain = hasRain ? rows.reduce((a, r) => a + (r.rain || 0), 0) : null;
    const deg = '°';
    const pills = [];
    if (c.show_pill_now && data.liveTemp !== null) {
      pills.push('<span class="pill now"><span class="k">Now</span><span class="v">' + Math.round(data.liveTemp) + deg + '</span></span>');
    }
    if (c.show_pill_high) {
      pills.push('<span class="pill high"><span class="k">' + c.hours + 'h High</span><span class="v">' + (hi === null ? '—' : Math.round(hi) + deg) + '</span></span>');
    }
    if (c.show_pill_low) {
      pills.push('<span class="pill low"><span class="k">' + c.hours + 'h Low</span><span class="v">' + (lo === null ? '—' : Math.round(lo) + deg) + '</span></span>');
    }
    if (c.show_pill_peak_rain && peakPop !== null) {
      pills.push('<span class="pill rain">' + DROP_SVG + '<span class="k">Peak Rain</span><span class="v">' + Math.round(peakPop) + '%</span></span>');
    }
    if (c.show_pill_rain_total && totalRain !== null) {
      pills.push('<span class="pill rain">' + DROP_SVG + '<span class="k">' + c.hours + 'h Rain</span><span class="v">' + escapeHtml(formatAmount(totalRain, data.precipKind)) + '</span></span>');
    }
    const rangeHtml = c.show_pill_range
      ? '<span class="head-range">' + (lo !== null && hi !== null ? Math.round(lo) + deg + ' – ' + Math.round(hi) + escapeHtml(data.tempSymbol) : '—') + '</span>'
      : '';

    const showBars = c.show_rain_bars && (pops.length > 0 || hasRain);
    const compactLegendHtml = '<span class="leg"><span class="leg-line"></span>Temp ' + escapeHtml(data.tempSymbol) + '</span>' +
      (showBars ? '<span class="leg"><span class="leg-bar"></span>' + (pops.length && hasRain ? 'Rain % &amp; ' + escapeHtml(data.precipKind) : (pops.length ? 'Rain %' : 'Rain ' + escapeHtml(data.precipKind))) + '</span>' : '');
    const fullLegendHtml = '<span class="leg"><span class="leg-line"></span>Temperature ' + escapeHtml(data.tempSymbol) + '</span>' +
      (showBars ? '<span class="leg"><span class="leg-bar"></span>' + (pops.length ? 'Rain chance' : 'Rain amount') + '</span>' : '') +
      (showBars && c.show_rain_labels && rows.some((r) => (r.rain || 0) > 0) && pops.length ? '<span class="leg"><span class="leg-bar soft"></span>Amount per hour</span>' : '') +
      '<span class="leg"><span class="leg-hi"></span>High</span><span class="leg"><span class="leg-lo"></span>Low</span>';

    if (inlineHead) {
      const rightParts = [];
      if (c.show_legend && c.legend_position === 'top') rightParts.push('<div class="head-legend">' + compactLegendHtml + '</div>');
      if (c.show_summary && pills.length) rightParts.push(pills.join(''));
      if (c.show_summary && rangeHtml) rightParts.push(rangeHtml);
      if (data.demo) rightParts.push('<span class="demo-badge">DEMO</span>');
      head.innerHTML = titleHtml + (rightParts.length ? '<div class="head-right">' + rightParts.join('') + '</div>' : '');
      summary.innerHTML = '';
      summary.hidden = true;
      legend.innerHTML = fullLegendHtml;
      legend.hidden = !c.show_legend || c.legend_position === 'top';
    } else {
      const headRight = [];
      if (c.show_legend && c.legend_position === 'top') headRight.push('<div class="head-legend">' + compactLegendHtml + '</div>');
      if (data.demo) headRight.push('<span class="demo-badge">DEMO</span>');
      head.innerHTML = titleHtml + (headRight.length ? '<div class="head-right">' + headRight.join('') + '</div>' : '');
      summary.innerHTML = pills.join('') + (rangeHtml ? '<span class="pill"><span class="k">Range</span><span class="v">' + (lo !== null && hi !== null ? Math.round(lo) + deg + ' – ' + Math.round(hi) + escapeHtml(data.tempSymbol) : '—') + '</span></span>' : '');
      summary.hidden = !c.show_summary || (!pills.length && !rangeHtml);
      legend.innerHTML = fullLegendHtml;
      legend.hidden = !c.show_legend || c.legend_position === 'top';
    }

    this._chartSig = '';
    this._scheduleDraw();
  }

  _scheduleDraw() {
    if (this._raf) return;
    this._raf = requestAnimationFrame(() => {
      this._raf = 0;
      this._drawChart();
    });
  }

  _drawChart() {
    if (!this._rendered || !this._data || this._data.status !== 'ok') return;
    const chart = this.shadowRoot.getElementById('chart');
    const svg = this.shadowRoot.getElementById('svg');
    const W = Math.round(chart.clientWidth);
    const H = Math.round(chart.clientHeight);
    if (!W || !H) return;
    const c = this._config;
    const sig = [W, H, JSON.stringify(c), this._lastSig, this._active].join('|');
    if (sig === this._chartSig) return;
    this._chartSig = sig;
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.setAttribute('width', String(W));
    svg.setAttribute('height', String(H));
    svg.innerHTML = this._buildSvg(W, H);
    this._placeTip();
  }

  _buildSvg(W, H) {
    const c = this._config;
    const data = this._data;
    const rows = data.rows;
    const n = rows.length;
    const narrow = W < 420;
    const comfy = c.density === 'comfortable';
    const fsAxis = narrow ? 11.5 : comfy ? 13.5 : 12.5;
    const fsTemp = narrow ? 12 : comfy ? 15 : 13.5;
    const fsPct = narrow ? 11 : comfy ? 13 : 12;
    const fsPill = narrow ? 10.5 : 11.5;
    const hour12 = this._hour12();

    const temps = rows.map((r) => r.temp);
    const valid = temps.filter((t) => t !== null);
    let loT = valid.length ? Math.min(...valid) : 40;
    let hiT = valid.length ? Math.max(...valid) : 70;
    if (data.liveTemp !== null && c.temperature_entity) {
      loT = Math.min(loT, data.liveTemp);
      hiT = Math.max(hiT, data.liveTemp);
    }
    let step = niceStep(Math.max(hiT - loT, 2) + 2, H < 250 ? 3 : 4);
    if (step < 1) step = 1;
    let yMin = Math.floor((loT - 1) / step) * step;
    let yMax = Math.ceil((hiT + 1) / step) * step;
    if (yMax - yMin < step * 2) yMax = yMin + step * 2;
    const ticks = [];
    for (let v = yMin; v <= yMax + 1e-9; v += step) ticks.push(Math.round(v * 100) / 100);

    const axisFont = '700 ' + fsAxis + 'px ' + FONT;
    let yLabelW = 0;
    ticks.forEach((t) => { yLabelW = Math.max(yLabelW, textWidth(Math.round(t) + '°', axisFont)); });
    const padL = Math.ceil(yLabelW) + 8;
    const padR = 10;

    const pops = rows.map((r) => r.pop);
    const hasPop = pops.some((p) => p !== null);
    const hasRain = rows.some((r) => r.rain !== null);
    const showBars = c.show_rain_bars && (hasPop || hasRain);
    const showRainLabels = showBars && c.show_rain_labels;
    const maxRain = hasRain ? Math.max(...rows.map((r) => r.rain || 0)) : 0;
    const anyAmount = showRainLabels && maxRain > 0;

    const pillH = fsPill + 9;
    const pillRows = anyAmount ? 2 : 0;
    const xAxisH = fsAxis + 10;
    const padBot = (pillRows ? 6 + pillRows * (pillH + 3) : 4) + xAxisH;
    const padTop = Math.ceil(fsTemp + 16);
    const baseY = H - padBot;
    const dotR0 = narrow ? 4.5 : 5.5;
    const plotTop = padTop;
    const plotH = Math.max(40, baseY - plotTop);

    const innerW = Math.max(10, W - padL - padR);
    const slot = innerW / n;
    const xFor = (i) => padL + slot * (i + 0.5);

    const tempTop = plotTop + fsTemp + 6;
    const tempBottom = baseY - 6;
    const tempSpan = Math.max(10, tempBottom - tempTop);
    const yForT = (t) => tempTop + (1 - (t - yMin) / (yMax - yMin)) * tempSpan;

    const pts = [];
    for (let i = 0; i < n; i += 1) {
      if (temps[i] === null) continue;
      pts.push([xFor(i), yForT(temps[i]), i]);
    }
    this._points = rows.map((r, i) => ({ x: xFor(i), y: temps[i] === null ? null : yForT(temps[i]) }));

    let out = '<defs>' +
      '<linearGradient id="htrFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#38bdf8" stop-opacity="0.30"/><stop offset="100%" stop-color="#38bdf8" stop-opacity="0.02"/></linearGradient>' +
      '<linearGradient id="htrBarSoft" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#38bdf8" stop-opacity="0.42"/><stop offset="100%" stop-color="#0284c7" stop-opacity="0.16"/></linearGradient>' +
      '<linearGradient id="htrBarWet" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#38bdf8" stop-opacity="0.78"/><stop offset="100%" stop-color="#0369a1" stop-opacity="0.32"/></linearGradient>' +
      '<filter id="htrGlow" x="-10%" y="-20%" width="120%" height="140%"><feGaussianBlur stdDeviation="2.5" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>' +
      '</defs>';

    ticks.forEach((t) => {
      const y = yForT(t);
      out += '<line x1="' + padL + '" y1="' + y.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + y.toFixed(1) + '" stroke="rgba(148,163,184,0.12)" stroke-dasharray="4 6"/>';
      out += '<text x="' + (padL - 6) + '" y="' + (y + fsAxis * 0.36).toFixed(1) + '" text-anchor="end" fill="#94a3b8" font-size="' + fsAxis + '" font-weight="700">' + Math.round(t) + '°</text>';
    });

    const occupied = [];
    const tempObstacles = [];

    let hiIdx = -1;
    let loIdx = -1;
    temps.forEach((t, i) => {
      if (t === null) return;
      if (hiIdx < 0 || t > temps[hiIdx]) hiIdx = i;
      if (loIdx < 0 || t < temps[loIdx]) loIdx = i;
    });

    let bars = '';
    const barW = clamp(slot * 0.62, 3, 28);
    const barMaxH = plotH * 0.62;
    const barTops = new Array(n).fill(null);
    if (showBars) {
      for (let i = 0; i < n; i += 1) {
        let frac = null;
        if (hasPop) frac = pops[i] === null ? 0 : pops[i] / 100;
        else if (maxRain > 0) frac = (rows[i].rain || 0) / maxRain;
        if (frac === null || frac <= 0) continue;
        const bh = Math.max(4, frac * barMaxH);
        const by = baseY - bh;
        barTops[i] = by;
        const wet = (rows[i].rain || 0) > 0;
        bars += '<rect x="' + (xFor(i) - barW / 2).toFixed(1) + '" y="' + by.toFixed(1) + '" width="' + barW.toFixed(1) + '" height="' + bh.toFixed(1) + '" rx="' + Math.min(5, barW / 2).toFixed(1) + '" fill="' + (wet ? 'url(#htrBarWet)' : 'url(#htrBarSoft)') + '" stroke="rgba(56,189,248,0.35)" stroke-width="1"/>';
      }
    }

    if (pts.length) {
      const lineD = smoothPath(pts);
      const areaD = lineD + ' L' + pts[pts.length - 1][0].toFixed(1) + ',' + baseY.toFixed(1) + ' L' + pts[0][0].toFixed(1) + ',' + baseY.toFixed(1) + ' Z';
      out += '<path d="' + areaD + '" fill="url(#htrFill)"/>';
      out += bars;
      out += '<path d="' + lineD + '" fill="none" stroke="#38bdf8" stroke-width="' + (narrow ? 2.6 : 3.2) + '" stroke-linejoin="round" stroke-linecap="round" filter="url(#htrGlow)"/>';
    } else {
      out += bars;
    }

    out += '<line x1="' + padL + '" y1="' + baseY.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + baseY.toFixed(1) + '" stroke="rgba(148,163,184,0.26)" stroke-width="1"/>';

    let curveBoxesRef = null;
    const barsBoxes = [];
    for (let i = 0; i < n; i += 1) {
      if (barTops[i] === null) continue;
      barsBoxes.push({ x1: xFor(i) - barW / 2, x2: xFor(i) + barW / 2, y1: barTops[i], y2: baseY });
    }
    if (data.liveTemp !== null && c.temperature_entity && data.liveTemp >= yMin && data.liveTemp <= yMax) {
      const ry = yForT(data.liveTemp);
      curveBoxesRef = { x1: padL, x2: W - padR, y1: ry - 2, y2: ry + 2 };
    }
    const curveBoxes = [];
    for (let k = 0; k < pts.length - 1; k += 1) {
      const a = pts[k];
      const b = pts[k + 1];
      const steps = 6;
      for (let s = 0; s <= steps; s += 1) {
        const t = s / steps;
        const cxp = a[0] + (b[0] - a[0]) * t;
        const cyp = a[1] + (b[1] - a[1]) * t;
        curveBoxes.push({ x1: cxp - 2, x2: cxp + 2, y1: cyp - 3, y2: cyp + 3 });
      }
    }
    pts.forEach((p) => curveBoxes.push({ x1: p[0] - dotR0 - 1, x2: p[0] + dotR0 + 1, y1: p[1] - dotR0 - 1, y2: p[1] + dotR0 + 1 }));

    const tempFont = '800 ' + fsTemp + 'px ' + FONT;
    const labelFor = (i, kind) => {
      const t = temps[i];
      if (t === null) return '';
      const x = xFor(i);
      const y = yForT(t);
      const txt = (kind === 'hi' ? 'H ' : kind === 'lo' ? 'L ' : '') + Math.round(t) + '°';
      const w = textWidth(txt, tempFont);
      const h = fsTemp + 2;
      const candidates = [{ yb: y - 11 }, { yb: y + 12 + fsTemp }];
      for (let k = 2; k <= 4; k += 1) candidates.push({ yb: y - 11 - k * (fsTemp * 0.6) });
      for (let k = 1; k <= 3; k += 1) candidates.push({ yb: y + 12 + fsTemp + k * (fsTemp * 0.6) });
      for (const cand of candidates) {
        let cx = x;
        const half = w / 2;
        if (cx - half < padL - 2) cx = padL - 2 + half;
        if (cx + half > W - 2) cx = W - 2 - half;
        const box = { x1: cx - half, x2: cx + half, y1: cand.yb - fsTemp, y2: cand.yb + 3 };
        if (box.y1 < 1 || box.y2 > baseY - 1) continue;
        if (occupied.some((o) => overlaps(o, box, 3))) continue;
        if (tempObstacles.some((o) => overlaps(o, box, 2))) continue;
        if (barsBoxes.some((o) => overlaps(o, box, 1))) continue;
        if (curveBoxes.some((o) => overlaps(o, box, 1))) continue;
        if (curveBoxesRef && overlaps(curveBoxesRef, box, 2)) continue;
        occupied.push(box);
        tempObstacles.push(box);
        tempObstacles.push({ x1: x - 7, x2: x + 7, y1: y - 7, y2: y + 7 });
        const fill = kind === 'hi' ? '#fdba74' : kind === 'lo' ? '#7dd3fc' : '#ffffff';
        return '<text x="' + cx.toFixed(1) + '" y="' + cand.yb.toFixed(1) + '" text-anchor="middle" fill="' + fill + '" font-size="' + fsTemp + '" font-weight="800" stroke="#0a1222" stroke-width="3" stroke-linejoin="round" paint-order="stroke">' + txt + '</text>';
      }
      const step = fsTemp * 0.6;
      const clearAbove = (yb) => {
        const half = w / 2;
        let cx = x;
        if (cx - half < padL - 2) cx = padL - 2 + half;
        if (cx + half > W - 2) cx = W - 2 - half;
        const box = { x1: cx - half, x2: cx + half, y1: yb - fsTemp, y2: yb + 3 };
        if (box.y1 < 1 || box.y2 > baseY - 1) return null;
        if (occupied.some((o) => overlaps(o, box, 3))) return null;
        if (tempObstacles.some((o) => overlaps(o, box, 2))) return null;
        if (barsBoxes.some((o) => overlaps(o, box, 1))) return null;
        if (curveBoxes.some((o) => overlaps(o, box, 1))) return null;
        if (curveBoxesRef && overlaps(curveBoxesRef, box, 2)) return null;
        return { cx, box };
      };
      let topLimit = y - 11 - 4 * step;
      for (const o of barsBoxes) {
        if (o.x2 >= x - w / 2 - 1 && o.x1 <= x + w / 2 + 1) topLimit = Math.min(topLimit, o.y1 - 6);
      }
      for (let yb = y - 11 - 5 * step; yb >= Math.max(fsTemp + 1, topLimit - 2 * step); yb -= step) {
        const hit = clearAbove(yb);
        if (!hit) continue;
        occupied.push(hit.box);
        tempObstacles.push(hit.box);
        tempObstacles.push({ x1: x - 7, x2: x + 7, y1: y - 7, y2: y + 7 });
        const fill = kind === 'hi' ? '#fdba74' : kind === 'lo' ? '#7dd3fc' : '#ffffff';
        return '<text x="' + hit.cx.toFixed(1) + '" y="' + yb.toFixed(1) + '" text-anchor="middle" fill="' + fill + '" font-size="' + fsTemp + '" font-weight="800" stroke="#0a1222" stroke-width="3" stroke-linejoin="round" paint-order="stroke">' + txt + '</text>';
      }
      tempObstacles.push({ x1: x - 7, x2: x + 7, y1: y - 7, y2: y + 7 });
      return '';
    };

    let dots = '';
    const dotR = dotR0;
    pts.forEach((p) => {
      const i = p[2];
      if (i === hiIdx || i === loIdx) return;
      if (slot >= 22 || i % 2 === 0) {
        dots += '<circle cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="' + (dotR - 1.5) + '" fill="#0b1322" stroke="#38bdf8" stroke-width="2"/>';
      }
    });
    const marker = (i, color) => {
      if (i < 0 || temps[i] === null) return '';
      const x = xFor(i);
      const y = yForT(temps[i]);
      return '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' + (dotR + 2.5) + '" fill="' + color + '" fill-opacity="0.22"/>' +
        '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' + dotR + '" fill="#0b1322" stroke="' + color + '" stroke-width="3"/>' +
        '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="2" fill="#ffffff"/>';
    };
    out += dots;
    out += marker(hiIdx, '#fb923c');
    if (loIdx !== hiIdx) out += marker(loIdx, '#38bdf8');

    let tempLabels = '';
    tempLabels += labelFor(hiIdx, 'hi');
    if (loIdx !== hiIdx) tempLabels += labelFor(loIdx, 'lo');
    if (c.show_temp_labels) {
      const minGap = fsTemp * 2.6;
      const stride = Math.max(1, Math.ceil(minGap / Math.max(slot, 1)));
      for (let i = 0; i < n; i += stride) {
        if (i === hiIdx || i === loIdx || temps[i] === null) continue;
        if (Math.abs(i - hiIdx) < stride * 0.75 || Math.abs(i - loIdx) < stride * 0.75) continue;
        tempLabels += labelFor(i, '');
      }
    }
    out += tempLabels;

    if (showRainLabels && hasPop) {
      const pctFont = '800 ' + fsPct + 'px ' + FONT;
      const pctGap = fsPct * 3.2;
      const stride = Math.max(1, Math.ceil(pctGap / Math.max(slot, 1)));
      let lastLabeled = -Infinity;
      for (let i = 0; i < n; i += 1) {
        const pop = pops[i];
        if (pop === null || pop < 10 || barTops[i] === null) continue;
        if (i % stride !== 0 && i !== n - 1) continue;
        if (xFor(i) - lastLabeled < pctGap && i !== 0) continue;
        const txt = Math.round(pop) + '%';
        const w = textWidth(txt, pctFont);
        const x = xFor(i);
        const by = barTops[i];
        const box = { x1: x - w / 2, x2: x + w / 2, y1: by - 6 - fsPct, y2: by - 3 };
        const fits = box.x1 >= padL - 4 && box.x2 <= W - 1 && !occupied.some((o) => overlaps(o, box, 2)) && !tempObstacles.some((o) => overlaps(o, box, 2));
        if (fits) {
          occupied.push(box);
          lastLabeled = x;
          out += '<text x="' + x.toFixed(1) + '" y="' + (by - 6).toFixed(1) + '" text-anchor="middle" fill="#7dd3fc" font-size="' + fsPct + '" font-weight="800">' + txt + '</text>';
          continue;
        }
        const bh = baseY - by;
        for (let k = 0; k < 4; k += 1) {
          const iy = by + fsPct + 4 + k * (fsPct + 3);
          const ibox = { x1: x - w / 2 - 2, x2: x + w / 2 + 2, y1: iy - fsPct, y2: iy + 3 };
          if (iy + 3 > baseY - 3) break;
          const fitsInside = bh >= fsPct + 9 && !tempObstacles.some((o) => overlaps(o, ibox, 1)) && !occupied.some((o) => overlaps(o, ibox, 1)) && !curveBoxes.some((o) => overlaps(o, ibox, 2));
          if (fitsInside) {
            occupied.push(ibox);
            lastLabeled = x;
            out += '<text x="' + x.toFixed(1) + '" y="' + iy.toFixed(1) + '" text-anchor="middle" fill="#ffffff" stroke="#0b2540" stroke-width="3" stroke-linejoin="round" paint-order="stroke" font-size="' + fsPct + '" font-weight="800">' + txt + '</text>';
            break;
          }
        }
      }
    }

    if (anyAmount) {
      const pillFont = '800 ' + fsPill + 'px ' + FONT;
      const pills = [];
      for (let i = 0; i < n; i += 1) {
        const rain = rows[i].rain || 0;
        if (rain <= 0) continue;
        const label = formatAmount(rain, data.precipKind);
        const pw = Math.ceil(textWidth(label, pillFont)) + 12;
        pills.push({ i, cx: xFor(i), label, pw });
      }
      const rowRight = [-Infinity, -Infinity];
      const gap = 3;
      pills.forEach((pl) => {
        const left = pl.cx - pl.pw / 2;
        let row = -1;
        if (left >= rowRight[0] + gap) row = 0;
        else if (left >= rowRight[1] + gap) row = 1;
        pl.row = row;
        if (row >= 0) rowRight[row] = pl.cx + pl.pw / 2;
      });
      pills.forEach((pl) => {
        if (pl.row < 0) return;
        const y0 = baseY + 6 + pl.row * (pillH + 3);
        let px = pl.cx;
        const half = pl.pw / 2;
        if (px - half < 2) px = 2 + half;
        if (px + half > W - 2) px = W - 2 - half;
        out += '<rect x="' + (px - half).toFixed(1) + '" y="' + y0.toFixed(1) + '" width="' + pl.pw + '" height="' + pillH.toFixed(1) + '" rx="5" fill="#0d2236" stroke="rgba(56,189,248,0.48)" stroke-width="1"/>' +
          '<rect x="' + (px - half).toFixed(1) + '" y="' + y0.toFixed(1) + '" width="' + pl.pw + '" height="' + pillH.toFixed(1) + '" rx="5" fill="rgba(14,165,233,0.22)"/>' +
          '<text x="' + px.toFixed(1) + '" y="' + (y0 + pillH / 2 + fsPill * 0.36).toFixed(1) + '" text-anchor="middle" fill="#e0f2fe" font-size="' + fsPill + '" font-weight="800">' + escapeHtml(pl.label) + '</text>';
        if (Math.abs(px - pl.cx) > 1) {
          out += '<line x1="' + pl.cx.toFixed(1) + '" y1="' + (baseY + 1).toFixed(1) + '" x2="' + px.toFixed(1) + '" y2="' + y0.toFixed(1) + '" stroke="rgba(56,189,248,0.35)" stroke-width="1"/>';
        }
      });
    }

    const xLabels = [];
    const xFont = '700 ' + fsAxis + 'px ' + FONT;
    const labelText = (i) => {
      const d = rows[i].date;
      if (!d) return '';
      return this._timeLabel(d, hour12, false);
    };
    let widest = 0;
    for (let i = 0; i < n; i += 1) widest = Math.max(widest, textWidth(labelText(i), xFont));
    const showDay = c.hours > 24;
    const dayText = (i) => {
      const d = rows[i].date;
      if (!d) return '';
      try {
        return d.toLocaleDateString(this._language(), { weekday: 'short' });
      } catch (_) {
        return '';
      }
    };
    const dayW = showDay ? textWidth('Wed ', xFont) : 0;
    const minSpacing = widest + dayW + (narrow ? 10 : 14);
    const strideChoices = [1, 2, 3, 4, 6, 8, 12];
    let stride = strideChoices.find((s) => s * slot >= minSpacing) || 12;
    const chosen = [];
    for (let i = 0; i < n; i += stride) chosen.push(i);
    const placed = [];
    const xBox = (i) => {
      const txt = labelText(i);
      const w = textWidth(txt, xFont) + (showDay && rows[i].date && rows[i].date.getHours() === 0 ? textWidth(' ' + dayText(i), xFont) : 0);
      let cx = xFor(i);
      if (cx - w / 2 < 1) cx = 1 + w / 2;
      if (cx + w / 2 > W - 1) cx = W - 1 - w / 2;
      return { i, cx, w, txt };
    };
    chosen.forEach((i) => placed.push(xBox(i)));
    if (n - 1 > chosen[chosen.length - 1]) {
      const last = xBox(n - 1);
      const prev = placed[placed.length - 1];
      if (prev && last.cx - last.w / 2 < prev.cx + prev.w / 2 + 8) placed.pop();
      placed.push(last);
    }
    const yTime = H - 4;
    const dayKey = (i) => {
      const d = rows[i].date;
      return d ? d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate() : '';
    };
    let prevDay = '';
    placed.forEach((p, idx) => {
      const dk = dayKey(p.i);
      const newDay = showDay && dk && idx > 0 && dk !== prevDay;
      if (dk) prevDay = dk;
      const txt = newDay ? dayText(p.i) + ' ' + p.txt : p.txt;
      if (newDay) {
        const w = textWidth(txt, xFont);
        let cx = p.cx;
        if (cx - w / 2 < 1) cx = 1 + w / 2;
        if (cx + w / 2 > W - 1) cx = W - 1 - w / 2;
        p.cx = cx;
        p.w = w;
      }
      p.txt = txt;
      p.newDay = Boolean(newDay);
    });
    for (let k = placed.length - 1; k > 0; k -= 1) {
      const a = placed[k - 1];
      const b = placed[k];
      if (b.cx - b.w / 2 < a.cx + a.w / 2 + 8) {
        if (b.newDay && k < placed.length - 1) placed.splice(k - 1, 1);
        else placed.splice(k, 1);
      }
    }
    placed.forEach((p) => {
      const txt = p.txt;
      const midnight = p.newDay;
      xLabels.push('<text x="' + p.cx.toFixed(1) + '" y="' + yTime.toFixed(1) + '" text-anchor="middle" fill="' + (midnight ? '#7dd3fc' : '#cbd5e1') + '" font-size="' + fsAxis + '" font-weight="700">' + escapeHtml(txt) + '</text>');
      xLabels.push('<line x1="' + xFor(p.i).toFixed(1) + '" y1="' + baseY.toFixed(1) + '" x2="' + xFor(p.i).toFixed(1) + '" y2="' + (baseY + 4).toFixed(1) + '" stroke="rgba(148,163,184,0.35)" stroke-width="1"/>');
    });
    out += xLabels.join('');

    if (data.liveTemp !== null && c.temperature_entity && data.liveTemp >= yMin && data.liveTemp <= yMax) {
      const y = yForT(data.liveTemp);
      out += '<line x1="' + padL + '" y1="' + y.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + y.toFixed(1) + '" stroke="rgba(251,191,36,0.45)" stroke-width="1.2" stroke-dasharray="2 5"/>';
    }

    if (this._active >= 0 && this._active < n) {
      const i = this._active;
      const x = xFor(i);
      out += '<line x1="' + x.toFixed(1) + '" y1="' + plotTop.toFixed(1) + '" x2="' + x.toFixed(1) + '" y2="' + baseY.toFixed(1) + '" stroke="rgba(226,232,240,0.45)" stroke-width="1" stroke-dasharray="3 4"/>';
      if (temps[i] !== null) {
        out += '<circle cx="' + x.toFixed(1) + '" cy="' + yForT(temps[i]).toFixed(1) + '" r="' + (dotR + 1.5) + '" fill="#ffffff" stroke="#38bdf8" stroke-width="2.5"/>';
      }
    }
    return out;
  }

  _onPointer(ev) {
    if (!this._points.length) return;
    const chart = this.shadowRoot.getElementById('chart');
    const rect = chart.getBoundingClientRect();
    const x = ev.clientX - rect.left;
    let best = 0;
    let bestD = Infinity;
    this._points.forEach((p, i) => {
      const d = Math.abs(p.x - x);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    this._setActive(best);
  }

  _setActive(i) {
    if (i === this._active) return;
    this._active = i;
    this._chartSig = '';
    this._drawChart();
  }

  _placeTip() {
    const tip = this.shadowRoot.getElementById('tip');
    if (!tip) return;
    const i = this._active;
    const data = this._data;
    if (!data || data.status !== 'ok' || i < 0 || i >= data.rows.length || !this._points[i]) {
      tip.hidden = true;
      return;
    }
    const r = data.rows[i];
    const hour12 = this._hour12();
    const time = r.date ? this._timeLabel(r.date, hour12, false) : '';
    let day = '';
    if (r.date) {
      try {
        day = r.date.toLocaleDateString(this._language(), { weekday: 'short' });
      } catch (_) {}
    }
    const rowsHtml = [];
    rowsHtml.push('<div class="t-row"><span>Temp</span><span>' + (r.temp === null ? '—' : Math.round(r.temp) + '°') + '</span></div>');
    if (r.pop !== null) rowsHtml.push('<div class="t-row"><span>Rain chance</span><span>' + Math.round(r.pop) + '%</span></div>');
    if (r.rain !== null) rowsHtml.push('<div class="t-row"><span>Rain</span><span>' + escapeHtml(formatAmount(r.rain, data.precipKind)) + '</span></div>');
    if (r.condition) rowsHtml.push('<div class="t-row"><span>Sky</span><span>' + escapeHtml(r.condition.replace(/[-_]+/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase())) + '</span></div>');
    tip.innerHTML = '<div class="t-time">' + escapeHtml((day ? day + ' ' : '') + time) + '</div>' + rowsHtml.join('');
    tip.hidden = false;
    const chart = this.shadowRoot.getElementById('chart');
    const cw = chart.clientWidth;
    const tw = tip.offsetWidth;
    const th = tip.offsetHeight;
    let left = this._points[i].x + 12;
    if (left + tw > cw - 2) left = this._points[i].x - tw - 12;
    left = clamp(left, 2, Math.max(2, cw - tw - 2));
    const py = this._points[i].y;
    let top = py === null ? 8 : py - th - 14;
    if (top < 2) top = py === null ? 8 : py + 14;
    top = clamp(top, 2, Math.max(2, chart.clientHeight - th - 2));
    tip.style.left = left + 'px';
    tip.style.top = top + 'px';
  }
}

class HourlyTemperatureRainCardEditor extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this._config = normalizeConfig({});
    this._hass = null;
    this._rendered = false;
    this._form = null;
    this._detectStatus = '';
  }

  setConfig(config) {
    this._config = normalizeConfig(config);
    if (!this._rendered) this._render();
    this._syncAll();
  }

  set hass(hass) {
    this._hass = hass;
    if (this._rendered) this._syncForm();
  }

  _emit(next) {
    this._config = normalizeConfig(next);
    this.dispatchEvent(new CustomEvent('config-changed', {
      detail: { config: this._config },
      bubbles: true,
      composed: true,
    }));
  }

  _update(patch) {
    this._emit({ ...this._config, ...patch });
    this._syncAll();
  }

  _toggleRow(key, label) {
    return '<label class="toggle-row">' +
      '<span class="toggle-lbl">' + escapeHtml(label) + '</span>' +
      '<input type="checkbox" class="toggle-chk" data-key="' + key + '" />' +
      '<span class="switch-ui"></span>' +
    '</label>';
  }

  _render() {
    this._rendered = true;
    this.shadowRoot.innerHTML =
      '<style>' +
        '*, *::before, *::after { box-sizing: border-box; }' +
        ':host { display: block; font-family: var(--paper-font-body1_-_font-family, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif); color: var(--primary-text-color, #e2e8f0); }' +
        '.wrap { display: flex; flex-direction: column; gap: 12px; padding: 4px 0 8px; }' +
        'details.sec { border: 1px solid var(--divider-color, rgba(148, 163, 184, 0.24)); border-radius: 12px; background: var(--card-background-color, rgba(15, 23, 42, 0.35)); overflow: hidden; }' +
        'details.sec > summary { list-style: none; cursor: pointer; padding: 12px 14px; font-size: 14px; font-weight: 700; color: var(--primary-text-color, #e2e8f0); display: flex; align-items: center; justify-content: space-between; user-select: none; background: var(--secondary-background-color, rgba(148, 163, 184, 0.08)); }' +
        'details.sec > summary::-webkit-details-marker { display: none; }' +
        'details.sec > summary::after { content: "▾"; font-size: 13px; color: var(--secondary-text-color, #94a3b8); transition: transform 0.15s ease; }' +
        'details.sec:not([open]) > summary::after { transform: rotate(-90deg); }' +
        '.sec-body { padding: 14px; display: flex; flex-direction: column; gap: 12px; border-top: 1px solid var(--divider-color, rgba(148, 163, 184, 0.16)); }' +
        '.grid2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }' +
        '@media (max-width: 520px) { .grid2 { grid-template-columns: 1fr; } }' +
        '.fld { display: flex; flex-direction: column; gap: 5px; min-width: 0; }' +
        '.fld label { font-size: 12.5px; font-weight: 600; color: var(--secondary-text-color, #94a3b8); }' +
        '.fld input[type="text"], .fld select { width: 100%; padding: 8px 10px; border-radius: 9px; border: 1px solid var(--divider-color, rgba(148, 163, 184, 0.3)); background: var(--secondary-background-color, rgba(15, 23, 42, 0.55)); color: var(--primary-text-color, #f1f5f9); font-size: 13.5px; font-family: inherit; outline: none; }' +
        '.fld select option { color: var(--primary-text-color, #f1f5f9); background: var(--card-background-color, #ffffff); }' +
        '.fld input:focus, .fld select:focus { border-color: var(--primary-color, #38bdf8); }' +
        '.toggle-list { display: flex; flex-direction: column; gap: 6px; }' +
        '.toggle-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; cursor: pointer; padding: 4px 0; user-select: none; }' +
        '.toggle-lbl { font-size: 13.5px; font-weight: 500; color: var(--primary-text-color, #e2e8f0); }' +
        '.toggle-chk { position: absolute; opacity: 0; width: 0; height: 0; }' +
        '.switch-ui { position: relative; width: 38px; height: 22px; border-radius: 999px; background: var(--switch-unchecked-track-color, rgba(148, 163, 184, 0.45)); transition: background 0.18s ease; flex: 0 0 auto; }' +
        '.switch-ui::after { content: ""; position: absolute; top: 3px; left: 3px; width: 16px; height: 16px; border-radius: 50%; background: #ffffff; box-shadow: 0 1px 2px rgba(0,0,0,0.3); transition: transform 0.18s ease; }' +
        '.toggle-chk:checked + .switch-ui { background: var(--primary-color, #38bdf8); }' +
        '.toggle-chk:checked + .switch-ui::after { transform: translateX(16px); }' +
        '.toggle-chk:focus-visible + .switch-ui { outline: 2px solid var(--primary-color, #38bdf8); outline-offset: 2px; }' +
        '.bar-actions { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }' +
        '.btn { padding: 8px 14px; border-radius: 9px; font-family: inherit; font-size: 13.5px; font-weight: 700; cursor: pointer; }' +
        '.btn-primary { background: var(--primary-color, #0284c7); color: var(--text-primary-color, #ffffff); border: 1px solid var(--primary-color, #0284c7); }' +
        '.btn-primary:hover { filter: brightness(1.08); }' +
        '.btn-secondary { border: 1px solid var(--divider-color, rgba(148, 163, 184, 0.4)); background: var(--secondary-background-color, rgba(30, 41, 59, 0.7)); color: var(--primary-text-color, #e2e8f0); }' +
        '.hint { font-size: 12.5px; line-height: 1.45; color: var(--secondary-text-color, #94a3b8); }' +
        '.status-note { font-size: 12.5px; color: var(--primary-color, #0369a1); font-weight: 600; }' +
        '.status-note:empty { display: none; }' +
        'ha-form { display: block; width: 100%; }' +
        '.fallback-form { display: flex; flex-direction: column; gap: 12px; }' +
      '</style>' +
      '<div class="wrap">' +
        '<details class="sec" open>' +
          '<summary>General &amp; Layout</summary>' +
          '<div class="sec-body">' +
            '<div class="fld"><label for="htr-title">Title</label><input id="htr-title" type="text" data-text="title" placeholder="' + escapeHtml(DEFAULT_TITLE) + '" /></div>' +
            '<div class="grid2">' +
              '<div class="fld"><label for="htr-hours">Forecast Hours</label><select id="htr-hours" data-select="hours">' +
                HOUR_CHOICES.map((h) => '<option value="' + h + '">' + h + ' hours</option>').join('') +
              '</select></div>' +
              '<div class="fld"><label for="htr-density">Density</label><select id="htr-density" data-select="density">' +
                '<option value="compact">Compact</option>' +
                '<option value="standard">Standard</option>' +
                '<option value="comfortable">Comfortable</option>' +
              '</select></div>' +
              '<div class="fld"><label for="htr-time">Time Format</label><select id="htr-time" data-select="time_format">' +
                '<option value="auto">Auto (follow Home Assistant)</option>' +
                '<option value="12h">12-hour</option>' +
                '<option value="24h">24-hour</option>' +
              '</select></div>' +
              '<div class="fld"><label for="htr-hlayout">Header Layout</label><select id="htr-hlayout" data-select="header_layout">' +
                '<option value="stacked">Stacked (Title + Pill Row)</option>' +
                '<option value="inline">Inline (Single Compact Row)</option>' +
              '</select></div>' +
              '<div class="fld"><label for="htr-lpos">Chart Key / Legend Position</label><select id="htr-lpos" data-select="legend_position">' +
                '<option value="bottom">Bottom of Card</option>' +
                '<option value="top">Top Header Bar</option>' +
              '</select></div>' +
            '</div>' +
          '</div>' +
        '</details>' +
        '<details class="sec" open>' +
          '<summary>Entities</summary>' +
          '<div class="sec-body">' +
            '<div class="bar-actions">' +
              '<button type="button" class="btn btn-primary" id="btn-detect">Auto-Detect Entities</button>' +
              '<button type="button" class="btn btn-secondary" id="btn-clear">Clear Entities</button>' +
            '</div>' +
            '<span class="status-note" id="detect-status"></span>' +
            '<div class="hint">Pick a weather entity that provides an hourly forecast. The optional temperature sensor shows the live outdoor reading as a “Now” pill and a dashed reference line.</div>' +
            '<div id="entity-form"></div>' +
          '</div>' +
        '</details>' +
        '<details class="sec" open>' +
          '<summary>Visible Elements</summary>' +
          '<div class="sec-body"><div class="toggle-list">' +
            this._toggleRow('show_header', 'Show Header') +
            this._toggleRow('show_title_icon', 'Show Title Icon') +
            this._toggleRow('show_summary', 'Show Top Summary Pills') +
            this._toggleRow('show_pill_now', 'Top Pill: Live Temp (Now)') +
            this._toggleRow('show_pill_high', 'Top Pill: High Temp') +
            this._toggleRow('show_pill_low', 'Top Pill: Low Temp') +
            this._toggleRow('show_pill_range', 'Top Summary: Lo–Hi Range') +
            this._toggleRow('show_pill_peak_rain', 'Top Pill: Peak Rain %') +
            this._toggleRow('show_pill_rain_total', 'Top Pill: Total Rain') +
            this._toggleRow('show_rain_bars', 'Show Rain Bars') +
            this._toggleRow('show_rain_labels', 'Show Rain Labels') +
            this._toggleRow('show_temp_labels', 'Show Hourly Temperature Labels') +
            this._toggleRow('show_legend', 'Show Chart Key / Legend') +
          '</div></div>' +
        '</details>' +
      '</div>';

    const root = this.shadowRoot;
    root.querySelector('input[data-text]').addEventListener('input', (ev) => this._update({ title: ev.target.value }));
    root.querySelectorAll('select[data-select]').forEach((sel) => {
      sel.addEventListener('change', (ev) => {
        const key = ev.target.dataset.select;
        this._update({ [key]: key === 'hours' ? Number(ev.target.value) : ev.target.value });
      });
    });
    root.querySelectorAll('input.toggle-chk').forEach((chk) => {
      chk.addEventListener('change', () => this._update({ [chk.dataset.key]: chk.checked }));
    });

    const schema = [
      { name: 'weather_entity', label: 'Weather Entity (Hourly Forecast)', selector: { entity: { domain: ['weather'] } } },
      { name: 'temperature_entity', label: 'Live Temperature Sensor (Optional)', selector: { entity: { domain: ['sensor'], device_class: ['temperature'] } } },
    ];
    const form = document.createElement('ha-form');
    form.schema = schema;
    form.computeLabel = (s) => s.label || s.name;
    form.addEventListener('value-changed', (ev) => {
      ev.stopPropagation();
      const value = ev.detail.value || {};
      this._detectStatus = '';
      this._update({
        weather_entity: value.weather_entity || '',
        temperature_entity: value.temperature_entity || '',
      });
    });
    this._form = form;
    const holder = root.getElementById('entity-form');
    holder.appendChild(form);
    if (!customElements.get('ha-form')) {
      customElements.whenDefined('ha-form').then(() => {
        if (this._fallback) {
          this._fallback.remove();
          this._fallback = null;
          form.hidden = false;
          this._syncForm();
        }
      });
      form.hidden = true;
      const fb = document.createElement('div');
      fb.className = 'fallback-form';
      fb.innerHTML = '<div class="fld"><label for="htr-weather">Weather Entity (Hourly Forecast)</label><select id="htr-weather" data-entity="weather_entity"></select></div>' +
        '<div class="fld"><label for="htr-temp">Live Temperature Sensor (Optional)</label><select id="htr-temp" data-entity="temperature_entity"></select></div>';
      fb.querySelectorAll('select[data-entity]').forEach((sel) => {
        sel.addEventListener('change', (ev) => {
          this._detectStatus = '';
          this._update({ [ev.target.dataset.entity]: ev.target.value });
        });
      });
      holder.appendChild(fb);
      this._fallback = fb;
    }

    root.getElementById('btn-detect').addEventListener('click', () => {
      const found = autoDetectEntities(this._hass);
      const count = Object.keys(found).length;
      this._detectStatus = count
        ? 'Auto-detected ' + count + ' ' + (count === 1 ? 'entity' : 'entities') + '.'
        : 'No weather entity or outdoor temperature sensor found.';
      this._update(found);
    });
    root.getElementById('btn-clear').addEventListener('click', () => {
      this._detectStatus = 'Entities cleared. The card shows demo data until a weather entity is set.';
      this._update({ weather_entity: '', temperature_entity: '' });
    });
    this._syncAll();
  }

  _syncFallback() {
    if (!this._fallback) return;
    const states = this._hass && this._hass.states ? this._hass.states : {};
    const lists = {
      weather_entity: Object.keys(states).filter((id) => id.startsWith('weather.')),
      temperature_entity: Object.keys(states).filter((id) => id.startsWith('sensor.') && String(states[id].attributes?.device_class || '') === 'temperature'),
    };
    this._fallback.querySelectorAll('select[data-entity]').forEach((sel) => {
      const key = sel.dataset.entity;
      const current = this._config[key] || '';
      const ids = lists[key].slice().sort();
      if (current && !ids.includes(current)) ids.unshift(current);
      sel.innerHTML = '<option value="">' + (key === 'weather_entity' ? '— None (demo preview) —' : '— None —') + '</option>' +
        ids.map((id) => {
          const name = states[id] && states[id].attributes && states[id].attributes.friendly_name ? String(states[id].attributes.friendly_name) : id;
          return '<option value="' + escapeHtml(id) + '">' + escapeHtml(name) + ' (' + escapeHtml(id) + ')</option>';
        }).join('');
      sel.value = current;
    });
  }

  _syncForm() {
    this._syncFallback();
    if (!this._form) return;
    const data = {};
    if (this._config.weather_entity) data.weather_entity = this._config.weather_entity;
    if (this._config.temperature_entity) data.temperature_entity = this._config.temperature_entity;
    this._form.data = data;
    if (this._hass) this._form.hass = this._hass;
  }

  _syncAll() {
    if (!this._rendered) return;
    const root = this.shadowRoot;
    const c = this._config;
    const title = root.querySelector('input[data-text]');
    if (title && root.activeElement !== title) title.value = c.title;
    root.querySelectorAll('select[data-select]').forEach((sel) => {
      sel.value = String(c[sel.dataset.select]);
    });
    root.querySelectorAll('input.toggle-chk').forEach((chk) => {
      chk.checked = Boolean(c[chk.dataset.key]);
    });
    const note = root.getElementById('detect-status');
    if (note) note.textContent = this._detectStatus;
    this._syncForm();
  }
}

if (!customElements.get(CARD_TAG)) {
  customElements.define(CARD_TAG, HourlyTemperatureRainCard);
}
if (!customElements.get(EDITOR_TAG)) {
  customElements.define(EDITOR_TAG, HourlyTemperatureRainCardEditor);
}

window.customCards = window.customCards || [];
if (!window.customCards.some((card) => card.type === CARD_TAG)) {
  window.customCards.push({
    type: CARD_TAG,
    name: '24-Hour Temperature & Rain Card',
    description: 'Dark-glass hourly forecast chart with a smooth temperature curve, high and low markers, rain chance bars, hourly rain amounts, and summary pills for 12 to 48 hours — fully editable in the UI.',
    preview: true,
    documentationURL: 'https://github.com/iBgeek/hourly-temperature-rain-card',
  });
}
