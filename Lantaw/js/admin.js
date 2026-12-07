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