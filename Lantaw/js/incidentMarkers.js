// Uses global `L` loaded from Leaflet CDN in HTML
export const BUTUAN_CENTER = { lat: 8.9475, lng: 125.5406 };

const createPinIcon = (fillHex, strokeHex = '#ffffff') => {
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 40" width="28" height="40">
      <path
        d="M14 1C7.37 1 2 6.37 2 13c0 9.25 12 25 12 25s12-15.75 12-25C26 6.37 20.63 1 14 1z"
        fill="${fillHex}"
        stroke="${strokeHex}"
        stroke-width="2"
      />
      <circle cx="14" cy="13" r="4.5" fill="#ffffff" />
    </svg>
  `.trim();

  return new window.L.Icon({
    iconUrl: `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`,
    iconSize: [28, 40],
    iconAnchor: [14, 40],
    popupAnchor: [0, -36],
  });
};

export const INCIDENT_TYPES = [
  {
    type: 'Flood',
    hint: 'Rising water / overflow',
    slug: 'flood',
    icon: createPinIcon('#3b82f6'),
  },
  {
    type: 'Landslide',
    hint: 'Slope / road obstruction',
    slug: 'landslide',
    icon: createPinIcon('#f97316'),
  },
  {
    type: 'Fire',
    hint: 'Structural / grass fire',
    slug: 'fire',
    icon: createPinIcon('#ef4444'),
  },
  {
    type: 'Medical',
    hint: 'Injury / urgent care',
    slug: 'medical',
    icon: createPinIcon('#10b981'),
  },
  {
    type: 'Rescue',
    hint: 'Trapped / stranded',
    slug: 'rescue',
    icon: createPinIcon('#a855f7'),
  },
  {
    type: 'Other',
    hint: 'Downed lines / hazards',
    slug: 'other',
    icon: createPinIcon('#6b7280'),
  },
];

export const ALL_INCIDENT_TYPE_NAMES = INCIDENT_TYPES.map((item) => item.type);

const INCIDENT_CONFIG_MAP = Object.fromEntries(
  INCIDENT_TYPES.map((item) => [item.type, item])
);

export const getIncidentConfig = (type) =>
  INCIDENT_CONFIG_MAP[type] || INCIDENT_CONFIG_MAP.Other;