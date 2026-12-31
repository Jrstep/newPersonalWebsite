import * as maplibregl from "./maplibre/maplibre-gl.mjs";

const dataNode = document.getElementById("map-data");
const mapNode = document.getElementById("unit-map");

if (dataNode && mapNode) {
  const data = JSON.parse(dataNode.textContent);
  const map = new maplibregl.Map({
    container: mapNode,
    style: "https://tiles.openfreemap.org/styles/positron",
    center: [-117.0, 46.732],
    zoom: 13,
    scrollZoom: false,
    attributionControl: false,
  });

  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
  map.addControl(new maplibregl.AttributionControl({ compact: true }), "bottom-right");

  const bounds = new maplibregl.LngLatBounds();

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (character) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    }[character]));
  }

  (data.places || []).forEach((place) => {
    const marker = document.createElement("button");
    marker.type = "button";
    marker.className = "map-marker map-marker-unit";
    marker.setAttribute("aria-label", place.label);

    const links = (place.units || []).map((unit) => (
      `<a href="${escapeHtml(unit.href)}">${escapeHtml(unit.address)}</a>`
    )).join("");
    const popup = new maplibregl.Popup({
      offset: 16,
      closeButton: false,
      maxWidth: "240px",
    }).setHTML(`<strong>${escapeHtml(place.label)}</strong>${links}`);

    new maplibregl.Marker({ element: marker, anchor: "center" })
      .setLngLat([place.lon, place.lat])
      .setPopup(popup)
      .addTo(map);
    bounds.extend([place.lon, place.lat]);
  });

  if (data.campus) {
    const marker = document.createElement("div");
    marker.className = "map-marker map-marker-campus";
    marker.innerHTML = `<span class="campus-label">${escapeHtml(data.campus.name)}</span><span class="campus-pin"></span>`;
    new maplibregl.Marker({ element: marker, anchor: "bottom" })
      .setLngLat([data.campus.lon, data.campus.lat])
      .addTo(map);
    bounds.extend([data.campus.lon, data.campus.lat]);
  }

  map.on("load", () => {
    if (!bounds.isEmpty()) {
      map.fitBounds(bounds, { padding: 64, maxZoom: 14.5, duration: 0 });
    }
    map.resize();
  });

  window.addEventListener("resize", () => map.resize());
}
