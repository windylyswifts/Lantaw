import { supabase } from './supabaseClient.js';
import {
  BUTUAN_CENTER,
  INCIDENT_TYPES,
  getIncidentConfig,
} from './incidentMarkers.js';

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

// --- APPLICATION STATE ---
const state = {
  incidentType: 'Flood',
  location: { lat: null, lng: null },
  locationSource: null, // 'gps' | 'manual' | null
  locatingGps: false,
  gpsRequestId: 0,
  imageFile: null,
  imagePreviewUrl: null,
  isSubmitting: false,
};

// --- DOM REFERENCES ---
const dom = {
  form: document.getElementById('incident-form'),
  categoryGrid: document.getElementById('category-grid'),
  coordsBadge: document.getElementById('coords-badge'),
  mapOverlayTip: document.getElementById('map-overlay-tip'),
  gpsBtn: document.getElementById('gps-btn'),
  descriptionInput: document.getElementById('description'),
  contactInput: document.getElementById('contact_number'),
  imageInput: document.getElementById('image-upload'),
  previewBox: document.getElementById('image-preview-box'),
  previewImg: document.getElementById('image-preview-img'),
  removeImageBtn: document.getElementById('remove-image-btn'),
  submitBtn: document.getElementById('submit-btn'),
  errorAlert: document.getElementById('error-alert'),
  errorMessage: document.getElementById('error-message'),
  successAlert: document.getElementById('success-alert'),
};

// --- LEAFLET MAP INITIALIZATION ---
const map = window.L.map('report-map', {
  center: [BUTUAN_CENTER.lat, BUTUAN_CENTER.lng],
  zoom: 13,
  scrollWheelZoom: true,
});

window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
  attribution: '&copy; OpenStreetMap',
}).addTo(map);

let activeMarker = null;

// --- HELPERS ---
function hasValidLocation() {
  return Number.isFinite(state.location.lat) && Number.isFinite(state.location.lng);
}

function setError(message) {
  if (!message) {
    dom.errorAlert.classList.add('hidden');
    dom.errorMessage.textContent = '';
    return;
  }
  dom.errorMessage.textContent = message;
  dom.errorAlert.classList.remove('hidden');
  dom.successAlert.classList.add('hidden');
}

function setSuccess(visible) {
  if (visible) {
    dom.successAlert.classList.remove('hidden');
    dom.errorAlert.classList.add('hidden');
  } else {
    dom.successAlert.classList.add('hidden');
  }
}

function syncLocationUI() {
  const valid = hasValidLocation();

  if (valid) {
    dom.coordsBadge.textContent = `${state.location.lat.toFixed(5)}, ${state.location.lng.toFixed(5)}`;
    dom.coordsBadge.classList.add('locked');
    dom.mapOverlayTip.classList.add('hidden');
  } else {
    dom.coordsBadge.textContent = 'No pin placed';
    dom.coordsBadge.classList.remove('locked');
    dom.mapOverlayTip.classList.remove('hidden');
  }

  dom.gpsBtn.disabled = state.locatingGps;
  dom.gpsBtn.classList.remove('btn-success', 'btn-info-outline');

  if (state.locatingGps) {
    dom.gpsBtn.classList.add('btn-info-outline');
    dom.gpsBtn.innerHTML = `<span class="spinner"></span> Acquiring GPS Signal...`;
  } else if (valid) {
    dom.gpsBtn.classList.add('btn-success');
    dom.gpsBtn.textContent =
      state.locationSource === 'gps'
        ? 'GPS Locked ✓ (Tap to Re-center)'
        : 'Map Pin Set ✓ (Tap to Use GPS)';
  } else {
    dom.gpsBtn.classList.add('btn-info-outline');
    dom.gpsBtn.textContent = 'Use My Current GPS Location';
  }
}

function syncMapMarker() {
  const valid = hasValidLocation();
  const icon = getIncidentConfig(state.incidentType).icon;

  if (!valid) {
    if (activeMarker) {
      map.removeLayer(activeMarker);
      activeMarker = null;
    }
    return;
  }

  if (!activeMarker) {
    activeMarker = window.L.marker([state.location.lat, state.location.lng], {
      icon,
      draggable: true,
    }).addTo(map);

    activeMarker.on('dragend', () => {
      const { lat, lng } = activeMarker.getLatLng();
      selectManualLocation({ lat, lng });
    });
  } else {
    activeMarker.setLatLng([state.location.lat, state.location.lng]);
    activeMarker.setIcon(icon);
  }
}

function selectManualLocation(coords) {
  state.gpsRequestId += 1;
  state.locatingGps = false;
  state.location = { lat: coords.lat, lng: coords.lng };
  state.locationSource = 'manual';

  setError(null);
  setSuccess(false);
  syncLocationUI();
  syncMapMarker();
}

function clearImage() {
  if (state.imagePreviewUrl) {
    URL.revokeObjectURL(state.imagePreviewUrl);
    state.imagePreviewUrl = null;
  }
  state.imageFile = null;
  dom.imageInput.value = '';
  dom.previewImg.src = '';
  dom.previewBox.classList.add('hidden');
}

function setSubmitting(loading) {
  state.isSubmitting = loading;
  dom.submitBtn.disabled = loading;
  dom.submitBtn.innerHTML = loading
    ? `<span class="spinner"></span> Transmitting Report...`
    : 'Submit Incident Report';
}

// --- STEP 1: CATEGORY BUTTONS ---
function renderCategoryButtons() {
  dom.categoryGrid.innerHTML = '';

  INCIDENT_TYPES.forEach(({ type, hint, slug }) => {
    const isSelected = state.incidentType === type;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `category-btn${isSelected ? ' selected' : ''}`;
    btn.setAttribute('aria-pressed', String(isSelected));
    btn.innerHTML = `
      <div class="category-btn-title">
        <span class="dot dot--${slug}"></span>
        <span>${type}</span>
      </div>
      <div class="category-btn-hint">${hint}</div>
    `;

    btn.addEventListener('click', () => {
      state.incidentType = type;
      setSuccess(false);
      renderCategoryButtons();
      syncMapMarker();
    });

    dom.categoryGrid.appendChild(btn);
  });
}

// --- EVENT LISTENERS ---
map.on('click', (e) => {
  selectManualLocation({ lat: e.latlng.lat, lng: e.latlng.lng });
});

dom.gpsBtn.addEventListener('click', () => {
  setError(null);
  setSuccess(false);

  if (!navigator.geolocation) {
    setError('GPS is not supported by your browser. Tap directly on the map to place a pin.');
    return;
  }

  const requestId = ++state.gpsRequestId;
  state.locatingGps = true;
  syncLocationUI();

  navigator.geolocation.getCurrentPosition(
    (position) => {
      if (requestId !== state.gpsRequestId) return;

      const coords = {
        lat: position.coords.latitude,
        lng: position.coords.longitude,
      };

      state.location = coords;
      state.locationSource = 'gps';
      state.locatingGps = false;

      syncLocationUI();
      syncMapMarker();

      const targetZoom = Math.max(map.getZoom(), 16);
      map.flyTo([coords.lat, coords.lng], targetZoom, { animate: true });
    },
    () => {
      if (requestId !== state.gpsRequestId) return;
      state.locatingGps = false;
      syncLocationUI();
      setError('Unable to access GPS. Tap anywhere on the map below to pin the exact incident spot.');
    },
    { enableHighAccuracy: true, timeout: 10000 }
  );
});

dom.descriptionInput.addEventListener('input', () => setSuccess(false));
dom.contactInput.addEventListener('input', () => setSuccess(false));

dom.imageInput.addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  if (!file) {
    clearImage();
    return;
  }

  if (!file.type.startsWith('image/')) {
    clearImage();
    setError('Please select a valid image file.');
    return;
  }

  if (file.size > MAX_IMAGE_BYTES) {
    clearImage();
    setError('Image must be 5 MB or smaller.');
    return;
  }

  if (state.imagePreviewUrl) {
    URL.revokeObjectURL(state.imagePreviewUrl);
  }

  state.imageFile = file;
  state.imagePreviewUrl = URL.createObjectURL(file);
  dom.previewImg.src = state.imagePreviewUrl;
  dom.previewBox.classList.remove('hidden');

  setError(null);
  setSuccess(false);
});

dom.removeImageBtn.addEventListener('click', clearImage);

dom.form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (state.isSubmitting) return;

  const cleanDescription = dom.descriptionInput.value.trim();
  if (!cleanDescription) {
    setError('Please enter a brief description of the incident.');
    return;
  }

  if (!hasValidLocation()) {
    setError('Please capture your GPS location or tap the map to place a pin before submitting.');
    return;
  }

  if (!supabase) {
    setError('Database connection missing. Contact administrator.');
    return;
  }

  setError(null);
  setSuccess(false);
  setSubmitting(true);

  let uploadedFileName = null;

  try {
    let finalImageUrl = null;

    if (state.imageFile) {
      const fileExt = state.imageFile.name.split('.').pop()?.toLowerCase() || 'jpg';
      const fileName = `${Date.now()}-${Math.random().toString(36).substring(2, 9)}.${fileExt}`;

      const { error: uploadError } = await supabase.storage
        .from('incident_images')
        .upload(fileName, state.imageFile);

      if (uploadError) {
        throw new Error(`Image upload failed: ${uploadError.message}`);
      }

      uploadedFileName = fileName;

      const { data: publicUrlData } = supabase.storage
        .from('incident_images')
        .getPublicUrl(fileName);

      finalImageUrl = publicUrlData.publicUrl;
    }

    const { error: dbError } = await supabase.from('incidents').insert([
      {
        incident_type: state.incidentType,
        description: cleanDescription,
        contact_number: dom.contactInput.value.trim() || null,
        latitude: state.location.lat,
        longitude: state.location.lng,
        image_url: finalImageUrl,
      },
    ]);

    if (dbError) throw dbError;

    // Reset form & map state on success
    state.incidentType = 'Flood';
    state.location = { lat: null, lng: null };
    state.locationSource = null;
    dom.descriptionInput.value = '';
    dom.contactInput.value = '';

    clearImage();
    renderCategoryButtons();
    syncLocationUI();
    syncMapMarker();
    setSuccess(true);
  } catch (err) {
    if (uploadedFileName) {
      await supabase.storage.from('incident_images').remove([uploadedFileName]);
    }
    setError(err.message || 'Failed to transmit report.');
  } finally {
    setSubmitting(false);
  }
});

// --- INITIAL RENDER ---
renderCategoryButtons();
syncLocationUI();