import { useState, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../utils/SupabaseClient';
import { MapContainer, TileLayer, Marker, Popup, useMap } from 'react-leaflet';
import Login from './Login';
import {
  BUTUAN_CENTER,
  INCIDENT_TYPES,
  ALL_INCIDENT_TYPE_NAMES,
  getIncidentConfig,
} from '../utils/incidentMarkers';
import 'leaflet/dist/leaflet.css';

function MapFlyController({ target }) {
  const map = useMap();

  useEffect(() => {
    if (!target || !Number.isFinite(target.lat) || !Number.isFinite(target.lng)) return;
    map.flyTo([target.lat, target.lng], Math.max(map.getZoom(), 16), { animate: true });
  }, [target, map]);

  return null;
}

const formatTimestamp = (isoString) => {
  if (!isoString) return '';
  return new Date(isoString).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

export default function AdminDashboard() {
  const [session, setSession] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [incidents, setIncidents] = useState([]);
  const [dataLoading, setDataLoading] = useState(true);
  const [dbError, setDbError] = useState(false);
  const [updatingId, setUpdatingId] = useState(null);

  const [showLoginView, setShowLoginView] = useState(false);
  const [filterStatus, setFilterStatus] = useState('All');
  const [selectedTypes, setSelectedTypes] = useState(() => new Set(ALL_INCIDENT_TYPE_NAMES));
  const [focusedIncident, setFocusedIncident] = useState(null);

  // --- AUTHENTICATION LIFECYCLE ---
  useEffect(() => {
    if (!supabase) {
      setDbError(true);
      setAuthLoading(false);
      return;
    }

    supabase.auth.getSession().then(({ data: { session: currentSession } }) => {
      setSession(currentSession);
      setAuthLoading(false);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, updatedSession) => {
      setSession(updatedSession);
      if (updatedSession) setShowLoginView(false);
    });

    return () => subscription.unsubscribe();
  }, []);

  // --- DATA FETCHING & REALTIME LIFECYCLE ---
  useEffect(() => {
    if (!supabase) return;

    let isMounted = true;
    setDataLoading(true);

    const fetchIncidents = async () => {
      const { data, error } = await supabase
        .from('incidents')
        .select('*')
        .neq('status', 'Resolved')
        .order('created_at', { ascending: false });

      if (!isMounted) return;
      if (error) {
        setDbError(true);
      } else if (data) {
        setIncidents(data);
      }
      setDataLoading(false);
    };

    fetchIncidents();

    const incidentSubscription = supabase
      .channel('public:incidents')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'incidents' },
        (payload) => {
          if (payload.new.status === 'Resolved') return;
          setIncidents((current) =>
            current.some((inc) => inc.id === payload.new.id)
              ? current
              : [payload.new, ...current]
          );
        }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'incidents' },
        (payload) => {
          setIncidents((current) => {
            if (payload.new.status === 'Resolved') {
              return current.filter((inc) => inc.id !== payload.new.id);
            }
            const exists = current.some((inc) => inc.id === payload.new.id);
            return exists
              ? current.map((inc) => (inc.id === payload.new.id ? payload.new : inc))
              : [payload.new, ...current];
          });
        }
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'incidents' },
        (payload) => {
          setIncidents((current) => current.filter((inc) => inc.id !== payload.old.id));
        }
      )
      .subscribe();

    return () => {
      isMounted = false;
      supabase.removeChannel(incidentSubscription);
    };
  }, []);

  // --- HANDLERS ---
  const handleStatusChange = async (id, newStatus) => {
    if (!supabase || updatingId === id) return;
    setUpdatingId(id);

    const { error } = await supabase
      .from('incidents')
      .update({ status: newStatus })
      .eq('id', id);

    setUpdatingId(null);
    if (error) alert('Failed to update status. Please try again.');
  };

  const handleLogout = async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
  };

  const handleToggleType = (type) => {
    setSelectedTypes((prev) => {
      if (prev.size === ALL_INCIDENT_TYPE_NAMES.length) {
        return new Set([type]);
      }

      const next = new Set(prev);
      if (next.has(type)) {
        next.delete(type);
        return next.size === 0 ? new Set(ALL_INCIDENT_TYPE_NAMES) : next;
      }

      next.add(type);
      return next;
    });
  };

  const handleResetTypes = () => {
    setSelectedTypes(new Set(ALL_INCIDENT_TYPE_NAMES));
  };

  // --- DERIVED FILTERED STATE & COUNTS ---
  const isTypeFiltered = selectedTypes.size < ALL_INCIDENT_TYPE_NAMES.length;

  const { displayedIncidents, typeCounts, statusCounts } = useMemo(() => {
    const counts = Object.fromEntries(ALL_INCIDENT_TYPE_NAMES.map((t) => [t, 0]));
    const sCounts = { Pending: 0, Dispatched: 0 };
    const filtered = [];

    for (const inc of incidents) {
      if (Object.hasOwn(sCounts, inc.status)) {
        sCounts[inc.status] += 1;
      }

      const matchesStatus = filterStatus === 'All' || inc.status === filterStatus;
      if (!matchesStatus) continue;

      if (Object.hasOwn(counts, inc.incident_type)) {
        counts[inc.incident_type] += 1;
      }

      if (selectedTypes.has(inc.incident_type)) {
        filtered.push(inc);
      }
    }

    return { displayedIncidents: filtered, typeCounts: counts, statusCounts: sCounts };
  }, [incidents, filterStatus, selectedTypes]);

  // --- GUARD VIEWS ---
  if (dbError) {
    return (
      <div className="min-h-screen flex justify-center items-center bg-base-200 p-4">
        <div className="alert alert-error max-w-md text-center shadow-lg">
          <div>
            <h3 className="font-bold">Database Connection Failed</h3>
            <div className="text-sm">
              Please ensure your environment variables and database policies are configured properly.
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (authLoading || dataLoading) {
    return (
      <div className="min-h-screen flex flex-col gap-3 justify-center items-center bg-base-200">
        <span className="loading loading-spinner loading-lg text-primary"></span>
        <span className="text-xs font-medium text-base-content/60">
          Connecting to CDRRMD Live Feed...
        </span>
      </div>
    );
  }

  if (showLoginView && !session) {
    return (
      <div className="relative min-h-screen bg-base-200">
        <div className="absolute top-4 left-4 z-50">
          <button
            onClick={() => setShowLoginView(false)}
            className="btn btn-sm bg-base-100 border-base-300 shadow-xs"
          >
            ← Back to Live Map
          </button>
        </div>
        <Login
          onLoginSuccess={(newSession) => {
            setSession(newSession);
            setShowLoginView(false);
          }}
        />
      </div>
    );
  }

  return (
    <div className="h-screen w-full flex flex-col md:flex-row bg-base-200 overflow-hidden">
      {/* LEFT SIDE: Real-Time Geospatial Map */}
      <div className="w-full md:w-2/3 h-[45%] md:h-full relative z-0">
        <MapContainer
          center={BUTUAN_CENTER}
          zoom={13}
          style={{ height: '100%', width: '100%' }}
        >
          <TileLayer
            attribution="&copy; OpenStreetMap"
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />

          <MapFlyController target={focusedIncident} />

          {displayedIncidents.map((incident) => {
            if (
              !Number.isFinite(incident.latitude) ||
              !Number.isFinite(incident.longitude)
            ) {
              return null;
            }

            const { icon, dotClass } = getIncidentConfig(incident.incident_type);
            const description = incident.description || '';
            const shortDescription =
              description.length > 80 ? `${description.slice(0, 80)}...` : description;

            return (
              <Marker
                key={incident.id}
                position={[incident.latitude, incident.longitude]}
                icon={icon}
              >
                <Popup>
                  <div className="space-y-1 min-w-160px">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-sm flex items-center gap-1.5">
                        <span className={`w-2 h-2 rounded-full ${dotClass}`} />
                        {incident.incident_type}
                      </span>
                      <span
                        className={`badge badge-xs font-semibold ${
                          incident.status === 'Pending'
                            ? 'bg-amber-100 text-amber-900 border-amber-300'
                            : 'bg-sky-100 text-sky-900 border-sky-300'
                        }`}
                      >
                        {incident.status}
                      </span>
                    </div>
                    <div className="text-xs opacity-85 leading-snug">{shortDescription}</div>
                    <div className="text-[10px] opacity-60 pt-0.5">
                      {formatTimestamp(incident.created_at)}
                    </div>
                  </div>
                </Popup>
              </Marker>
            );
          })}
        </MapContainer>
      </div>

      {/* RIGHT SIDE: Feed & Controls */}
      <div className="w-full md:w-1/3 h-[55%] md:h-full overflow-y-auto bg-base-100 border-t md:border-t-0 md:border-l border-base-300 shadow-xl z-10 flex flex-col">
        {/* Sticky Header */}
        <div className="px-4 py-3 bg-neutral text-neutral-content flex justify-between items-center gap-2 sticky top-0 z-20">
          <div>
            <div className="flex items-center gap-2">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-success opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-success"></span>
              </span>
              <span className="text-[10px] uppercase tracking-widest opacity-80 font-semibold">
                Butuan CDRRMD Live
              </span>
            </div>
            <h2 className="text-lg font-bold leading-tight">
              {session ? 'Command Center' : 'Live Incident Map'}
            </h2>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {!session && (
              <Link to="/" className="btn btn-xs sm:btn-sm btn-primary font-semibold">
                + Report
              </Link>
            )}
            {session ? (
              <button onClick={handleLogout} className="btn btn-xs sm:btn-sm btn-error text-white">
                Logout
              </button>
            ) : (
              <button
                onClick={() => setShowLoginView(true)}
                className="btn btn-xs sm:btn-sm bg-slate-700 hover:bg-slate-600 text-white border-slate-500 font-medium"
              >
                Responder
              </button>
            )}
          </div>
        </div>

        {/* Responder Dispatch Line Quick-Action (Authenticated Only) */}
        {session && (
          <div className="px-4 py-2 bg-red-50 border-b border-red-200 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-red-900">
              CDRRMD Dispatch Line
            </span>
            <a
              href="tel:09217687287"
              className="btn btn-xs btn-error text-white font-semibold"
            >
              Call 0921 768 7287
            </a>
          </div>
        )}

        {/* Telemetry Summary & Dual-Axis Filter Controls */}
        <div className="px-4 py-3 border-b border-base-300 bg-base-100 space-y-3">
          {/* High-Contrast Status Telemetry */}
          <div className="grid grid-cols-3 gap-1.5 text-center">
            <div className="bg-slate-100 rounded px-2 py-1.5 border border-slate-300">
              <div className="text-[10px] uppercase text-slate-600 font-bold tracking-wide">
                Active
              </div>
              <div className="text-base font-extrabold text-slate-900">{incidents.length}</div>
            </div>
            <div className="bg-amber-50 rounded px-2 py-1.5 border border-amber-300">
              <div className="text-[10px] uppercase text-amber-800 font-bold tracking-wide">
                Pending
              </div>
              <div className="text-base font-extrabold text-amber-700">{statusCounts.Pending}</div>
            </div>
            <div className="bg-sky-50 rounded px-2 py-1.5 border border-sky-300">
              <div className="text-[10px] uppercase text-sky-800 font-bold tracking-wide">
                Dispatched
              </div>
              <div className="text-base font-extrabold text-sky-700">{statusCounts.Dispatched}</div>
            </div>
          </div>

          <select
            className="select select-bordered select-sm w-full bg-base-200 font-semibold text-base-content"
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            aria-label="Filter incidents by status"
          >
            <option value="All">Status: All Active Reports ({incidents.length})</option>
            <option value="Pending">Status: Pending Only ({statusCounts.Pending})</option>
            <option value="Dispatched">Status: Dispatched Only ({statusCounts.Dispatched})</option>
          </select>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-base-content/60">
                Hazard Legend & Filter
              </span>
              {isTypeFiltered && (
                <button
                  type="button"
                  onClick={handleResetTypes}
                  className="btn btn-ghost btn-xs text-primary px-1.5 h-5 min-h-0"
                >
                  Show All
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-1.5">
              {INCIDENT_TYPES.map(({ type, dotClass, badgeClass }) => {
                const isActive = selectedTypes.has(type);
                const count = typeCounts[type] ?? 0;

                return (
                  <button
                    key={type}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => handleToggleType(type)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border transition-all cursor-pointer ${
                      isActive
                        ? `${badgeClass} shadow-2xs`
                        : 'border-base-300 bg-base-200/50 text-base-content/40 hover:text-base-content/70'
                    }`}
                  >
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${dotClass} ${
                        isActive ? 'opacity-100' : 'opacity-35'
                      }`}
                    />
                    <span>{type}</span>
                    <span className="opacity-75 font-semibold">({count})</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Incident Feed List */}
        <div className="p-3 space-y-2.5 grow bg-base-200/60">
          {displayedIncidents.length === 0 ? (
            <div className="text-center py-10 space-y-2">
              <p className="text-sm text-base-content/60">
                No matching {filterStatus === 'All' ? 'active' : filterStatus.toLowerCase()}{' '}
                incidents found.
              </p>
              {isTypeFiltered && (
                <button
                  type="button"
                  onClick={handleResetTypes}
                  className="btn btn-xs btn-outline btn-primary"
                >
                  Reset Hazard Filter
                </button>
              )}
            </div>
          ) : (
            displayedIncidents.map((incident) => {
              const { dotClass, borderClass } = getIncidentConfig(incident.incident_type);
              const isFocused = focusedIncident?.id === incident.id;

              return (
                <div
                  key={incident.id}
                  onClick={() =>
                    setFocusedIncident({
                      id: incident.id,
                      lat: incident.latitude,
                      lng: incident.longitude,
                    })
                  }
                  className={`card bg-base-100 shadow-xs border border-base-300 border-l-4 ${borderClass} transition-all cursor-pointer hover:shadow-md ${
                    isFocused ? 'ring-1 ring-primary' : ''
                  }`}
                >
                  <div className="card-body p-3.5 space-y-2">
                    <div className="flex justify-between items-start gap-2">
                      <h3 className="font-bold text-base flex items-center gap-2">
                        <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${dotClass}`} />
                        <span>{incident.incident_type}</span>
                      </h3>

                      {session ? (
                        <select
                          disabled={updatingId === incident.id}
                          onClick={(e) => e.stopPropagation()}
                          className={`select select-xs select-bordered font-bold ${
                            incident.status === 'Pending'
                              ? 'bg-amber-50 text-amber-950 border-amber-400'
                              : 'bg-sky-50 text-sky-950 border-sky-400'
                          }`}
                          value={incident.status}
                          onChange={(e) => handleStatusChange(incident.id, e.target.value)}
                        >
                          <option value="Pending" className="bg-white text-slate-900 font-medium">
                            Pending
                          </option>
                          <option value="Dispatched" className="bg-white text-slate-900 font-medium">
                            Dispatched
                          </option>
                          <option value="Resolved" className="bg-white text-emerald-800 font-semibold">
                            Mark Resolved
                          </option>
                        </select>
                      ) : (
                        <span
                          className={`badge badge-sm font-semibold ${
                            incident.status === 'Pending'
                              ? 'bg-amber-100 text-amber-900 border-amber-300'
                              : 'bg-sky-100 text-sky-900 border-sky-300'
                          }`}
                        >
                          {incident.status}
                        </span>
                      )}
                    </div>

                    <p className="text-sm text-base-content/90 leading-snug">
                      {incident.description}
                    </p>

                    {session && incident.contact_number && (
                      <div onClick={(e) => e.stopPropagation()}>
                        <a
                          href={`tel:${incident.contact_number}`}
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
                        >
                          <span>Call Reporter:</span>
                          <span className="font-mono">{incident.contact_number}</span>
                        </a>
                      </div>
                    )}

                    {incident.image_url && (
                      <img
                        src={incident.image_url}
                        alt="Incident proof"
                        loading="lazy"
                        className="w-full h-32 object-cover rounded border border-base-300"
                      />
                    )}

                    <div className="flex items-center justify-between text-[11px] text-base-content/50 pt-1 border-t border-base-200">
                      <span className="font-mono">
                        {incident.latitude?.toFixed(4)}, {incident.longitude?.toFixed(4)}
                      </span>
                      <span>{formatTimestamp(incident.created_at)}</span>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}