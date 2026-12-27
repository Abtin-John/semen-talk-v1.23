import React, { useEffect, useState } from 'react';
import {
  Crosshair,
  ExternalLink,
  Loader2,
  MapPin,
  Navigation,
  Radio,
  X,
} from 'lucide-react';
import { TelegramMapView, type MapExtraMarker } from '../chat/TelegramMapView';
import {
  buildGoogleMapsDirectionsUrl,
  buildGoogleMapsQueryUrl,
  buildGoogleMapsSearchUrl,
  isRsvpLiveLocationActive,
  parseCoordsFromMapLink,
  parseRsvpReasonAndLiveLocation,
  type RsvpLiveLocation,
} from '../../lib/party';
import type { LanguageCode, PartyRsvp, Profile } from '../../types/database';

interface PartyLocationPickerModalProps {
  open: boolean;
  onClose: () => void;
  lang: LanguageCode;
  title: string;
  subtitle?: string;
  initialLat?: number;
  initialLng?: number;
  initialLabel?: string;
  labelPlaceholder?: string;
  showLabelInput?: boolean;
  isLive?: boolean;
  showDurationSelector?: boolean;
  confirmLabel?: string;
  onConfirm: (result: { lat: number; lng: number; label: string; liveMinutes: number }) => void;
}

export const PartyLocationPickerModal: React.FC<PartyLocationPickerModalProps> = ({
  open,
  onClose,
  lang,
  title,
  subtitle,
  initialLat = 35.7219,
  initialLng = 51.3347,
  initialLabel = '',
  labelPlaceholder,
  showLabelInput = true,
  isLive = false,
  showDurationSelector = false,
  confirmLabel,
  onConfirm,
}) => {
  const isFa = lang === 'fa';
  const [latStr, setLatStr] = useState(initialLat.toFixed(6));
  const [lngStr, setLngStr] = useState(initialLng.toFixed(6));
  const [label, setLabel] = useState(initialLabel);
  const [liveMinutes, setLiveMinutes] = useState<number>(60);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setLatStr(initialLat.toFixed(6));
    setLngStr(initialLng.toFixed(6));
    setLabel(initialLabel);
    setGpsError(null);
  }, [open, initialLat, initialLng, initialLabel]);

  if (!open) return null;

  const parsedLat = Number(latStr);
  const parsedLng = Number(lngStr);
  const safeLat = Number.isFinite(parsedLat) && parsedLat >= -90 && parsedLat <= 90 ? parsedLat : initialLat;
  const safeLng = Number.isFinite(parsedLng) && parsedLng >= -180 && parsedLng <= 180 ? parsedLng : initialLng;
  const googlePreviewUrl = buildGoogleMapsSearchUrl(safeLat, safeLng);

  const handleUseGps = () => {
    setGpsError(null);
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsError(isFa ? 'موقعیت‌یاب دستگاه در دسترس نیست.' : 'Geolocation is unavailable.');
      return;
    }
    setGpsLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLatStr(pos.coords.latitude.toFixed(6));
        setLngStr(pos.coords.longitude.toFixed(6));
        setGpsLoading(false);
      },
      () => {
        setGpsLoading(false);
        setGpsError(isFa ? 'دسترسی به موقعیت فعلی ممکن نشد.' : 'Could not fetch current GPS location.');
      },
      { enableHighAccuracy: true, timeout: 7000 },
    );
  };

  const handleConfirm = () => {
    if (!Number.isFinite(parsedLat) || !Number.isFinite(parsedLng) || parsedLat < -90 || parsedLat > 90 || parsedLng < -180 || parsedLng > 180) {
      setGpsError(isFa ? 'مختصات وارد شده معتبر نیست.' : 'Invalid coordinates.');
      return;
    }
    onConfirm({
      lat: parsedLat,
      lng: parsedLng,
      label: label.trim(),
      liveMinutes,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
      >
        <div className="px-4 py-3 border-b border-[var(--border-hairline)] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className={`w-8 h-8 rounded-full flex items-center justify-center text-white shrink-0 ${
                isLive ? 'bg-emerald-500' : 'bg-[var(--accent)]'
              }`}
            >
              {isLive ? <Radio className="w-4 h-4" /> : <MapPin className="w-4 h-4" />}
            </span>
            <div className="min-w-0">
              <h3 className="text-sm font-bold truncate">{title}</h3>
              {subtitle && <p className="text-[11px] text-[var(--text-muted)] truncate">{subtitle}</p>}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isFa ? 'بستن' : 'Close'}
            className="p-1.5 rounded-full hover:bg-[var(--bg-subtle)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3 overflow-y-auto">
          <div className="relative rounded-2xl overflow-hidden border border-[var(--border-hairline)]">
            <TelegramMapView
              lat={safeLat}
              lng={safeLng}
              zoom={15}
              interactive={true}
              isLive={isLive}
              onChangePosition={(nextLat, nextLng) => {
                setLatStr(nextLat.toFixed(6));
                setLngStr(nextLng.toFixed(6));
                setGpsError(null);
              }}
              className="w-full h-56 sm:h-64"
            />

            <button
              type="button"
              onClick={handleUseGps}
              title={isFa ? 'موقعیت فعلی من' : 'Use current GPS'}
              aria-label={isFa ? 'موقعیت فعلی من' : 'Use current GPS'}
              className="absolute bottom-3 end-3 z-[401] w-10 h-10 rounded-full bg-[var(--bg-surface-elevated)]/95 backdrop-blur-md border border-[var(--border-hairline)] shadow-lg flex items-center justify-center text-[var(--accent)] hover:bg-[var(--accent)] hover:text-white transition-colors cursor-pointer"
            >
              {gpsLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Crosshair className="w-4 h-4" />}
            </button>

            <a
              href={googlePreviewUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="absolute top-2.5 end-2.5 z-[401] inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-black/60 backdrop-blur-md text-white text-[10.5px] font-semibold hover:bg-[var(--accent)] transition-colors"
            >
              <span>Google Maps</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>

          {gpsError && (
            <div className="text-[11px] text-amber-500 bg-amber-500/10 px-3 py-1.5 rounded-xl">{gpsError}</div>
          )}

          {showDurationSelector && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold text-[var(--text-muted)] px-1">
                {isFa ? 'مدت اشتراک موقعیت زنده' : 'Live sharing duration'}
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {[
                  { mins: 15, en: '15m', fa: '۱۵ دقیقه' },
                  { mins: 60, en: '1h', fa: '۱ ساعت' },
                  { mins: 180, en: '3h', fa: '۳ ساعت' },
                  { mins: 480, en: '8h', fa: '۸ ساعت' },
                ].map((opt) => (
                  <button
                    key={opt.mins}
                    type="button"
                    onClick={() => setLiveMinutes(opt.mins)}
                    className={`py-1.5 px-2 rounded-xl text-[11px] font-semibold border transition-colors cursor-pointer ${
                      liveMinutes === opt.mins
                        ? 'bg-emerald-500/15 border-emerald-500 text-emerald-500'
                        : 'border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
                    }`}
                  >
                    {isFa ? opt.fa : opt.en}
                  </button>
                ))}
              </div>
            </div>
          )}

          {showLabelInput && (
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder={labelPlaceholder || (isFa ? 'نام مکان یا آدرس (اختیاری)' : 'Location name / address (optional)')}
              className="app-input w-full min-h-[40px] px-3 rounded-xl text-xs"
            />
          )}

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[10px] text-[var(--text-muted)] block mb-0.5 px-1">
                {isFa ? 'عرض جغرافیایی (Lat)' : 'Latitude'}
              </label>
              <input
                type="text"
                dir="ltr"
                value={latStr}
                onChange={(e) => setLatStr(e.target.value)}
                className="app-input w-full h-8 px-2.5 rounded-xl text-xs font-mono-num"
              />
            </div>
            <div>
              <label className="text-[10px] text-[var(--text-muted)] block mb-0.5 px-1">
                {isFa ? 'طول جغرافیایی (Lng)' : 'Longitude'}
              </label>
              <input
                type="text"
                dir="ltr"
                value={lngStr}
                onChange={(e) => setLngStr(e.target.value)}
                className="app-input w-full h-8 px-2.5 rounded-xl text-xs font-mono-num"
              />
            </div>
          </div>

          <button
            type="button"
            onClick={handleConfirm}
            className={`w-full min-h-[42px] rounded-full text-white text-xs font-semibold cursor-pointer shadow-sm transition-colors ${
              isLive ? 'bg-emerald-500 hover:bg-emerald-600' : 'bg-[var(--accent)] hover:bg-[var(--accent-hover)]'
            }`}
          >
            {confirmLabel || (isFa ? 'تایید موقعیت' : 'Confirm Location')}
          </button>
        </div>
      </div>
    </div>
  );
};

export const PartyVenueMapCard: React.FC<{
  location: string;
  mapLink?: string | null;
  lang: LanguageCode;
}> = ({ location, mapLink, lang }) => {
  const isFa = lang === 'fa';
  const coords = parseCoordsFromMapLink(mapLink);
  const openUrl = coords
    ? buildGoogleMapsSearchUrl(coords.lat, coords.lng)
    : mapLink?.trim() || buildGoogleMapsQueryUrl(location);
  const directionsUrl = coords ? buildGoogleMapsDirectionsUrl(coords.lat, coords.lng) : openUrl;

  if (coords) {
    return (
      <div className="rounded-2xl overflow-hidden border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/60">
        <a
          href={openUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="block relative group cursor-pointer"
          aria-label={isFa ? 'باز کردن محل مهمانی در گوگل مپ' : 'Open party location in Google Maps'}
        >
          <TelegramMapView
            lat={coords.lat}
            lng={coords.lng}
            zoom={15}
            interactive={false}
            className="w-full h-36 sm:h-44"
          />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-black/45 via-black/15 to-transparent" />
          <div className="absolute top-2.5 end-2.5 z-10 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-black/60 backdrop-blur-md text-white text-[10.5px] font-semibold group-hover:bg-[var(--accent)] transition-colors">
            <span>Google Maps</span>
            <ExternalLink className="w-3 h-3" />
          </div>
        </a>

        <div className="px-3.5 py-2.5 flex items-center justify-between gap-2.5">
          <a href={openUrl} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1 group">
            <div className="flex items-center gap-1.5 min-w-0">
              <MapPin className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
              <span className="text-xs sm:text-sm font-semibold truncate group-hover:text-[var(--accent)] transition-colors">
                {location}
              </span>
            </div>
            <div className="text-[11px] font-mono-num text-[var(--text-muted)] truncate mt-0.5">
              {coords.lat.toFixed(5)}, {coords.lng.toFixed(5)} · {isFa ? 'مشاهده در گوگل مپ' : 'Open in Google Maps'}
            </div>
          </a>

          <a
            href={directionsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] hover:bg-[var(--accent)] hover:text-white text-xs font-semibold shrink-0 transition-colors"
          >
            <Navigation className="w-3.5 h-3.5" />
            <span>{isFa ? 'مسیریابی' : 'Directions'}</span>
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/70 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
      <div className="flex items-center gap-2 min-w-0">
        <span className="w-8 h-8 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
          <MapPin className="w-4 h-4" />
        </span>
        <div className="min-w-0">
          <div className="text-xs font-semibold truncate">{location}</div>
          <div className="text-[10.5px] text-[var(--text-muted)]">
            {isFa ? 'جستجو یا مسیریابی در گوگل مپ' : 'Find or get directions on Google Maps'}
          </div>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <a
          href={openUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold transition-colors"
        >
          <Navigation className="w-3.5 h-3.5" />
          <span>{isFa ? 'گوگل مپ' : 'Google Maps'}</span>
          <ExternalLink className="w-3 h-3" />
        </a>
      </div>
    </div>
  );
};

function formatShortRemaining(liveLoc: RsvpLiveLocation, nowMs: number, isFa: boolean): string {
  if (!liveLoc.liveUntil) return isFa ? 'زنده' : 'Live';
  const diff = new Date(liveLoc.liveUntil).getTime() - nowMs;
  if (!Number.isFinite(diff) || diff <= 0) return isFa ? 'پایان یافت' : 'Ended';
  const mins = Math.ceil(diff / 60000);
  if (mins >= 60) {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return isFa
      ? m > 0
        ? `${h} س ${m} د`
        : `${h} ساعت`
      : m > 0
      ? `${h}h ${m}m`
      : `${h}h`;
  }
  return isFa ? `${mins} دقیقه` : `${mins}m`;
}

export const PartyLiveAttendeesRadar: React.FC<{
  rsvps: PartyRsvp[];
  partyMapLink?: string | null;
  partyLocationName: string;
  nowTick: number;
  lang: LanguageCode;
  onInspectProfile: (userId: string, profile?: Profile | null) => void;
}> = ({ rsvps, partyMapLink, partyLocationName, nowTick, lang, onInspectProfile }) => {
  const isFa = lang === 'fa';
  const [expanded, setExpanded] = useState(true);

  const liveGuests = rsvps
    .map((r) => {
      const parsed = parseRsvpReasonAndLiveLocation(r.reason);
      return { rsvp: r, liveLocation: parsed.liveLocation };
    })
    .filter(
      (item): item is { rsvp: PartyRsvp; liveLocation: RsvpLiveLocation } =>
        Boolean(item.liveLocation) &&
        (item.rsvp.status === 'coming' || item.rsvp.status === 'late') &&
        isRsvpLiveLocationActive(item.liveLocation, nowTick),
    );

  if (liveGuests.length === 0) return null;

  const venueCoords = parseCoordsFromMapLink(partyMapLink);
  const centerLat = venueCoords?.lat ?? liveGuests[0].liveLocation.lat;
  const centerLng = venueCoords?.lng ?? liveGuests[0].liveLocation.lng;

  const extraMarkers: MapExtraMarker[] = [
    ...(venueCoords
      ? [
          {
            id: 'party-venue',
            lat: venueCoords.lat,
            lng: venueCoords.lng,
            label: partyLocationName,
            isLive: false,
          },
        ]
      : []),
    ...liveGuests.map((g) => ({
      id: g.rsvp.user_id,
      lat: g.liveLocation.lat,
      lng: g.liveLocation.lng,
      label: g.rsvp.profile?.display_name || g.rsvp.profile?.username || g.rsvp.user_id.slice(0, 6),
      isLive: true,
    })),
  ];

  return (
    <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/6 p-3.5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse shrink-0" />
          <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 truncate">
            {isFa
              ? `موقعیت زنده مهمان‌ها (${liveGuests.length})`
              : `Guests Sharing Live Location (${liveGuests.length})`}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer shrink-0"
        >
          {expanded ? (isFa ? 'بستن نقشه' : 'Hide map') : isFa ? 'نمایش روی نقشه' : 'Show on map'}
        </button>
      </div>

      {expanded && (
        <div className="rounded-2xl overflow-hidden border border-emerald-500/25">
          <TelegramMapView
            lat={centerLat}
            lng={centerLng}
            zoom={13}
            interactive={false}
            isLive={!venueCoords}
            extraMarkers={extraMarkers}
            className="w-full h-44 sm:h-52"
          />
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {liveGuests.map(({ rsvp, liveLocation }) => {
          const name = rsvp.profile?.display_name || rsvp.profile?.username || rsvp.user_id.slice(0, 6);
          const gmapsUrl = buildGoogleMapsSearchUrl(liveLocation.lat, liveLocation.lng);
          const remText = formatShortRemaining(liveLocation, nowTick, isFa);
          return (
            <div
              key={rsvp.user_id}
              className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-[var(--bg-surface-elevated)] border border-emerald-500/30 text-[11px]"
            >
              <button
                type="button"
                onClick={() => onInspectProfile(rsvp.user_id, rsvp.profile)}
                className="font-semibold hover:text-[var(--accent)] cursor-pointer"
              >
                {name}
              </button>
              <span className="text-emerald-600 dark:text-emerald-400 font-mono-num">· {remText}</span>
              <a
                href={gmapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[var(--accent)] font-semibold hover:underline"
              >
                <span>Google Maps</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          );
        })}
      </div>
    </div>
  );
};
