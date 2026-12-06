import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../utils/SupabaseClient';
import { MapContainer, TileLayer, Marker, useMap, useMapEvents } from 'react-leaflet';
import { BUTUAN_CENTER, INCIDENT_TYPES, getIncidentConfig } from '../utils/incidentMarkers';
import 'leaflet/dist/leaflet.css';

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

function InteractiveLocationMarker({
  position,
  icon,
  pendingFlyCoords,
  onFlyComplete,
  onSelectLocation,
}) {
  const map = useMap();
  const markerRef = useRef(null);

  useEffect(() => {
    if (!pendingFlyCoords) return;
    const targetZoom = Math.max(map.getZoom(), 16);
    map.flyTo([pendingFlyCoords.lat, pendingFlyCoords.lng], targetZoom, { animate: true });
    onFlyComplete();
  }, [pendingFlyCoords, map, onFlyComplete]);

  useMapEvents({
    click(e) {
      onSelectLocation({ lat: e.latlng.lat, lng: e.latlng.lng });
    },
  });

  const dragHandlers = useMemo(
    () => ({
      dragend() {
        const marker = markerRef.current;
        if (marker) {
          const { lat, lng } = marker.getLatLng();
          onSelectLocation({ lat, lng });
        }
      },
    }),
    [onSelectLocation]
  );

  if (!Number.isFinite(position.lat) || !Number.isFinite(position.lng)) {
    return null;
  }

  return (
    <Marker
      ref={markerRef}
      position={[position.lat, position.lng]}
      icon={icon}
      draggable={true}
      eventHandlers={dragHandlers}
    />
  );
}

export default function IncidentForm() {
  const [formData, setFormData] = useState({
    incident_type: 'Flood',
    description: '',
    contact_number: '',
  });

  const [location, setLocation] = useState({ lat: null, lng: null });
  const [locationSource, setLocationSource] = useState(null);
  const [pendingFlyCoords, setPendingFlyCoords] = useState(null);
  const [locatingGps, setLocatingGps] = useState(false);
  const gpsRequestIdRef = useRef(0);

  const [imageFile, setImageFile] = useState(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState(null);
  const fileInputRef = useRef(null);

  const [status, setStatus] = useState({ loading: false, error: null, success: false });

  const hasValidLocation = Number.isFinite(location.lat) && Number.isFinite(location.lng);
  const activeMarkerIcon = getIncidentConfig(formData.incident_type).icon;

  useEffect(() => {
    if (!imageFile) {
      setImagePreviewUrl(null);
      return;
    }
    const objectUrl = URL.createObjectURL(imageFile);
    setImagePreviewUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [imageFile]);

  const handleFieldChange = (name, value) => {
    setFormData((prev) => ({ ...prev, [name]: value }));
    if (status.success) setStatus((prev) => ({ ...prev, success: false }));
  };

  const clearImage = () => {
    setImageFile(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleImageChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) {
      setImageFile(null);
      return;
    }

    if (!file.type.startsWith('image/')) {
      setStatus({ loading: false, error: 'Please select a valid image file.', success: false });
      clearImage();
      return;
    }

    if (file.size > MAX_IMAGE_BYTES) {
      setStatus({ loading: false, error: 'Image must be 5 MB or smaller.', success: false });
      clearImage();
      return;
    }

    setImageFile(file);
    setStatus((prev) => ({ ...prev, error: null, success: false }));
  };

  const handleManualLocationSelect = useCallback((coords) => {
    gpsRequestIdRef.current += 1;
    setLocatingGps(false);
    setLocation({ lat: coords.lat, lng: coords.lng });
    setLocationSource('manual');
    setStatus((prev) => ({ ...prev, error: null, success: false }));
  }, []);

  const handleFlyComplete = useCallback(() => {
    setPendingFlyCoords(null);
  }, []);

  const handleGetLocation = () => {
    setStatus((prev) => ({ ...prev, error: null, success: false }));

    if (!navigator.geolocation) {
      setStatus((prev) => ({
        ...prev,
        error: 'GPS is not supported by your browser. Tap directly on the map to place a pin.',
      }));
      return;
    }

    const requestId = ++gpsRequestIdRef.current;
    setLocatingGps(true);

    navigator.geolocation.getCurrentPosition(
      (position) => {
        if (requestId !== gpsRequestIdRef.current) return;
        const coords = {
          lat: position.coords.latitude,
          lng: position.coords.longitude,
        };
        setLocation(coords);
        setLocationSource('gps');
        setPendingFlyCoords(coords);
        setLocatingGps(false);
      },
      () => {
        if (requestId !== gpsRequestIdRef.current) return;
        setLocatingGps(false);
        setStatus((prev) => ({
          ...prev,
          error:
            'Unable to access GPS. Tap anywhere on the map below to pin the exact incident spot.',
        }));
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (status.loading) return;

    const cleanDescription = formData.description.trim();
    if (!cleanDescription) {
      setStatus((prev) => ({
        ...prev,
        error: 'Please enter a brief description of the incident.',
      }));
      return;
    }

    if (!hasValidLocation) {
      setStatus((prev) => ({
        ...prev,
        error: 'Please capture your GPS location or tap the map to place a pin before submitting.',
      }));
      return;
    }

    if (!supabase) {
      setStatus({
        loading: false,
        error: 'Database connection missing. Contact administrator.',
        success: false,
      });
      return;
    }

    setStatus({ loading: true, error: null, success: false });
    let uploadedFileName = null;

    try {
      let finalImageUrl = null;

      if (imageFile) {
        const fileExt = imageFile.name.split('.').pop()?.toLowerCase() || 'jpg';
        const fileName = `${Date.now()}-${Math.random().toString(36).substring(2, 9)}.${fileExt}`;

        const { error: uploadError } = await supabase.storage
          .from('incident_images')
          .upload(fileName, imageFile);

        if (uploadError) throw new Error(`Image upload failed: ${uploadError.message}`);
        uploadedFileName = fileName;

        const { data: publicUrlData } = supabase.storage
          .from('incident_images')
          .getPublicUrl(fileName);

        finalImageUrl = publicUrlData.publicUrl;
      }

      const { error: dbError } = await supabase.from('incidents').insert([
        {
          incident_type: formData.incident_type,
          description: cleanDescription,
          contact_number: formData.contact_number.trim() || null,
          latitude: location.lat,
          longitude: location.lng,
          image_url: finalImageUrl,
        },
      ]);

      if (dbError) throw dbError;

      setStatus({ loading: false, error: null, success: true });
      setFormData({ incident_type: 'Flood', description: '', contact_number: '' });
      setLocation({ lat: null, lng: null });
      setLocationSource(null);
      setPendingFlyCoords(null);
      clearImage();
    } catch (error) {
      if (uploadedFileName) {
        await supabase.storage.from('incident_images').remove([uploadedFileName]);
      }
      setStatus({ loading: false, error: error.message, success: false });
    }
  };

  return (
    <div className="min-h-screen bg-base-200 py-6 px-3 sm:px-4">
      <div className="max-w-lg mx-auto space-y-3">
        {/* Civic Header Bar */}
        <div className="bg-neutral text-neutral-content rounded-lg px-4 py-3 shadow-sm flex items-center justify-between gap-2">
          <div>
            <div className="text-[11px] uppercase tracking-wider opacity-75 font-semibold">
              Butuan City CDRRMD
            </div>
            <h1 className="text-lg font-bold leading-tight">Incident Reporting</h1>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <Link
              to="/admin"
              className="btn btn-xs sm:btn-sm bg-base-100 hover:bg-base-200 text-neutral border-0 font-semibold"
            >
              Live Map
            </Link>
            <a
              href="tel:09217687287"
              title="Call CDRRMD Emergency Hotline"
              className="btn btn-xs sm:btn-sm btn-error text-white font-semibold"
            >
              SOS: 0921 768 7287
            </a>
          </div>
        </div>

        {/* Main Form Card */}
        <div className="card bg-base-100 shadow-md border border-base-300">
          <div className="card-body p-4 sm:p-6 space-y-4">
            {status.error && (
              <div role="alert" className="alert alert-error text-sm py-2.5">
                <span>{status.error}</span>
              </div>
            )}

            {status.success && (
              <div
                role="alert"
                className="alert alert-success text-sm py-2.5 flex items-center justify-between gap-2"
              >
                <span className="font-medium">Report transmitted to CDRRMD.</span>
                <Link to="/admin" className="btn btn-xs bg-white text-success border-0 font-bold">
                  View on Live Map →
                </Link>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Step 1: Tactile Incident Category Selector */}
              <div className="form-control space-y-1.5">
                <label className="label py-0">
                  <span className="label-text font-semibold">1. Select Emergency Type</span>
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {INCIDENT_TYPES.map(({ type, hint, dotClass }) => {
                    const isSelected = formData.incident_type === type;
                    return (
                      <button
                        key={type}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => handleFieldChange('incident_type', type)}
                        className={`text-left p-2.5 rounded-lg border transition-all cursor-pointer ${
                          isSelected
                            ? 'border-primary bg-primary/10 ring-1 ring-primary'
                            : 'border-base-300 bg-base-100 hover:bg-base-200/70'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 font-semibold text-sm">
                          <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${dotClass}`} />
                          <span>{type}</span>
                        </div>
                        <div className="text-[11px] text-base-content/60 mt-0.5 leading-tight">
                          {hint}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Step 2: Pin Location */}
              <div className="form-control space-y-2">
                <div className="flex items-center justify-between">
                  <label className="label py-0">
                    <span className="label-text font-semibold">2. Pin Exact Location *</span>
                  </label>
                  <span
                    className={`badge badge-xs font-mono ${
                      hasValidLocation ? 'badge-success text-white' : 'badge-ghost'
                    }`}
                  >
                    {hasValidLocation
                      ? `${location.lat.toFixed(5)}, ${location.lng.toFixed(5)}`
                      : 'No pin placed'}
                  </span>
                </div>

                <div className="h-56 w-full rounded-lg overflow-hidden border border-base-300 z-0 relative">
                  <MapContainer
                    center={BUTUAN_CENTER}
                    zoom={13}
                    scrollWheelZoom={true}
                    style={{ height: '100%', width: '100%', zIndex: 0 }}
                  >
                    <TileLayer
                      attribution="&copy; OpenStreetMap"
                      url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                    />
                    <InteractiveLocationMarker
                      position={location}
                      icon={activeMarkerIcon}
                      pendingFlyCoords={pendingFlyCoords}
                      onFlyComplete={handleFlyComplete}
                      onSelectLocation={handleManualLocationSelect}
                    />
                  </MapContainer>

                  {!hasValidLocation && (
                    <div className="pointer-events-none absolute bottom-2 left-2 right-2 z-[400] bg-base-100/90 backdrop-blur-xs border border-base-300 rounded px-2.5 py-1 text-center text-[11px] font-medium shadow-xs">
                      Tap anywhere on the map or use GPS below
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleGetLocation}
                  disabled={locatingGps}
                  className={`btn btn-sm sm:btn-md w-full font-semibold ${
                    hasValidLocation
                      ? 'btn-success text-white'
                      : 'btn-info btn-outline hover:text-white'
                  }`}
                >
                  {locatingGps ? (
                    <>
                      <span className="loading loading-spinner loading-xs"></span>
                      Acquiring GPS Signal...
                    </>
                  ) : hasValidLocation ? (
                    locationSource === 'gps' ? (
                      'GPS Locked ✓ (Tap to Re-center)'
                    ) : (
                      'Map Pin Set ✓ (Tap to Use GPS)'
                    )
                  ) : (
                    'Use My Current GPS Location'
                  )}
                </button>
              </div>

              {/* Step 3: Situational Details */}
              <div className="form-control space-y-1">
                <label className="label py-0">
                  <span className="label-text font-semibold">3. Situation Details *</span>
                </label>
                <textarea
                  name="description"
                  value={formData.description}
                  onChange={(e) => handleFieldChange('description', e.target.value)}
                  placeholder="Describe landmarks, water depth, trapped persons, or hazards..."
                  required
                  rows={3}
                  className="textarea textarea-bordered w-full leading-snug"
                />
              </div>

              {/* Step 4: Optional Contact & Photo */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 border-t border-base-200">
                <div className="form-control space-y-1">
                  <label className="label py-0">
                    <span className="label-text text-xs font-semibold">
                      Contact Number (Optional)
                    </span>
                  </label>
                  <input
                    type="tel"
                    name="contact_number"
                    value={formData.contact_number}
                    onChange={(e) => handleFieldChange('contact_number', e.target.value)}
                    placeholder="0912 345 6789"
                    className="input input-bordered input-sm w-full"
                  />
                  <span className="text-[11px] text-base-content/55">
                    Visible only to authorized responders.
                  </span>
                </div>

                <div className="form-control space-y-1">
                  <label className="label py-0">
                    <span className="label-text text-xs font-semibold">
                      Photo Proof (Max 5 MB)
                    </span>
                  </label>
                  <input
                    ref={fileInputRef}
                    id="image-upload"
                    type="file"
                    accept="image/*"
                    onChange={handleImageChange}
                    className="file-input file-input-bordered file-input-sm w-full"
                  />
                </div>
              </div>

              {imagePreviewUrl && (
                <div className="relative rounded-lg overflow-hidden border border-base-300 bg-base-200">
                  <img
                    src={imagePreviewUrl}
                    alt="Selected incident preview"
                    className="w-full h-36 object-cover"
                  />
                  <button
                    type="button"
                    onClick={clearImage}
                    className="btn btn-xs btn-error text-white absolute top-2 right-2 shadow"
                  >
                    Remove Photo
                  </button>
                </div>
              )}

              <button
                type="submit"
                disabled={status.loading}
                className="btn btn-primary w-full font-bold tracking-wide shadow-sm"
              >
                {status.loading ? (
                  <>
                    <span className="loading loading-spinner loading-sm"></span>
                    Transmitting Report...
                  </>
                ) : (
                  'Submit Incident Report'
                )}
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}