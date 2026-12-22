const CONFIG = {
    // Published Google Sheet (File > Share > Publish to web > CSV)
    googleSheetsCSV: 'https://docs.google.com/spreadsheets/d/e/2PACX-1vT1G0hbqKv6JwLue6MbWrkI-nOY6Pe2b5C3UZUuuHxMlSBiYRKq7M6A5-Mv7oBHsCaWbVlxraj3SSKJ/pub?output=csv',
    styleUrl: 'https://tiles.openfreemap.org/styles/positron',
    terrainTiles: 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png',
    defaultCenter: [-98.5795, 39.8283],
    defaultZoom: 3.2
};

const COLORS = {
    paper: '#f4f1ea',
    water: '#cbdbe1',
    park: '#e3e6d3',
    caught: '#5d6b3c',
    notCaught: '#a59f92',
    ink: '#1f2a24'
};

const map = new maplibregl.Map({
    container: 'map',
    style: CONFIG.styleUrl,
    center: CONFIG.defaultCenter,
    zoom: CONFIG.defaultZoom,
    attributionControl: { compact: true },
    cooperativeGestures: true
});

map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-left');

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[c]));

// Recolor the basemap to the site palette and add hillshade beneath the labels
const styleBasemap = () => {
    const layers = map.getStyle().layers;
    const firstSymbolId = layers.find((layer) => layer.type === 'symbol')?.id;

    layers.forEach((layer) => {
        if (layer.type === 'background') {
            map.setPaintProperty(layer.id, 'background-color', COLORS.paper);
        } else if (layer.type === 'fill' && /water/.test(layer.id)) {
            map.setPaintProperty(layer.id, 'fill-color', COLORS.water);
        } else if (layer.type === 'fill' && /park|wood|forest|grass/.test(layer.id)) {
            map.setPaintProperty(layer.id, 'fill-color', COLORS.park);
        }
    });

    map.addSource('terrain', {
        type: 'raster-dem',
        tiles: [CONFIG.terrainTiles],
        encoding: 'terrarium',
        tileSize: 256,
        maxzoom: 13,
        attribution: 'Terrain: <a href="https://registry.opendata.aws/terrain-tiles/">AWS Terrain Tiles</a>'
    });

    map.addLayer({
        id: 'hillshade',
        type: 'hillshade',
        source: 'terrain',
        paint: {
            'hillshade-exaggeration': 0.35,
            'hillshade-shadow-color': '#7d7466',
            'hillshade-highlight-color': '#ffffff',
            'hillshade-accent-color': '#8a8170'
        }
    }, firstSymbolId);
};

const getRowValue = (row, possibleKeys) => {
    for (const key of possibleKeys) {
        if (Object.prototype.hasOwnProperty.call(row, key)) {
            return row[key];
        }
    }
    const rowKeys = Object.keys(row);
    for (const possibleKey of possibleKeys) {
        const found = rowKeys.find((k) => k.toLowerCase().trim() === possibleKey.toLowerCase().trim());
        if (found) {
            return row[found];
        }
    }
    return undefined;
};

const isCaught = (value) => {
    const v = (value || '').toLowerCase().trim();
    return v !== '' && v !== 'no';
};

const toFeatures = (rows) => rows.map((row) => {
    const lat = parseFloat(getRowValue(row, ['LAT', 'Lat', 'lat', 'Latitude', 'latitude']));
    const lon = parseFloat(getRowValue(row, ['LON', 'Lon', 'lon', 'Longitude', 'longitude', 'LONG']));
    if (isNaN(lat) || isNaN(lon)) {
        return null;
    }
    const fishCaught = getRowValue(row, ['Fish Caught?', 'FishCaught', 'Fish Caught', 'fish caught?']) || '';
    return {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [lon, lat] },
        properties: {
            name: getRowValue(row, ['Location Name', 'LocationName', 'location name', 'Location']) || 'Unnamed location',
            caught: isCaught(fishCaught),
            fishCaught,
            flies: getRowValue(row, ['Flies used', 'FliesUsed', 'Flies Used', 'flies used']) || '',
            notes: getRowValue(row, ['Location Notes', 'LocationNotes', 'Notes', 'notes']) || '',
            lat,
            lon
        }
    };
}).filter(Boolean);

const popupRow = (label, value, fallback) => `
    <div class="popup-row">
        <span class="popup-label">${label}</span>
        <span class="popup-value${value ? '' : ' empty'}">${value ? escapeHtml(value) : fallback}</span>
    </div>`;

const createPopupContent = (p) => `
    <div class="popup-header">
        <span class="popup-dot" style="background:${p.caught ? COLORS.caught : COLORS.notCaught}"></span>
        ${escapeHtml(p.name)}
    </div>
    <div class="popup-content">
        ${popupRow('Fish caught', p.fishCaught, 'Not specified')}
        ${popupRow('Flies used', p.flies, 'Not specified')}
        ${popupRow('Notes', p.notes, 'No notes')}
        ${popupRow('Coordinates', `${Number(p.lat).toFixed(4)}, ${Number(p.lon).toFixed(4)}`, '')}
    </div>`;

const addLocations = (features) => {
    map.addSource('locations', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features },
        generateId: true
    });

    map.addLayer({
        id: 'locations-halo',
        type: 'circle',
        source: 'locations',
        paint: {
            'circle-radius': ['case', ['boolean', ['feature-state', 'hover'], false], 20, 0],
            'circle-color': ['case', ['get', 'caught'], COLORS.caught, COLORS.notCaught],
            'circle-opacity': 0.2,
            'circle-radius-transition': { duration: 200 }
        }
    });

    map.addLayer({
        id: 'locations',
        type: 'circle',
        source: 'locations',
        paint: {
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 3, 6, 6, 8, 10, 10, 14, 12],
            'circle-color': ['case', ['get', 'caught'], COLORS.caught, COLORS.notCaught],
            'circle-stroke-color': '#ffffff',
            'circle-stroke-width': 2.5
        }
    });

    let hoveredId = null;
    const setHover = (id) => {
        if (hoveredId !== null) {
            map.setFeatureState({ source: 'locations', id: hoveredId }, { hover: false });
        }
        hoveredId = id;
        if (id !== null) {
            map.setFeatureState({ source: 'locations', id }, { hover: true });
        }
    };

    map.on('mousemove', 'locations', (e) => {
        map.getCanvas().style.cursor = 'pointer';
        setHover(e.features[0].id);
    });

    map.on('mouseleave', 'locations', () => {
        map.getCanvas().style.cursor = '';
        setHover(null);
    });

    map.on('click', 'locations', (e) => {
        const feature = e.features[0];
        new maplibregl.Popup({ offset: 14, maxWidth: '300px' })
            .setLngLat(feature.geometry.coordinates)
            .setHTML(createPopupContent(feature.properties))
            .addTo(map);
    });

    if (features.length > 0) {
        const bounds = new maplibregl.LngLatBounds();
        features.forEach((f) => bounds.extend(f.geometry.coordinates));
        setTimeout(() => {
            map.fitBounds(bounds, { padding: 70, maxZoom: 9, duration: 4000, essential: true });
        }, 600);
    }
};

const fetchCSV = async (url) => {
    // Published Google Sheets CSVs send Access-Control-Allow-Origin: *, so a direct fetch works;
    // the proxy is only a fallback.
    const sources = [url, `https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`];
    let lastError = null;

    for (const source of sources) {
        try {
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 15000);
            const response = await fetch(source, { signal: controller.signal });
            clearTimeout(timeoutId);

            if (!response.ok) {
                throw new Error(`HTTP ${response.status}`);
            }
            const text = await response.text();
            if (!text.trim()) {
                throw new Error('Empty response');
            }
            return Papa.parse(text, {
                header: true,
                skipEmptyLines: true,
                transformHeader: (header) => header.trim()
            }).data;
        } catch (error) {
            console.warn(`Failed to load ${source}:`, error);
            lastError = error;
        }
    }
    throw lastError;
};

const setLoading = (isLoading) => {
    document.getElementById('map-loading')?.classList.toggle('is-hidden', !isLoading);
};

const init = async () => {
    setLoading(true);
    const mapReady = mapLoaded;

    try {
        const [rows] = await Promise.all([fetchCSV(CONFIG.googleSheetsCSV), mapReady]);
        const features = toFeatures(rows);
        if (features.length === 0) {
            throw new Error('No valid locations found (check the LAT and LON columns).');
        }
        addLocations(features);
    } catch (error) {
        console.error('Error loading fishing locations:', error);
    } finally {
        setLoading(false);
    }
};

const mapLoaded = new Promise((resolve) => {
    map.once('load', () => {
        styleBasemap();
        resolve();
    });
});

init();
