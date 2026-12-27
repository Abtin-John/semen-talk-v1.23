import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useTheme } from '../../contexts/ThemeContext';

export interface MapExtraMarker {
  id: string;
  lat: number;
  lng: number;
  label: string;
  isLive?: boolean;
}

interface TelegramMapViewProps {
  lat: number;
  lng: number;
  zoom?: number;
  interactive?: boolean;
  isLive?: boolean;
  extraMarkers?: MapExtraMarker[];
  onChangePosition?: (lat: number, lng: number) => void;
  className?: string;
}

function createPinIcon(isLive: boolean): L.DivIcon {
  const html = isLive
    ? `
      <div style="position:relative;width:34px;height:34px;display:flex;align-items:center;justify-content:center;">
        <span style="position:absolute;inset:0;border-radius:9999px;background:rgba(16,185,129,0.38);animation:ping 1.6s cubic-bezier(0,0,0.2,1) infinite;"></span>
        <span style="position:relative;width:18px;height:18px;border-radius:9999px;background:#10b981;border:3px solid #ffffff;box-shadow:0 3px 10px rgba(0,0,0,0.35);"></span>
      </div>
    `
    : `
      <div style="position:relative;width:30px;height:36px;display:flex;align-items:center;justify-content:center;filter:drop-shadow(0 4px 8px rgba(0,0,0,0.35));">
        <svg width="28" height="34" viewBox="0 0 28 34" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M14 0C6.268 0 0 6.268 0 14c0 9.625 12.25 19.05 13.11 19.705a1.5 1.5 0 0 0 1.78 0C15.75 33.05 28 23.625 28 14 28 6.268 21.732 0 14 0Z" fill="#ef4444"/>
          <circle cx="14" cy="13.5" r="5.5" fill="#ffffff"/>
        </svg>
      </div>
    `;

  return L.divIcon({
    html,
    className: 'telegram-leaflet-pin',
    iconSize: isLive ? [34, 34] : [30, 36],
    iconAnchor: isLive ? [17, 17] : [15, 34],
  });
}

export const TelegramMapView: React.FC<TelegramMapViewProps> = ({
  lat,
  lng,
  zoom = 15,
  interactive = false,
  isLive = false,
  extraMarkers,
  onChangePosition,
  className = 'w-full h-36',
}) => {
  const { resolvedTheme } = useTheme();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const extraLayerRef = useRef<L.LayerGroup | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const onChangeRef = useRef(onChangePosition);
  onChangeRef.current = onChangePosition;

  const isDark = resolvedTheme === 'dark';

  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    const map = L.map(el, {
      center: [lat, lng],
      zoom,
      zoomControl: interactive,
      attributionControl: false,
      dragging: interactive,
      scrollWheelZoom: interactive,
      doubleClickZoom: interactive,
      touchZoom: interactive,
      boxZoom: interactive,
      keyboard: interactive,
    });

    const tileUrl = isDark
      ? 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png'
      : 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png';

    const tileLayer = L.tileLayer(tileUrl, {
      subdomains: 'abcd',
      maxZoom: 19,
    }).addTo(map);

    const marker = L.marker([lat, lng], {
      icon: createPinIcon(isLive),
      draggable: interactive,
    }).addTo(map);

    const extraLayer = L.layerGroup().addTo(map);

    if (interactive) {
      map.on('click', (e: L.LeafletMouseEvent) => {
        const nextLat = Number(e.latlng.lat.toFixed(6));
        const nextLng = Number(e.latlng.lng.toFixed(6));
        marker.setLatLng([nextLat, nextLng]);
        onChangeRef.current?.(nextLat, nextLng);
      });

      marker.on('dragend', () => {
        const pos = marker.getLatLng();
        onChangeRef.current?.(Number(pos.lat.toFixed(6)), Number(pos.lng.toFixed(6)));
      });
    }

    mapRef.current = map;
    markerRef.current = marker;
    extraLayerRef.current = extraLayer;
    tileLayerRef.current = tileLayer;

    // Ensure proper sizing inside modals / animated containers
    const resizeTimer = window.setTimeout(() => {
      map.invalidateSize();
    }, 120);

    return () => {
      window.clearTimeout(resizeTimer);
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
      extraLayerRef.current = null;
      tileLayerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update tile theme if light/dark changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !tileLayerRef.current) return;
    const nextUrl = isDark
      ? 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png'
      : 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png';
    tileLayerRef.current.setUrl(nextUrl);
  }, [isDark]);

  // Update marker icon when live state changes
  useEffect(() => {
    if (markerRef.current) {
      markerRef.current.setIcon(createPinIcon(isLive));
    }
  }, [isLive]);

  // Update center & marker when coordinates change externally
  useEffect(() => {
    const map = mapRef.current;
    const marker = markerRef.current;
    if (!map || !marker) return;
    const current = marker.getLatLng();
    if (Math.abs(current.lat - lat) > 0.000005 || Math.abs(current.lng - lng) > 0.000005) {
      marker.setLatLng([lat, lng]);
      map.panTo([lat, lng], { animate: true });
    }
  }, [lat, lng]);

  // Render extra markers if provided
  useEffect(() => {
    const map = mapRef.current;
    const layer = extraLayerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();
    if (!extraMarkers || extraMarkers.length === 0) return;

    const boundsPoints: [number, number][] = [[lat, lng]];
    for (const item of extraMarkers) {
      const m = L.marker([item.lat, item.lng], {
        icon: createPinIcon(Boolean(item.isLive)),
      });
      if (item.label) {
        m.bindTooltip(item.label, {
          permanent: true,
          direction: 'top',
          offset: [0, -14],
        });
      }
      m.addTo(layer);
      boundsPoints.push([item.lat, item.lng]);
    }
    if (boundsPoints.length > 1) {
      map.fitBounds(L.latLngBounds(boundsPoints), { padding: [36, 36], maxZoom: 15 });
    }
  }, [extraMarkers, lat, lng]);

  return (
    <div
      ref={containerRef}
      className={`relative z-0 isolate overflow-hidden bg-[var(--bg-subtle)] ${
        interactive ? '' : 'pointer-events-none'
      } ${className}`}
    />
  );
};
