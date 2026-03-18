const ALERTS_URL = "https://api.weather.gov/alerts/active?status=actual&message_type=alert";
const WILDFIRES_URL = "https://services3.arcgis.com/T4QMspbfLg3qTGWY/arcgis/rest/services/WFIGS_Interagency_Perimeters_Current/FeatureServer/0/query?where=1%3D1&outFields=*&f=geojson";

const map = L.map("map", {
  zoomControl: true,
  minZoom: 3,
  maxZoom: 12,
  preferCanvas: true,
}).setView([39.8, -98.6], 4);

const ui = {
  modeButtons: document.getElementById("modeButtons"),
  filterChips: document.getElementById("filterChips"),
  summaryStats: document.getElementById("summaryStats"),
  statusBox: document.getElementById("statusBox"),
  alertList: document.getElementById("alertList"),
  timestamp: document.getElementById("timestamp"),
  refreshBtn: document.getElementById("refreshBtn"),
  toggleAlerts: document.getElementById("toggleAlerts"),
  toggleRadar: document.getElementById("toggleRadar"),
  toggleGeoColor: document.getElementById("toggleGeoColor"),
  toggleInfrared: document.getElementById("toggleInfrared"),
  toggleWildfires: document.getElementById("toggleWildfires"),
  toggleTornadoIcons: document.getElementById("toggleTornadoIcons"),
};

const state = {
  alerts: [],
  wildfires: [],
  alertLayer: null,
  wildfireLayer: null,
  tornadoLayer: L.layerGroup(),
  lastAlertRefresh: null,
  lastWildfireRefresh: null,
  activeFilter: "all",
  activeMode: "overview",
  loading: false,
};

const MODES = [
  { id: "overview", label: "Overview" },
  { id: "severe", label: "Severe" },
  { id: "satellite", label: "Satellite" },
  { id: "fire", label: "Fire" },
  { id: "marine", label: "Marine" },
  { id: "winter", label: "Winter" },
];

const FILTERS = [
  { id: "all", label: "All" },
  { id: "tornado", label: "Tornado" },
  { id: "severe", label: "Severe" },
  { id: "flood", label: "Flood" },
  { id: "winter", label: "Winter" },
  { id: "fire", label: "Fire" },
  { id: "marine", label: "Marine" },
  { id: "tropical", label: "Tropical" },
  { id: "heat", label: "Heat" },
  { id: "air", label: "Air" },
  { id: "other", label: "Other" },
];

const baseMap = L.tileLayer("https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png", {
  subdomains: "abcd",
  maxZoom: 19,
  attribution: "&copy; OpenStreetMap contributors &copy; CARTO",
}).addTo(map);

const radarLayer = L.tileLayer.wms("https://opengeo.ncep.noaa.gov/geoserver/conus/conus_bref_qcd/ows", {
  layers: "conus_bref_qcd",
  format: "image/png",
  transparent: true,
  opacity: 0.58,
  attribution: "NOAA MRMS Radar",
});

const goesGeoColorLayer = L.tileLayer(
  "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/GOES-East_ABI_GeoColor/default/GoogleMapsCompatible_Level9/{z}/{y}/{x}.jpg",
  {
    tileSize: 256,
    attribution: "NASA GIBS GOES-East GeoColor",
    opacity: 0.7,
    maxZoom: 9,
    maxNativeZoom: 9,
  },
);

const goesInfraredLayer = L.tileLayer(
  "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/GOES-East_ABI_Band13_Clean_Infrared/default/GoogleMapsCompatible_Level7/{z}/{y}/{x}.png",
  {
    tileSize: 256,
    attribution: "NASA GIBS GOES-East Infrared",
    opacity: 0.62,
    maxZoom: 7,
    maxNativeZoom: 7,
  },
);

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function parseDate(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatDate(value) {
  const date = parseDate(value);
  if (!date) return "Unknown";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(date);
}

function relativeTime(value) {
  const date = parseDate(value);
  if (!date) return "Unknown";
  const deltaMinutes = Math.round((date.getTime() - Date.now()) / 60000);
  if (Math.abs(deltaMinutes) < 60) {
    return `${deltaMinutes >= 0 ? "in" : ""} ${Math.abs(deltaMinutes)} min ${deltaMinutes >= 0 ? "" : "ago"}`.trim();
  }
  const deltaHours = Math.round(deltaMinutes / 60);
  return `${deltaHours >= 0 ? "in" : ""} ${Math.abs(deltaHours)} hr ${deltaHours >= 0 ? "" : "ago"}`.trim();
}

function getAlertCategory(eventName = "") {
  const event = eventName.toLowerCase();
  if (event.includes("tornado")) return "tornado";
  if (event.includes("severe thunderstorm") || event.includes("high wind") || event.includes("dust storm")) return "severe";
  if (event.includes("flood")) return "flood";
  if (event.includes("winter") || event.includes("blizzard") || event.includes("snow") || event.includes("ice storm") || event.includes("freeze")) return "winter";
  if (event.includes("red flag") || event.includes("fire weather") || event.includes("smoke")) return "fire";
  if (event.includes("gale") || event.includes("marine") || event.includes("small craft") || event.includes("storm warning") || event.includes("hurricane force wind")) return "marine";
  if (event.includes("hurricane") || event.includes("tropical storm") || event.includes("storm surge")) return "tropical";
  if (event.includes("heat")) return "heat";
  if (event.includes("air quality")) return "air";
  return "other";
}

function categoryColor(category) {
  const colors = {
    tornado: "#ff4d6d",
    severe: "#ff9f1c",
    flood: "#3a86ff",
    winter: "#bde0fe",
    fire: "#f94144",
    marine: "#2ec4b6",
    tropical: "#c77dff",
    heat: "#ffd166",
    air: "#8ecae6",
    other: "#94a3b8",
  };
  return colors[category] ?? colors.other;
}

function sortWeight(alert) {
  const categoryRank = {
    tornado: 0,
    severe: 1,
    flood: 2,
    fire: 3,
    winter: 4,
    tropical: 5,
    marine: 6,
    heat: 7,
    air: 8,
    other: 9,
  };
  const severityRank = {
    Extreme: 0,
    Severe: 1,
    Moderate: 2,
    Minor: 3,
    Unknown: 4,
  };
  return `${categoryRank[alert.category] ?? 99}-${severityRank[alert.properties.severity] ?? 99}-${alert.properties.event}`;
}

function tornadoIcon() {
  return L.divIcon({
    className: "",
    html: `
      <div class="tornado-icon" title="Active tornado warning">
        <svg viewBox="0 0 64 64" width="30" height="30" aria-hidden="true">
          <path fill="#ff4d6d" d="M10 10h44l-8 8H18l12 10H20l13 10H26l10 9H31l7 7H26l-8-8 5-6-8-8 8-7-12-9 13-6-14-8z"/>
        </svg>
      </div>
    `,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
  });
}

function popupMarkup(alert) {
  const props = alert.properties;
  return `
    <div style="min-width:240px">
      <strong>${escapeHtml(props.event)}</strong><br>
      <span style="color:${categoryColor(alert.category)}">${escapeHtml(alert.category.toUpperCase())}</span><br><br>
      <strong>Area:</strong> ${escapeHtml(props.areaDesc || "Unknown")}<br>
      <strong>Severity:</strong> ${escapeHtml(props.severity || "Unknown")}<br>
      <strong>Urgency:</strong> ${escapeHtml(props.urgency || "Unknown")}<br>
      <strong>Effective:</strong> ${escapeHtml(formatDate(props.effective))}<br>
      <strong>Ends:</strong> ${escapeHtml(formatDate(props.ends))}<br><br>
      <strong>Headline:</strong><br>${escapeHtml(props.headline || "No headline")}
    </div>
  `;
}

function wildfirePopup(feature) {
  const props = feature.properties || {};
  const name = props.attr_IncidentName || props.IncidentName || "Wildfire perimeter";
  const acres = props.attr_IncidentSize || props.IncidentSize || "Unknown";
  const updated = props.attr_ModifiedOnDateTime_dt || props.attr_PolygonDateTime || props.ModifiedOnDateTime;
  return `
    <div style="min-width:220px">
      <strong>${escapeHtml(name)}</strong><br>
      <strong>Size:</strong> ${escapeHtml(String(acres))} acres<br>
      <strong>Updated:</strong> ${escapeHtml(formatDate(updated))}<br>
      <strong>Type:</strong> ${escapeHtml(props.attr_IncidentTypeCategory || "Wildfire")}
    </div>
  `;
}

async function fetchJson(url, accept = "application/json") {
  const response = await fetch(url, {
    headers: {
      Accept: accept,
    },
  });

  if (!response.ok) {
    throw new Error(`Request failed: ${response.status} ${response.statusText}`);
  }

  return response.json();
}

function normalizeAlerts(data) {
  const features = Array.isArray(data.features) ? data.features : [];
  return features
    .filter((feature) => feature.geometry && feature.properties)
    .map((feature) => ({
      ...feature,
      id: feature.id || crypto.randomUUID(),
      category: getAlertCategory(feature.properties.event),
      isTornadoWarning: String(feature.properties.event || "").toLowerCase() === "tornado warning",
    }))
    .sort((a, b) => sortWeight(a).localeCompare(sortWeight(b)));
}

async function loadAlerts() {
  const data = await fetchJson(ALERTS_URL, "application/geo+json");
  state.alerts = normalizeAlerts(data);
  state.lastAlertRefresh = new Date();
}

async function loadWildfires() {
  const data = await fetchJson(WILDFIRES_URL, "application/geo+json");
  state.wildfires = Array.isArray(data.features) ? data.features : [];
  state.lastWildfireRefresh = new Date();
}

function alertStyle(feature) {
  const category = getAlertCategory(feature.properties.event);
  const isTornado = category === "tornado";
  return {
    color: categoryColor(category),
    weight: isTornado ? 3 : 2,
    fillColor: categoryColor(category),
    fillOpacity: isTornado ? 0.28 : 0.16,
    opacity: 0.95,
  };
}

function matchesFilter(alert, filterId) {
  if (filterId === "all") return true;
  if (filterId === "severe") return ["tornado", "severe"].includes(alert.category);
  if (filterId === "fire") return ["fire", "air"].includes(alert.category);
  return alert.category === filterId;
}

function filteredAlerts() {
  return state.alerts.filter((alert) => matchesFilter(alert, state.activeFilter));
}

function rebuildAlertLayer() {
  if (state.alertLayer) {
    map.removeLayer(state.alertLayer);
  }

  const visibleAlerts = filteredAlerts();
  state.alertLayer = L.geoJSON(visibleAlerts, {
    style: alertStyle,
    onEachFeature(feature, layer) {
      layer.bindPopup(popupMarkup({
        properties: feature.properties,
        category: getAlertCategory(feature.properties.event),
      }));
    },
  });

  state.tornadoLayer.clearLayers();
  for (const alert of visibleAlerts.filter((item) => item.isTornadoWarning)) {
    const marker = L.marker(centerOfAlert(alert), { icon: tornadoIcon() });
    marker.bindPopup(popupMarkup(alert));
    state.tornadoLayer.addLayer(marker);
  }

  syncLayerVisibility();
}

function rebuildWildfireLayer() {
  if (state.wildfireLayer) {
    map.removeLayer(state.wildfireLayer);
  }

  state.wildfireLayer = L.geoJSON(state.wildfires, {
    style: {
      color: "#ff784f",
      weight: 1.5,
      fillColor: "#ff4f00",
      fillOpacity: 0.18,
      opacity: 0.9,
    },
    onEachFeature(feature, layer) {
      layer.bindPopup(wildfirePopup(feature));
    },
  });

  syncLayerVisibility();
}

function centerOfAlert(alert) {
  const bounds = L.geoJSON(alert).getBounds();
  return bounds.isValid() ? bounds.getCenter() : [39.8, -98.6];
}

function renderModes() {
  ui.modeButtons.innerHTML = "";
  for (const mode of MODES) {
    const button = document.createElement("button");
    button.className = `mode-btn ${state.activeMode === mode.id ? "active" : ""}`;
    button.textContent = mode.label;
    button.addEventListener("click", () => applyMode(mode.id));
    ui.modeButtons.appendChild(button);
  }
}

function renderFilters() {
  ui.filterChips.innerHTML = "";
  for (const filter of FILTERS) {
    const button = document.createElement("button");
    button.className = `chip-btn ${state.activeFilter === filter.id ? "active" : ""}`;
    button.textContent = filter.label;
    button.addEventListener("click", () => {
      state.activeFilter = filter.id;
      renderFilters();
      rebuildAlertLayer();
      renderSummary();
      renderAlertList();
    });
    ui.filterChips.appendChild(button);
  }
}

function renderSummary() {
  const currentAlerts = filteredAlerts();
  const tornadoWarnings = state.alerts.filter((alert) => alert.isTornadoWarning).length;
  const wildfireCount = state.wildfires.length;
  const severeCount = state.alerts.filter((alert) => ["tornado", "severe"].includes(alert.category)).length;
  const marineCount = state.alerts.filter((alert) => alert.category === "marine").length;
  const floodCount = state.alerts.filter((alert) => alert.category === "flood").length;

  ui.summaryStats.innerHTML = [
    ["Visible Alerts", currentAlerts.length],
    ["Tornado Warnings", tornadoWarnings],
    ["Severe Alerts", severeCount],
    ["Flood Alerts", floodCount],
    ["Marine Alerts", marineCount],
    ["Wildfire Perimeters", wildfireCount],
  ]
    .map(([label, value]) => `<div class="stat-card"><span>${label}</span><strong>${value}</strong></div>`)
    .join("");
}

function renderAlertList() {
  const currentAlerts = filteredAlerts();
  if (!currentAlerts.length) {
    ui.alertList.innerHTML = '<div class="empty-state">No active alerts match this filter right now.</div>';
    return;
  }

  ui.alertList.innerHTML = "";
  for (const alert of currentAlerts.slice(0, 150)) {
    const props = alert.properties;
    const card = document.createElement("article");
    card.className = "alert-card";
    card.innerHTML = `
      <h3>${escapeHtml(props.event)}</h3>
      <div class="alert-meta">
        ${escapeHtml(props.areaDesc || "Unknown area")}<br>
        Ends ${escapeHtml(formatDate(props.ends))} (${escapeHtml(relativeTime(props.ends))})
      </div>
      <div class="badge-row">
        <span class="badge" style="background:${categoryColor(alert.category)}22;color:${categoryColor(alert.category)};border:1px solid ${categoryColor(alert.category)}55">${escapeHtml(alert.category)}</span>
        <span class="badge" style="background:#ffffff10;color:#dbe7ee;border:1px solid #ffffff1a">${escapeHtml(props.severity || "Unknown")}</span>
      </div>
    `;
    card.addEventListener("click", () => focusAlert(alert));
    ui.alertList.appendChild(card);
  }
}

function focusAlert(alert) {
  const geo = L.geoJSON(alert);
  const bounds = geo.getBounds();
  if (bounds.isValid()) {
    map.fitBounds(bounds.pad(0.5));
  }
}

function renderStatus(message = "") {
  const parts = [];
  if (message) parts.push(message);
  parts.push(`Alerts source: NWS active alerts API${state.lastAlertRefresh ? `, refreshed ${formatDate(state.lastAlertRefresh)}` : ""}.`);
  parts.push(`Wildfire source: WFIGS/NIFC current perimeter feed${state.lastWildfireRefresh ? `, refreshed ${formatDate(state.lastWildfireRefresh)}` : ""}.`);
  parts.push("Radar overlay: NOAA MRMS composite radar. Satellite overlays: NASA GIBS GOES-East layers.");
  ui.statusBox.textContent = parts.join(" ");
  ui.timestamp.textContent = `Updated ${formatDate(new Date())}`;
}

function syncLayerVisibility() {
  const toggleMap = [
    [state.alertLayer, ui.toggleAlerts.checked],
    [state.wildfireLayer, ui.toggleWildfires.checked],
    [state.tornadoLayer, ui.toggleTornadoIcons.checked && ui.toggleAlerts.checked],
    [radarLayer, ui.toggleRadar.checked],
    [goesGeoColorLayer, ui.toggleGeoColor.checked],
    [goesInfraredLayer, ui.toggleInfrared.checked],
  ];

  for (const [layer, shouldShow] of toggleMap) {
    if (!layer) continue;
    const onMap = map.hasLayer(layer);
    if (shouldShow && !onMap) layer.addTo(map);
    if (!shouldShow && onMap) map.removeLayer(layer);
  }
}

function applyMode(modeId) {
  state.activeMode = modeId;

  const presets = {
    overview: { filter: "all", alerts: true, radar: false, geo: false, infrared: false, wildfires: false, tornadoIcons: true },
    severe: { filter: "severe", alerts: true, radar: true, geo: false, infrared: false, wildfires: false, tornadoIcons: true },
    satellite: { filter: "all", alerts: true, radar: false, geo: true, infrared: true, wildfires: false, tornadoIcons: true },
    fire: { filter: "fire", alerts: true, radar: false, geo: false, infrared: false, wildfires: true, tornadoIcons: false },
    marine: { filter: "marine", alerts: true, radar: true, geo: false, infrared: false, wildfires: false, tornadoIcons: false },
    winter: { filter: "winter", alerts: true, radar: true, geo: false, infrared: true, wildfires: false, tornadoIcons: false },
  };

  const preset = presets[modeId];
  state.activeFilter = preset.filter;
  ui.toggleAlerts.checked = preset.alerts;
  ui.toggleRadar.checked = preset.radar;
  ui.toggleGeoColor.checked = preset.geo;
  ui.toggleInfrared.checked = preset.infrared;
  ui.toggleWildfires.checked = preset.wildfires;
  ui.toggleTornadoIcons.checked = preset.tornadoIcons;

  renderModes();
  renderFilters();
  rebuildAlertLayer();
  rebuildWildfireLayer();
  renderSummary();
  renderAlertList();
}

async function refreshData(showStatus = true) {
  if (state.loading) return;
  state.loading = true;
  if (showStatus) renderStatus("Refreshing live feeds...");

  const results = await Promise.allSettled([loadAlerts(), loadWildfires()]);
  const errors = results
    .filter((result) => result.status === "rejected")
    .map((result) => result.reason?.message || "Unknown error");

  if (!errors.length) {
    rebuildAlertLayer();
    rebuildWildfireLayer();
    renderSummary();
    renderAlertList();
    renderStatus("Live data loaded.");
  } else {
    rebuildAlertLayer();
    rebuildWildfireLayer();
    renderSummary();
    renderAlertList();
    renderStatus(`Some feeds failed: ${errors.join(" | ")}`);
  }

  state.loading = false;
}

function bindEvents() {
  ui.refreshBtn.addEventListener("click", () => refreshData());

  [
    ui.toggleAlerts,
    ui.toggleRadar,
    ui.toggleGeoColor,
    ui.toggleInfrared,
    ui.toggleWildfires,
    ui.toggleTornadoIcons,
  ].forEach((checkbox) => {
    checkbox.addEventListener("change", syncLayerVisibility);
  });
}

function initialize() {
  renderModes();
  renderFilters();
  renderStatus();
  bindEvents();
  applyMode("overview");
  refreshData(false);
  setInterval(() => refreshData(false), 120000);
}

initialize();
