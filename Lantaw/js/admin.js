import { supabase } from './supabaseClient.js';
import {
  BUTUAN_CENTER,
  INCIDENT_TYPES,
  ALL_INCIDENT_TYPE_NAMES,
  getIncidentConfig,
} from './incidentMarkers.js';

const INCIDENT_EXPORT_PAGE_SIZE = 500;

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
  exportingCategories: new Set(),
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
  routePanel: document.getElementById('route-panel'),
  routeError: document.getElementById('route-error'),
  routeStatus: document.getElementById('route-status'),
  routeStart: document.getElementById('route-start'),
  routeDestination: document.getElementById('route-destination'),
  routeSummary: document.getElementById('route-summary'),
  routeDistance: document.getElementById('route-distance'),
  routeDuration: document.getElementById('route-duration'),
  clearRouteBtn: document.getElementById('clear-route-btn'),
};

// --- LEAFLET MAP (LAZY INITIALIZED WHEN DASHBOARD SHOWS) ---
let map = null;
let markerLayer = null;
let routeLayer = null;
let routeRequestId = 0;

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
  routeLayer = window.L.layerGroup().addTo(map);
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

function formatCoordinates(point) {
  return `${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}`;
}

function formatRouteDuration(seconds) {
  const totalMinutes = Math.round(seconds / 60);
  if (totalMinutes < 1) return 'Less than 1 minute';
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
  if (minutes === 0) return `${hours} ${hours === 1 ? 'hour' : 'hours'}`;
  return `${hours} ${hours === 1 ? 'hour' : 'hours'} ${minutes} ${
    minutes === 1 ? 'minute' : 'minutes'
  }`;
}

function formatRouteDistance(meters) {
  return `${(meters / 1000).toFixed(2)} km`;
}

function getPdfFieldValue(value) {
  if (value == null || String(value).trim() === '') return 'Not Available';
  return String(value);
}

function formatPdfDate(value) {
  if (value == null || String(value).trim() === '') return 'Not Available';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Not Available' : date.toLocaleString();
}

function formatPdfCoordinate(value) {
  if (value == null || String(value).trim() === '') return 'Not Available';
  const coordinate = Number(value);
  return Number.isFinite(coordinate) ? coordinate.toFixed(6) : 'Not Available';
}

async function fetchAllCategoryIncidents(category) {
  const incidents = [];
  let offset = 0;

  while (true) {
    const { data, error } = await supabase
      .from('incidents')
      .select('id, incident_type, description, created_at, status, latitude, longitude')
      .eq('incident_type', category)
      .order('created_at', { ascending: false })
      .order('id', { ascending: true })
      .range(offset, offset + INCIDENT_EXPORT_PAGE_SIZE - 1);

    if (error) throw error;
    if (!data) throw new Error('Supabase returned no incident data.');

    incidents.push(...data);
    if (data.length < INCIDENT_EXPORT_PAGE_SIZE) return incidents;
    offset += INCIDENT_EXPORT_PAGE_SIZE;
  }
}

function generateCategoryIncidentPdf(category, incidents) {
  const JsPDF = window.jspdf?.jsPDF;
  if (!JsPDF) throw new Error('jsPDF did not load.');

  const pdf = new JsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = 18;
  const contentWidth = pageWidth - margin * 2;
  const contentBottom = pageHeight - 17;
  let y = 18;

  pdf.setTextColor(24, 26, 42);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(22);
  pdf.text('LANTAW', margin, y);
  y += 7;

  pdf.setFontSize(10);
  pdf.text('BUTUAN CITY CDRRMD', margin, y);
  y += 6;
  pdf.setFontSize(13);
  pdf.text('EMERGENCY INCIDENT REPORTS', margin, y);
  y += 8;

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(10);
  pdf.text(`Emergency Category: ${category}`, margin, y);
  y += 5;
  pdf.text(`Total Number of Reports: ${incidents.length}`, margin, y);
  y += 5;
  pdf.text(`Date and Time Generated: ${new Date().toLocaleString()}`, margin, y);
  y += 5;

  pdf.setDrawColor(203, 213, 225);
  pdf.setLineWidth(0.4);
  pdf.line(margin, y, pageWidth - margin, y);
  y += 7;

  function addContinuationPage() {
    pdf.addPage();
    y = 18;
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(9);
    pdf.text(`LANTAW - ${category} Reports (continued)`, margin, y);
    y += 5;
    pdf.setDrawColor(203, 213, 225);
    pdf.line(margin, y, pageWidth - margin, y);
    y += 6;
  }

  function ensureSpace(height) {
    if (y + height > contentBottom) addContinuationPage();
  }

  function writeField(label, value) {
    ensureSpace(8);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8);
    pdf.text(`${label}:`, margin, y);
    y += 3.8;

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9);
    const lines = pdf.splitTextToSize(value, contentWidth);
    for (const line of lines) {
      ensureSpace(4.5);
      pdf.text(line, margin, y);
      y += 4.5;
    }
  }

  incidents.forEach((incident, index) => {
    ensureSpace(12);
    pdf.setDrawColor(226, 232, 240);
    pdf.line(margin, y, pageWidth - margin, y);
    y += 5;
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(10);
    pdf.text(`Incident Report ${index + 1}`, margin, y);
    y += 6;

    writeField('Incident Report ID', getPdfFieldValue(incident.id));
    writeField('Emergency Type', getPdfFieldValue(incident.incident_type));
    writeField('Incident Description', getPdfFieldValue(incident.description));
    writeField('Date and Time Reported', formatPdfDate(incident.created_at));
    writeField('Response Status', getPdfFieldValue(incident.status));
    writeField('Latitude', formatPdfCoordinate(incident.latitude));
    writeField('Longitude', formatPdfCoordinate(incident.longitude));
    y += 4;
  });

  const pageCount = pdf.getNumberOfPages();
  for (let page = 1; page <= pageCount; page += 1) {
    pdf.setPage(page);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(100, 116, 139);
    pdf.text(`Page ${page} of ${pageCount}`, pageWidth - margin, pageHeight - 8, {
      align: 'right',
    });
  }

  const localDate = new Date();
  const datePart = [
    localDate.getFullYear(),
    String(localDate.getMonth() + 1).padStart(2, '0'),
    String(localDate.getDate()).padStart(2, '0'),
  ].join('-');
  const safeCategory = category.replace(/[^a-z0-9-]/gi, '_');
  pdf.save(`Lantaw_${safeCategory}_Reports_${datePart}.pdf`);
}

async function handleCategoryPdfDownload(category) {
  if (!state.session || !supabase || state.exportingCategories.has(category)) return;

  state.exportingCategories.add(category);
  renderDashboard();

  try {
    const incidents = await fetchAllCategoryIncidents(category);
    if (!state.session) return;
    if (incidents.length === 0) {
      window.alert('No incident reports available for this category.');
      return;
    }
    generateCategoryIncidentPdf(category, incidents);
  } catch (error) {
    console.error(`Unable to download ${category} incident reports.`, error);
    window.alert('Unable to download reports. Please try again.');
  } finally {
    state.exportingCategories.delete(category);
    renderDashboard();
  }
}

function showRouteError(message) {
  dom.routeError.textContent = message;
  dom.routeError.classList.remove('hidden');
}

function clearRoute() {
  routeRequestId += 1;
  if (routeLayer) routeLayer.clearLayers();
  dom.routePanel.classList.add('hidden');
  dom.routeError.classList.add('hidden');
  dom.routeStatus.classList.add('hidden');
}

function getCurrentPosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('GPS is not available in this browser.'));
      return;
    }

    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({ lat: coords.latitude, lng: coords.longitude }),
      (error) => {
        const messages = {
          [error.PERMISSION_DENIED]: 'Location permission was denied. Allow location access in your browser and try again.',
          [error.POSITION_UNAVAILABLE]: 'Your current location is unavailable. Check your device GPS and try again.',
          [error.TIMEOUT]: 'The GPS request timed out. Move to an area with a clearer signal and try again.',
        };
        reject(new Error(messages[error.code] || 'Unable to get your current location.'));
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  });
}

function setRouteCoordinates(start, destination, incidentType) {
  dom.routeStart.textContent = formatCoordinates(start);
  dom.routeDestination.textContent = `${incidentType} — ${formatCoordinates(destination)}`;
}

function addRouteEndpointMarkers(start, destination, incidentType) {
  window.L.circleMarker([start.lat, start.lng], {
    radius: 9,
    color: '#ffffff',
    weight: 3,
    fillColor: '#2563eb',
    fillOpacity: 1,
  })
    .bindPopup(`Responder location<br>${formatCoordinates(start)}`)
    .addTo(routeLayer);

  window.L.circleMarker([destination.lat, destination.lng], {
    radius: 9,
    color: '#ffffff',
    weight: 3,
    fillColor: '#dc2626',
    fillOpacity: 1,
  })
    .bindPopup(`${escapeHtml(incidentType)} incident<br>${formatCoordinates(destination)}`)
    .addTo(routeLayer);
}

async function requestIncidentRoute(incident) {
  if (!state.session || !map) return;

  const requestId = ++routeRequestId;
  routeLayer.clearLayers();
  dom.routePanel.classList.remove('hidden');
  dom.routeError.classList.add('hidden');
  dom.routeStatus.textContent = 'Requesting your current GPS location…';
  dom.routeStatus.classList.remove('hidden');
  dom.routeStart.textContent = 'Locating…';
  dom.routeDestination.textContent = 'Not set';
  dom.routeSummary.textContent = 'Awaiting route';
  dom.routeDistance.textContent = '—';
  dom.routeDuration.textContent = '—';

  const destination = {
    lat: incident.latitude == null || String(incident.latitude).trim() === ''
      ? NaN
      : Number(incident.latitude),
    lng: incident.longitude == null || String(incident.longitude).trim() === ''
      ? NaN
      : Number(incident.longitude),
  };
  if (
    !Number.isFinite(destination.lat) ||
    !Number.isFinite(destination.lng) ||
    Math.abs(destination.lat) > 90 ||
    Math.abs(destination.lng) > 180
  ) {
    dom.routeStart.textContent = 'Not set';
    dom.routeDestination.textContent = 'Invalid destination coordinates';
    dom.routeStatus.classList.add('hidden');
    showRouteError('This incident has no valid destination coordinates, so a route cannot be created.');
    return;
  }
  dom.routeDestination.textContent = `${incident.incident_type} — ${formatCoordinates(destination)}`;

  try {
    const start = await getCurrentPosition();
    if (requestId !== routeRequestId) return;
    if (
      !Number.isFinite(start.lat) ||
      !Number.isFinite(start.lng) ||
      Math.abs(start.lat) > 90 ||
      Math.abs(start.lng) > 180
    ) {
      throw new Error('Your device returned an invalid GPS location. Try again.');
    }

    setRouteCoordinates(start, destination, incident.incident_type);
    addRouteEndpointMarkers(start, destination, incident.incident_type);
    dom.routeStatus.textContent = 'Finding a suggested driving route…';

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 20000);
    let response;
    try {
      const url = `https://router.project-osrm.org/route/v1/driving/${start.lng},${start.lat};${destination.lng},${destination.lat}?overview=full&geometries=geojson&steps=false`;
      response = await fetch(url, { signal: controller.signal });
    } catch (error) {
      if (requestId !== routeRequestId) return;
      if (error.name === 'AbortError') {
        throw new Error('The routing service took too long to respond. Please try again.');
      }
      throw new Error('Could not connect to the routing service. Check your network connection and try again.');
    } finally {
      window.clearTimeout(timeoutId);
    }
    if (requestId !== routeRequestId) return;
    if (!response.ok) {
      throw new Error('The routing service is temporarily unavailable. Please try again later.');
    }

    let result;
    try {
      result = await response.json();
    } catch {
      throw new Error('The routing service returned an unreadable response. Please try again later.');
    }
    if (requestId !== routeRequestId) return;
    if (result.code === 'NoRoute' || !result.routes?.length) {
      throw new Error('No drivable road route is available between your location and this incident.');
    }
    if (result.code !== 'Ok') {
      throw new Error('The routing service could not create a route. Please try again later.');
    }

    const route = result.routes[0];
    if (
      !route.geometry ||
      route.geometry.type !== 'LineString' ||
      !Array.isArray(route.geometry.coordinates) ||
      !Number.isFinite(route.distance) ||
      !Number.isFinite(route.duration)
    ) {
      throw new Error('The routing service returned incomplete route information. Please try again later.');
    }

    const routeLine = window.L.geoJSON(route.geometry, {
      style: { color: '#2563eb', weight: 6, opacity: 0.85 },
    }).addTo(routeLayer);
    map.fitBounds(routeLine.getBounds(), { padding: [40, 40], maxZoom: 16 });
    dom.routeSummary.textContent = 'Suggested driving route';
    dom.routeDistance.textContent = formatRouteDistance(route.distance);
    dom.routeDuration.textContent = formatRouteDuration(route.duration);
    dom.routeStatus.classList.add('hidden');
  } catch (error) {
    if (requestId !== routeRequestId) return;
    dom.routeStatus.classList.add('hidden');
    showRouteError(error.message);
  }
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

    const item = document.createElement('div');
    item.className = 'hazard-pill-item';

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

    item.appendChild(pill);

    if (isAuthed) {
      const isExporting = state.exportingCategories.has(type);
      const downloadButton = document.createElement('button');
      downloadButton.type = 'button';
      downloadButton.className = `hazard-download-btn hazard-download--${slug}`;
      downloadButton.textContent = isExporting ? 'Preparing PDF...' : 'PDF ↓';
      downloadButton.disabled = isExporting;
      downloadButton.setAttribute('aria-busy', String(isExporting));
      downloadButton.setAttribute('aria-label', `Download all ${type} incident reports as PDF`);
      downloadButton.title = `Download all ${type} incident reports as PDF`;
      downloadButton.addEventListener('click', (event) => {
        event.stopPropagation();
        handleCategoryPdfDownload(type);
      });
      item.appendChild(downloadButton);
    }

    dom.hazardPills.appendChild(item);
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

    if (isAuthed) {
      const routeButton = document.createElement('button');
      routeButton.type = 'button';
      routeButton.className = 'btn btn-xs btn-outline-primary incident-route-btn';
      routeButton.textContent = 'Navigate to Incident';
      routeButton.addEventListener('click', (event) => {
        event.stopPropagation();
        requestIncidentRoute(incident);
      });
      card.appendChild(routeButton);
    }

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
      clearRoute();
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

dom.clearRouteBtn.addEventListener('click', clearRoute);

dom.statusFilter.addEventListener('change', (e) => {
  state.filterStatus = e.target.value;
  renderDashboard();
});

dom.resetTypesBtn.addEventListener('click', () => {
  state.selectedTypes = new Set(ALL_INCIDENT_TYPE_NAMES);
  renderDashboard();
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