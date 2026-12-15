import { supabase } from './supabaseClient.js';
import {
  BUTUAN_CENTER,
  getIncidentConfig,
} from './incidentMarkers.js';

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

// --- APPLICATION STATE ---
const state = {
  incidentType: '',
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
  incidentTypeSelect: document.getElementById('incident-type'),
  situationDetails: document.getElementById('situation-details'),
  situationFields: document.getElementById('situation-fields'),
  situationTypeBadge: document.getElementById('situation-type-badge'),
  coordsBadge: document.getElementById('coords-badge'),
  mapOverlayTip: document.getElementById('map-overlay-tip'),
  gpsBtn: document.getElementById('gps-btn'),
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

// --- STEP 1: INCIDENT TYPE & SITUATION DETAILS ---
function fieldMarkup({ name, label, type = 'text', options = null, placeholder = '', full = false, number = false }) {
  const controlId = `situation-${name}`;
  const fullClass = full ? ' situation-field-full' : '';

  if (options) {
    const optionMarkup = options
      .map((option) => `<option value="${option}">${option}</option>`)
      .join('');
    return `
      <div class="situation-field${fullClass}">
        <label for="${controlId}" class="form-label-xs">${label} *</label>
        <select id="${controlId}" name="${name}" class="select" required>
          <option value="" selected>Choose an option</option>
          ${optionMarkup}
        </select>
      </div>
    `;
  }

  if (type === 'textarea') {
    return `
      <div class="situation-field${fullClass}">
        <label for="${controlId}" class="form-label-xs">${label} *</label>
        <textarea id="${controlId}" name="${name}" rows="3" required placeholder="${placeholder}" class="textarea"></textarea>
      </div>
    `;
  }

  const numberAttributes = number ? ' min="1" inputmode="numeric"' : '';
  return `
    <div class="situation-field${fullClass}">
      <label for="${controlId}" class="form-label-xs">${label} *</label>
      <input id="${controlId}" name="${name}" type="${type}" required${numberAttributes} placeholder="${placeholder}" class="input" />
    </div>
  `;
}

function yesNoOptions() {
  return ['Yes', 'No', 'Unknown'];
}

function getSituationFields(type) {
  switch (type) {
    case 'Fire':
      return [
        fieldMarkup({ name: 'fire_type', label: 'Type of fire or fire situation', placeholder: 'For example: structure, vehicle, grass fire' }),
        fieldMarkup({ name: 'fire_severity', label: 'Estimated severity', options: ['Low', 'Moderate', 'High', 'Critical'] }),
        fieldMarkup({ name: 'fire_ongoing', label: 'Is the fire still ongoing?', options: yesNoOptions() }),
        fieldMarkup({ name: 'fire_trapped', label: 'Are there people trapped?', options: yesNoOptions() }),
        fieldMarkup({ name: 'additional_description', label: 'Additional situation description', type: 'textarea', placeholder: 'Describe landmarks, hazards, smoke, or other important details', full: true }),
      ];
    case 'Flood':
      return [
        fieldMarkup({ name: 'flood_level', label: 'Flood water level', options: ['Low', 'Moderate', 'High'] }),
        fieldMarkup({ name: 'houses_affected', label: 'Are nearby houses affected?', options: yesNoOptions() }),
        fieldMarkup({ name: 'flood_trapped', label: 'Are people trapped or stranded?', options: yesNoOptions() }),
        fieldMarkup({ name: 'evacuation_needed', label: 'Is evacuation needed?', options: yesNoOptions() }),
        fieldMarkup({ name: 'additional_description', label: 'Additional situation description', type: 'textarea', placeholder: 'Describe water depth, location, and immediate hazards', full: true }),
      ];
    case 'Landslide':
      return [
        fieldMarkup({ name: 'affected_area', label: 'Estimated affected area', placeholder: 'For example: 50 meters of road' }),
        fieldMarkup({ name: 'houses_roads_affected', label: 'Are houses or roads affected?', options: yesNoOptions() }),
        fieldMarkup({ name: 'landslide_trapped', label: 'Are people trapped?', options: yesNoOptions() }),
        fieldMarkup({ name: 'landslide_ongoing', label: 'Is the landslide still ongoing?', options: yesNoOptions() }),
        fieldMarkup({ name: 'additional_description', label: 'Additional situation description', type: 'textarea', placeholder: 'Describe the location, debris, or blocked routes', full: true }),
      ];
    case 'Medical':
      return [
        fieldMarkup({ name: 'medical_type', label: 'Type of medical emergency', placeholder: 'For example: injury, childbirth, collapse' }),
        fieldMarkup({ name: 'people_count', label: 'Number of people needing assistance', type: 'number', number: true }),
        fieldMarkup({ name: 'patient_condition', label: 'Patient condition', options: ['Stable', 'Serious', 'Critical', 'Unknown'] }),
        fieldMarkup({ name: 'ambulance_needed', label: 'Is an ambulance needed?', options: yesNoOptions() }),
        fieldMarkup({ name: 'additional_description', label: 'Additional situation description', type: 'textarea', placeholder: 'Describe symptoms, injuries, or access information', full: true }),
      ];
    case 'Rescue':
      return [
        fieldMarkup({ name: 'rescue_type', label: 'Type of rescue needed', placeholder: 'For example: water, collapse, vehicle, or rope rescue' }),
        fieldMarkup({ name: 'people_count', label: 'Number of people needing rescue', type: 'number', number: true }),
        fieldMarkup({ name: 'affected_condition', label: 'Current situation of the affected individuals', placeholder: 'Describe their condition or immediate needs' }),
        fieldMarkup({ name: 'location_accessibility', label: 'Location accessibility', options: ['Accessible', 'Limited access', 'Not accessible', 'Unknown'] }),
        fieldMarkup({ name: 'additional_description', label: 'Additional situation description', type: 'textarea', placeholder: 'Describe obstacles, hazards, and nearby landmarks', full: true }),
      ];
    case 'Other':
      return [
        fieldMarkup({ name: 'other_emergency_type', label: 'Specify the type of emergency', placeholder: 'Enter the emergency category' }),
        fieldMarkup({ name: 'other_situation', label: 'Describe the situation', type: 'textarea', placeholder: 'Describe what is happening', full: true }),
        fieldMarkup({ name: 'additional_description', label: 'Additional situation description', type: 'textarea', placeholder: 'Add landmarks, hazards, or any supporting details', full: true }),
      ];
    default:
      return [];
  }
}

function hideSituationDetails() {
  dom.situationDetails.classList.remove('open');
  dom.situationDetails.classList.remove('hidden');
  dom.situationDetails.setAttribute('aria-hidden', 'true');
  dom.situationFields.innerHTML = '';
  dom.situationTypeBadge.textContent = '';
}

function renderSituationDetails(type) {
  if (!type) {
    hideSituationDetails();
    return;
  }

  dom.situationFields.innerHTML = getSituationFields(type).join('');
  dom.situationTypeBadge.textContent = type;
  dom.situationDetails.classList.remove('hidden');
  dom.situationDetails.setAttribute('aria-hidden', 'false');
  requestAnimationFrame(() => dom.situationDetails.classList.add('open'));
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

dom.contactInput.addEventListener('input', () => setSuccess(false));
dom.incidentTypeSelect.addEventListener('change', (e) => {
  state.incidentType = e.target.value;
  setSuccess(false);
  renderSituationDetails(state.incidentType);
  syncMapMarker();
});

dom.situationFields.addEventListener('input', () => setSuccess(false));
dom.situationFields.addEventListener('change', () => setSuccess(false));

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

  if (!state.incidentType) {
    setError('Please choose the type of incident.');
    return;
  }

  const situationControls = Array.from(dom.situationFields.querySelectorAll('[required]'));
  const firstInvalidControl = situationControls.find(
    (control) => !control.checkValidity() || !control.value.trim()
  );
  if (firstInvalidControl) {
    firstInvalidControl.focus();
    setError('Please complete all required situation details.');
    return;
  }

  const detailLines = situationControls.map((control) => {
    const label = dom.situationFields.querySelector(`label[for="${control.id}"]`)?.textContent.replace(/\s*\*\s*$/, '').trim();
    return `- ${label}: ${control.value.trim()}`;
  });
  const cleanDescription = [`${state.incidentType} incident details`, ...detailLines].join('\n');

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
    state.incidentType = '';
    state.location = { lat: null, lng: null };
    state.locationSource = null;
    dom.incidentTypeSelect.value = '';
    dom.contactInput.value = '';

    clearImage();
    hideSituationDetails();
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
dom.incidentTypeSelect.value = '';
hideSituationDetails();
syncLocationUI();