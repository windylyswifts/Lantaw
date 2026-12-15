import { supabase } from './supabaseClient.js';
import {
  BUTUAN_CENTER,
  INCIDENT_TYPES,
  ALL_INCIDENT_TYPE_NAMES,
  getIncidentConfig,
} from './incidentMarkers.js';

// --- APPLICATION STATE ---
const state = {
  session: null,
  authLoading: true,
  dataLoading: true,
  dbError: false,
  showLoginView: false,
  incidents: [],
  filterStatus: 'All',
  selectedTypes: new Set(ALL_INCIDENT_TYPE_NAMES),
  focusedIncidentId: null,
  updatingId: null,
  isLoggingIn: false,
  weatherOpen: false,
  weatherLoading: false,
  weatherData: null,
  weatherError: '',
  weatherLocation: {
    name: 'Butuan City',
    latitude: 8.9500,
    longitude: 125.5436,
  },
};

// --- DOM REFERENCES ---
const dom = {
  dbErrorView: document.getElementById('db-error-view'),
  loadingView: document.getElementById('loading-view'),
  loginView: document.getElementById('login-view'),
  dashboardView: document.getElementById('dashboard-view'),

  backToMapBtn: document.getElementById('back-to-map-btn'),
  loginForm: document.getElementById('login-form'),
  loginEmail: document.getElementById('login-email'),
  loginPassword: document.getElementById('login-password'),
  loginSubmitBtn: document.getElementById('login-submit-btn'),
  loginErrorAlert: document.getElementById('login-error-alert'),
  loginErrorMessage: document.getElementById('login-error-message'),

  dashboardTitle: document.getElementById('dashboard-title'),
  headerReportLink: document.getElementById('header-report-link'),
  headerResponderBtn: document.getElementById('header-responder-btn'),
  headerLogoutBtn: document.getElementById('header-logout-btn'),
  dispatchBanner: document.getElementById('dispatch-banner'),

  statActive: document.getElementById('stat-active'),
  statPending: document.getElementById('stat-pending'),
  statDispatched: document.getElementById('stat-dispatched'),
  statusFilter: document.getElementById('status-filter'),
  resetTypesBtn: document.getElementById('reset-types-btn'),
  hazardPills: document.getElementById('hazard-pills'),
  feedList: document.getElementById('feed-list'),
  headerWeatherBtn: document.getElementById('header-weather-btn'),
  weatherPanel: document.getElementById('weather-panel'),
  weatherCloseBtn: document.getElementById('weather-close-btn'),
  weatherRefreshBtn: document.getElementById('weather-refresh-btn'),
  weatherLocationSearch: document.getElementById('weather-location-search'),
  weatherLocationSearchBtn: document.getElementById('weather-location-search-btn'),
  weatherLocationResults: document.getElementById('weather-location-results'),
  weatherContent: document.getElementById('weather-content'),
};

// --- LEAFLET MAP (LAZY INITIALIZED WHEN DASHBOARD SHOWS) ---
let map = null;
let markerLayer = null;

function ensureMapInitialized() {
  if (map) {
    map.invalidateSize();
    return;
  }

  map = window.L.map('admin-map', {
    center: [BUTUAN_CENTER.lat, BUTUAN_CENTER.lng],
    zoom: 13,
  });

  window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; OpenStreetMap',
  }).addTo(map);

  markerLayer = window.L.layerGroup().addTo(map);
}

// --- HELPERS ---
function escapeHtml(value) {
  if (value == null) return '';
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatTimestamp(isoString) {
  if (!isoString) return '';
  return new Date(isoString).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatManilaDate(isoString, options) {
  if (!isoString) return 'Unavailable';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return 'Unavailable';
  return date.toLocaleString('en-PH', { ...options, timeZone: 'Asia/Manila' });
}

function weatherCodeInfo(code) {
  const value = Number(code);
  if (value === 0) return { description: 'Clear sky', icon: '☀️' };
  if (value === 1) return { description: 'Mainly clear', icon: '🌤️' };
  if (value === 2) return { description: 'Partly cloudy', icon: '⛅' };
  if (value === 3) return { description: 'Overcast', icon: '☁️' };
  if (value === 45 || value === 48) return { description: 'Foggy', icon: '🌫️' };
  if (value === 51 || value === 53 || value === 55) return { description: 'Drizzle', icon: '🌦️' };
  if (value === 56 || value === 57) return { description: 'Freezing drizzle', icon: '🌧️' };
  if (value === 61 || value === 63 || value === 65) return { description: 'Rain', icon: '🌧️' };
  if (value === 66 || value === 67) return { description: 'Freezing rain', icon: '🌧️' };
  if (value === 71 || value === 73 || value === 75) return { description: 'Snowfall', icon: '❄️' };
  if (value === 77) return { description: 'Snow grains', icon: '❄️' };
  if (value === 80 || value === 81 || value === 82) return { description: 'Rain showers', icon: '🌦️' };
  if (value === 85 || value === 86) return { description: 'Snow showers', icon: '🌨️' };
  if (value === 95) return { description: 'Thunderstorm', icon: '⛈️' };
  if (value === 96 || value === 99) return { description: 'Thunderstorm with hail', icon: '⛈️' };
  return { description: 'Weather unavailable', icon: '🌡️' };
}

function finiteValue(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function computeFilteredData() {
  const typeCounts = Object.fromEntries(ALL_INCIDENT_TYPE_NAMES.map((t) => [t, 0]));
  const statusCounts = { Pending: 0, Dispatched: 0 };
  const displayedIncidents = [];

  for (const inc of state.incidents) {
    if (Object.hasOwn(statusCounts, inc.status)) {
      statusCounts[inc.status] += 1;
    }

    const matchesStatus =
      state.filterStatus === 'All' || inc.status === state.filterStatus;
    if (!matchesStatus) continue;

    if (Object.hasOwn(typeCounts, inc.incident_type)) {
      typeCounts[inc.incident_type] += 1;
    }

    if (state.selectedTypes.has(inc.incident_type)) {
      displayedIncidents.push(inc);
    }
  }

  return { displayedIncidents, typeCounts, statusCounts };
}

// --- RENDERING ---
function renderViewState() {
  dom.dbErrorView.classList.add('hidden');
  dom.loadingView.classList.add('hidden');
  dom.loginView.classList.add('hidden');
  dom.dashboardView.classList.add('hidden');

  if (state.dbError) {
    dom.dbErrorView.classList.remove('hidden');
    return;
  }

  if (state.authLoading || state.dataLoading) {
    dom.loadingView.classList.remove('hidden');
    return;
  }

  if (state.showLoginView && !state.session) {
    dom.loginView.classList.remove('hidden');
    return;
  }

  dom.dashboardView.classList.remove('hidden');
  ensureMapInitialized();
  renderDashboard();
}

function renderDashboard() {
  const isAuthed = Boolean(state.session);

  // Header & Responder Controls
  dom.dashboardTitle.textContent = isAuthed ? 'Command Center' : 'Live Incident Map';
  dom.headerReportLink.classList.toggle('hidden', isAuthed);
  dom.headerResponderBtn.classList.toggle('hidden', isAuthed);
  dom.headerLogoutBtn.classList.toggle('hidden', !isAuthed);
  dom.dispatchBanner.classList.toggle('hidden', !isAuthed);
  dom.headerWeatherBtn.classList.toggle('hidden', !isAuthed);

  const showWeather = isAuthed && state.weatherOpen;
  dom.weatherPanel.classList.toggle('hidden', !showWeather);
  document.querySelector('.controls-panel').classList.toggle('hidden', showWeather);
  dom.feedList.classList.toggle('hidden', showWeather);
  dom.dispatchBanner.classList.toggle('hidden', !isAuthed || showWeather);

  const { displayedIncidents, typeCounts, statusCounts } = computeFilteredData();
  const isTypeFiltered = state.selectedTypes.size < ALL_INCIDENT_TYPE_NAMES.length;

  // Telemetry Counters & Status Dropdown Counts
  dom.statActive.textContent = state.incidents.length;
  dom.statPending.textContent = statusCounts.Pending;
  dom.statDispatched.textContent = statusCounts.Dispatched;

  dom.statusFilter.options[0].textContent = `Status: All Active Reports (${state.incidents.length})`;
  dom.statusFilter.options[1].textContent = `Status: Pending Only (${statusCounts.Pending})`;
  dom.statusFilter.options[2].textContent = `Status: Dispatched Only (${statusCounts.Dispatched})`;
  dom.statusFilter.value = state.filterStatus;

  // Hazard Pills
  dom.resetTypesBtn.classList.toggle('hidden', !isTypeFiltered);
  dom.hazardPills.innerHTML = '';

  INCIDENT_TYPES.forEach(({ type, slug }) => {
    const isActive = state.selectedTypes.has(type);
    const count = typeCounts[type] ?? 0;

    const pill = document.createElement('button');
    pill.type = 'button';
    pill.className = `hazard-pill pill--${slug}${isActive ? ' active' : ''}`;
    pill.setAttribute('aria-pressed', String(isActive));
    pill.innerHTML = `
      <span class="dot dot-sm dot--${slug}"></span>
      <span>${escapeHtml(type)}</span>
      <span style="opacity: 0.75; font-weight: 600;">(${count})</span>
    `;

    pill.addEventListener('click', () => {
      if (state.selectedTypes.size === ALL_INCIDENT_TYPE_NAMES.length) {
        state.selectedTypes = new Set([type]);
      } else {
        const next = new Set(state.selectedTypes);
        if (next.has(type)) {
          next.delete(type);
          state.selectedTypes =
            next.size === 0 ? new Set(ALL_INCIDENT_TYPE_NAMES) : next;
        } else {
          next.add(type);
          state.selectedTypes = next;
        }
      }
      renderDashboard();
    });

    dom.hazardPills.appendChild(pill);
  });

  // Map Markers
  markerLayer.clearLayers();
  displayedIncidents.forEach((incident) => {
    if (!Number.isFinite(incident.latitude) || !Number.isFinite(incident.longitude)) {
      return;
    }

    const { icon, slug } = getIncidentConfig(incident.incident_type);
    const desc = incident.description || '';
    const shortDesc = desc.length > 80 ? `${desc.slice(0, 80)}...` : desc;
    const badgeClass =
      incident.status === 'Pending' ? 'status-badge--pending' : 'status-badge--dispatched';

    const popupHtml = `
      <div style="min-width: 160px; display: flex; flex-direction: column; gap: 0.25rem;">
        <div style="display: flex; align-items: center; justify-content: space-between; gap: 0.5rem;">
          <span style="font-weight: 700; font-size: 0.875rem; display: flex; align-items: center; gap: 0.375rem;">
            <span class="dot dot-sm dot--${slug}"></span>
            ${escapeHtml(incident.incident_type)}
          </span>
          <span class="status-badge ${badgeClass}">${escapeHtml(incident.status)}</span>
        </div>
        <div style="font-size: 0.75rem; opacity: 0.85; line-height: 1.35;">
          ${escapeHtml(shortDesc)}
        </div>
        <div style="font-size: 0.625rem; opacity: 0.6; padding-top: 0.125rem;">
          ${escapeHtml(formatTimestamp(incident.created_at))}
        </div>
      </div>
    `;

    window.L.marker([incident.latitude, incident.longitude], { icon })
      .bindPopup(popupHtml)
      .addTo(markerLayer);
  });

  // Incident Feed Cards
  dom.feedList.innerHTML = '';

  if (displayedIncidents.length === 0) {
    const emptyState = document.createElement('div');
    emptyState.style.cssText = 'text-align: center; padding: 2.5rem 0;';

    const label = state.filterStatus === 'All' ? 'active' : state.filterStatus.toLowerCase();
    emptyState.innerHTML = `
      <p style="margin: 0 0 0.5rem; font-size: 0.875rem; opacity: 0.6;">
        No matching ${escapeHtml(label)} incidents found.
      </p>
    `;

    if (isTypeFiltered) {
      const resetBtn = document.createElement('button');
      resetBtn.type = 'button';
      resetBtn.className = 'btn btn-xs btn-outline-primary';
      resetBtn.textContent = 'Reset Hazard Filter';
      resetBtn.addEventListener('click', () => {
        state.selectedTypes = new Set(ALL_INCIDENT_TYPE_NAMES);
        renderDashboard();
      });
      emptyState.appendChild(resetBtn);
    }

    dom.feedList.appendChild(emptyState);
    return;
  }

  displayedIncidents.forEach((incident) => {
    const { slug } = getIncidentConfig(incident.incident_type);
    const isFocused = state.focusedIncidentId === incident.id;

    const card = document.createElement('article');
    card.className = `incident-card border-l--${slug}${isFocused ? ' focused' : ''}`;

    card.addEventListener('click', () => {
      state.focusedIncidentId = incident.id;
      if (
        map &&
        Number.isFinite(incident.latitude) &&
        Number.isFinite(incident.longitude)
      ) {
        map.flyTo(
          [incident.latitude, incident.longitude],
          Math.max(map.getZoom(), 16),
          { animate: true }
        );
      }
      renderDashboard();
    });

    const topRow = document.createElement('div');
    topRow.className = 'incident-card-top';
    topRow.innerHTML = `
      <h3 class="incident-card-title">
        <span class="dot dot--${slug}"></span>
        <span>${escapeHtml(incident.incident_type)}</span>
      </h3>
    `;

    if (isAuthed) {
      const select = document.createElement('select');
      select.disabled = state.updatingId === incident.id;
      select.className = `select select-xs ${
        incident.status === 'Pending'
          ? 'status-select--pending'
          : 'status-select--dispatched'
      }`;
      select.innerHTML = `
        <option value="Pending">Pending</option>
        <option value="Dispatched">Dispatched</option>
        <option value="Resolved">Mark Resolved</option>
      `;
      select.value = incident.status;

      select.addEventListener('click', (e) => e.stopPropagation());
      select.addEventListener('change', (e) =>
        handleStatusChange(incident.id, e.target.value)
      );
      topRow.appendChild(select);
    } else {
      const badge = document.createElement('span');
      badge.className = `status-badge ${
        incident.status === 'Pending'
          ? 'status-badge--pending'
          : 'status-badge--dispatched'
      }`;
      badge.textContent = incident.status;
      topRow.appendChild(badge);
    }

    card.appendChild(topRow);

    const descEl = document.createElement('p');
    descEl.className = 'incident-desc';
    descEl.textContent = incident.description || '';
    card.appendChild(descEl);

    if (isAuthed && incident.contact_number) {
      const contactWrap = document.createElement('div');
      contactWrap.addEventListener('click', (e) => e.stopPropagation());
      contactWrap.innerHTML = `
        <a href="tel:${escapeHtml(incident.contact_number)}" class="reporter-link">
          <span>Call Reporter:</span>
          <span style="font-family: ui-monospace, monospace;">${escapeHtml(incident.contact_number)}</span>
        </a>
      `;
      card.appendChild(contactWrap);
    }

    if (incident.image_url) {
      const img = document.createElement('img');
      img.src = incident.image_url;
      img.alt = 'Incident proof';
      img.loading = 'lazy';
      img.className = 'incident-photo';
      card.appendChild(img);
    }

    const meta = document.createElement('div');
    meta.className = 'incident-meta';
    const latStr = Number.isFinite(incident.latitude) ? incident.latitude.toFixed(4) : '—';
    const lngStr = Number.isFinite(incident.longitude) ? incident.longitude.toFixed(4) : '—';
    meta.innerHTML = `
      <span style="font-family: ui-monospace, monospace;">${latStr}, ${lngStr}</span>
      <span>${escapeHtml(formatTimestamp(incident.created_at))}</span>
    `;
    card.appendChild(meta);

    dom.feedList.appendChild(card);
  });
}

function renderWeather() {
  if (state.weatherLoading) {
    dom.weatherContent.innerHTML = `
      <div class="weather-loading">
        <span class="spinner"></span>
        Loading live weather information...
      </div>
    `;
    return;
  }

  if (state.weatherError) {
    dom.weatherContent.innerHTML = `
      <div class="weather-error">
        <div>
          <strong>Weather data unavailable</strong>
          <div style="margin-top:0.25rem;">${escapeHtml(state.weatherError)}</div>
        </div>
      </div>
    `;
    return;
  }

  if (!state.weatherData) return;

  const data = state.weatherData;
  const current = data.current || {};
  const daily = data.daily || {};
  const currentCode = weatherCodeInfo(current.weather_code);
  const location = state.weatherLocation;
  const fetchedAt = data.fetchedAt ? new Date(data.fetchedAt) : null;
  const stale = !fetchedAt || Number.isNaN(fetchedAt.getTime()) ||
    Date.now() - fetchedAt.getTime() > 30 * 60 * 1000;

  const dayCards = (daily.time || []).slice(0, 7).map((time, index) => {
    const code = daily.weather_code?.[index];
    const condition = weatherCodeInfo(code);
    const date = new Date(`${time}T00:00:00`);
    const dayName = formatManilaDate(time, { weekday: 'short' });
    const dateName = formatManilaDate(time, { month: 'short', day: 'numeric' });
    const max = daily.temperature_2m_max?.[index];
    const min = daily.temperature_2m_min?.[index];
    const precipitation = daily.precipitation_probability_max?.[index];
    const rain = daily.rain_sum?.[index];
    const wind = daily.wind_speed_10m_max?.[index];

    return `
      <article class="weather-day-card">
        <div class="weather-day-top">
          <div>
            <div class="weather-day-name">${escapeHtml(dayName)}</div>
            <div class="weather-day-date">${escapeHtml(dateName)}</div>
          </div>
          <span class="weather-day-icon" title="${escapeHtml(condition.description)}">${condition.icon}</span>
        </div>
        <p class="weather-day-condition">${escapeHtml(condition.description)}</p>
        <div class="weather-temp-range">
          ${finiteValue(max) ? `${Math.round(max)}°C` : '—'}
          <span class="weather-temp-low">${finiteValue(min) ? ` / Low ${Math.round(min)}°C` : ''}</span>
        </div>
        <div class="weather-day-details">
          <span>Precipitation: ${finiteValue(precipitation) ? `${Math.round(precipitation)}%` : 'Unavailable'}</span>
          <span>Rainfall: ${finiteValue(rain) ? `${rain.toFixed(1)} mm` : 'Unavailable'}</span>
          <span>Wind max: ${finiteValue(wind) ? `${Math.round(wind)} km/h` : 'Unavailable'}</span>
        </div>
      </article>
    `;
  }).join('');

  const currentTemp = finiteValue(current.temperature_2m)
    ? `${Math.round(current.temperature_2m)}°C`
    : 'Unavailable';
  const windSpeed = finiteValue(current.wind_speed_10m)
    ? `${Math.round(current.wind_speed_10m)} km/h`
    : 'Unavailable';
  const precipitation = finiteValue(current.precipitation)
    ? `${current.precipitation.toFixed(1)} mm`
    : 'Unavailable';

  document.querySelector('.weather-panel-title').textContent =
    `${location.name} Weather`;

  dom.weatherContent.innerHTML = `
    <article class="weather-current-card">
      <div class="weather-current-icon">${currentCode.icon}</div>
      <div>
        <div class="weather-temp">${currentTemp}</div>
        <div class="weather-condition">${escapeHtml(currentCode.description)}</div>
        <div class="weather-location-name">${escapeHtml(location.name)}, Philippines</div>
      </div>
      <div class="weather-metrics">
        <div class="weather-metric">
          <span class="weather-metric-label">Wind</span>
          <span class="weather-metric-value">${windSpeed}</span>
        </div>
        <div class="weather-metric">
          <span class="weather-metric-label">Precipitation</span>
          <span class="weather-metric-value">${precipitation}</span>
        </div>
      </div>
    </article>
    <div class="weather-updated">
      <span>${stale ? 'Update may be outdated' : 'Latest successful update'}</span>
      <strong>${formatManilaDate(data.fetchedAt, { dateStyle: 'medium', timeStyle: 'short' })}</strong>
    </div>
    <h3 class="weather-section-heading">Next 7 Days</h3>
    ${dayCards ? `<div class="weather-daily-grid">${dayCards}</div>` : '<div class="weather-error">Daily forecast data is unavailable.</div>'}
    <p class="weather-disclaimer">Forecast data is provided by Open-Meteo and is informational, not a guaranteed prediction.</p>
  `;
}

async function fetchWeather(force = false) {
  if (state.weatherLoading) return;

  const location = state.weatherLocation;
  const cacheKey = `lantaw-open-meteo-${location.latitude}-${location.longitude}`;

  if (!force) {
    try {
      const cached = JSON.parse(localStorage.getItem(cacheKey));
      if (cached?.fetchedAt && Date.now() - new Date(cached.fetchedAt).getTime() < 10 * 60 * 1000) {
        state.weatherData = cached;
        state.weatherError = '';
        renderWeather();
        return;
      }
    } catch {
      localStorage.removeItem(cacheKey);
    }
  }

  state.weatherLoading = true;
  state.weatherError = '';
  renderWeather();

  const params = new URLSearchParams({
    latitude: String(location.latitude),
    longitude: String(location.longitude),
    current: 'temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,rain,weather_code,wind_speed_10m,wind_direction_10m',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,rain_sum,wind_speed_10m_max',
    timezone: 'Asia/Manila',
    forecast_days: '7',
    temperature_unit: 'celsius',
    wind_speed_unit: 'kmh',
    precipitation_unit: 'mm',
  });

  try {
    const response = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`, {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    const payload = await response.json();
    if (!response.ok) {
      throw new Error(payload.reason || `Weather service returned HTTP ${response.status}.`);
    }
    if (!payload?.current || !Array.isArray(payload?.daily?.time)) {
      throw new Error('The weather service returned incomplete forecast data.');
    }

    const data = {
      current: payload.current,
      daily: payload.daily,
      fetchedAt: new Date().toISOString(),
    };
    state.weatherData = data;
    localStorage.setItem(cacheKey, JSON.stringify(data));
  } catch (error) {
    state.weatherError = error instanceof Error
      ? error.message
      : 'Unable to retrieve weather data.';
  } finally {
    state.weatherLoading = false;
    renderWeather();
  }
}

async function searchWeatherLocations() {
  const query = dom.weatherLocationSearch.value.trim();
  if (query.length < 2) {
    dom.weatherLocationResults.innerHTML = '<span class="weather-location-label">Enter at least 2 characters</span>';
    return;
  }

  dom.weatherLocationResults.innerHTML = '<span class="weather-location-label">Searching...</span>';
  try {
    const params = new URLSearchParams({
      name: query,
      count: '8',
      language: 'en',
      format: 'json',
    });
    const response = await fetch(`https://geocoding-api.open-meteo.com/v1/search?${params}`);
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.reason || 'Location search failed.');

    const results = (payload.results || []).filter((item) =>
      item.country_code === 'PH'
    );

    dom.weatherLocationResults.innerHTML = '';
    if (results.length === 0) {
      dom.weatherLocationResults.innerHTML = '<span class="weather-location-label">No Philippine locations found</span>';
      return;
    }

    results.forEach((item) => {
      const nameParts = [item.name, item.admin1, item.admin2].filter(Boolean);
      const label = [...new Set(nameParts)].join(', ');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'weather-location-option';
      button.textContent = label;
      button.addEventListener('click', () => {
        state.weatherLocation = {
          name: item.name,
          latitude: item.latitude,
          longitude: item.longitude,
        };
        state.weatherData = null;
        dom.weatherLocationSearch.value = item.name;
        dom.weatherLocationResults.innerHTML = '';
        fetchWeather(true);
      });
      dom.weatherLocationResults.appendChild(button);
    });
  } catch (error) {
    dom.weatherLocationResults.innerHTML =
      `<span class="weather-location-label">${escapeHtml(error instanceof Error ? error.message : 'Location search unavailable')}</span>`;
  }
}

// --- SUPABASE ACTIONS & REALTIME ---
async function handleStatusChange(id, newStatus) {
  if (!supabase || state.updatingId === id) return;
  state.updatingId = id;
  renderDashboard();

  const { error } = await supabase
    .from('incidents')
    .update({ status: newStatus })
    .eq('id', id);

  state.updatingId = null;
  if (error) {
    alert('Failed to update status. Please try again.');
  }
  renderDashboard();
}

async function initApp() {
  if (!supabase) {
    state.dbError = true;
    state.authLoading = false;
    state.dataLoading = false;
    renderViewState();
    return;
  }

  // 1. Auth Lifecycle
  const {
    data: { session: currentSession },
  } = await supabase.auth.getSession();
  state.session = currentSession;
  state.authLoading = false;
  renderViewState();

  supabase.auth.onAuthStateChange((_event, updatedSession) => {
    state.session = updatedSession;
    if (updatedSession) {
      state.showLoginView = false;
    } else {
      state.weatherOpen = false;
      state.weatherData = null;
      state.weatherError = '';
    }
    renderViewState();
  });

  // 2. Initial Incidents Fetch
  const { data, error } = await supabase
    .from('incidents')
    .select('*')
    .neq('status', 'Resolved')
    .order('created_at', { ascending: false });

  if (error) {
    state.dbError = true;
  } else if (data) {
    state.incidents = data;
  }
  state.dataLoading = false;
  renderViewState();

  // 3. Realtime Postgres Changes Subscription
  supabase
    .channel('public:incidents')
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'incidents' },
      (payload) => {
        if (payload.new.status === 'Resolved') return;
        if (!state.incidents.some((inc) => inc.id === payload.new.id)) {
          state.incidents = [payload.new, ...state.incidents];
          renderDashboard();
        }
      }
    )
    .on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'incidents' },
      (payload) => {
        if (payload.new.status === 'Resolved') {
          state.incidents = state.incidents.filter((inc) => inc.id !== payload.new.id);
        } else {
          const exists = state.incidents.some((inc) => inc.id === payload.new.id);
          state.incidents = exists
            ? state.incidents.map((inc) => (inc.id === payload.new.id ? payload.new : inc))
            : [payload.new, ...state.incidents];
        }
        renderDashboard();
      }
    )
    .on(
      'postgres_changes',
      { event: 'DELETE', schema: 'public', table: 'incidents' },
      (payload) => {
        state.incidents = state.incidents.filter((inc) => inc.id !== payload.old.id);
        renderDashboard();
      }
    )
    .subscribe();

  window.setInterval(() => {
    if (state.session && state.weatherOpen) {
      fetchWeather(true);
    }
  }, 15 * 60 * 1000);
}

// --- UI EVENT LISTENERS ---
dom.headerResponderBtn.addEventListener('click', () => {
  state.showLoginView = true;
  renderViewState();
});

dom.backToMapBtn.addEventListener('click', () => {
  state.showLoginView = false;
  dom.loginErrorAlert.classList.add('hidden');
  renderViewState();
});

dom.headerLogoutBtn.addEventListener('click', async () => {
  if (!supabase) return;
  await supabase.auth.signOut();
});

dom.statusFilter.addEventListener('change', (e) => {
  state.filterStatus = e.target.value;
  renderDashboard();
});

dom.resetTypesBtn.addEventListener('click', () => {
  state.selectedTypes = new Set(ALL_INCIDENT_TYPE_NAMES);
  renderDashboard();
});

dom.headerWeatherBtn.addEventListener('click', () => {
  state.weatherOpen = true;
  renderDashboard();
  fetchWeather();
});

dom.weatherCloseBtn.addEventListener('click', () => {
  state.weatherOpen = false;
  renderDashboard();
});

dom.weatherRefreshBtn.addEventListener('click', () => {
  fetchWeather(true);
});

dom.weatherLocationSearchBtn.addEventListener('click', searchWeatherLocations);

dom.weatherLocationSearch.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    searchWeatherLocations();
  }
});

dom.loginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (state.isLoggingIn) return;

  if (!supabase) {
    dom.loginErrorMessage.textContent = 'Database connection missing.';
    dom.loginErrorAlert.classList.remove('hidden');
    return;
  }

  state.isLoggingIn = true;
  dom.loginErrorAlert.classList.add('hidden');
  dom.loginSubmitBtn.disabled = true;
  dom.loginSubmitBtn.innerHTML = `<span class="spinner"></span> Authenticating...`;

  const { data, error: authError } = await supabase.auth.signInWithPassword({
    email: dom.loginEmail.value.trim(),
    password: dom.loginPassword.value,
  });

  state.isLoggingIn = false;
  dom.loginSubmitBtn.disabled = false;
  dom.loginSubmitBtn.textContent = 'Sign In to Command Center';

  if (authError) {
    dom.loginErrorMessage.textContent = authError.message;
    dom.loginErrorAlert.classList.remove('hidden');
  } else {
    dom.loginEmail.value = '';
    dom.loginPassword.value = '';
    state.session = data.session;
    state.showLoginView = false;
    renderViewState();
  }
});

// --- BOOTSTRAP ---
initApp();