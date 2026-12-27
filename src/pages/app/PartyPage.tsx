import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Calendar,
  CalendarClock,
  CalendarHeart,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  CloudOff,
  Copy,
  CreditCard,
  Crosshair,
  Edit2,
  ExternalLink,
  Flag,
  HardDriveDownload,
  ImagePlus,
  Loader2,
  Lock,
  MapPin,
  Navigation,
  Plus,
  Radio,
  Receipt,
  Sparkles,
  Star,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  PARTY_STATUS_ORDER,
  buildGoogleMapsDirectionsUrl,
  buildGoogleMapsQueryUrl,
  buildGoogleMapsSearchUrl,
  calculateIndividualSplit,
  castPartyVote,
  createPartyExpense,
  createPartyMemory,
  createPartyProposal,
  deletePartyMedia,
  deletePartyMemory,
  deletePartyProposal,
  encodeScheduleSuggestion,
  extractBankCardDigits,
  fetchPartiesBundle,
  formatBankCardNumber,
  formatTomanDots,
  getPartyStartTimestamp,
  getTimeUntilPartyStart,
  hasPartyStarted,
  isPartyEligibleForMemories,
  isPartyUpcoming,
  isRsvpLiveLocationActive,
  numberToPersianWords,
  parseCoordsFromMapLink,
  parseExpenseCategory,
  parseFormattedNumber,
  parseRsvpReasonAndLiveLocation,
  parseScheduleSuggestion,
  setPartyAttendance,
  subscribeToPartyRealtime,
  toggleConfirmPartyExpense,
  toggleSettleExpenseShare,
  updatePartyProposal,
  uploadPartyMedia,
  uploadPartyPoster,
  upsertPartyRsvp,
  validatePartyRsvpInput,
  type PartiesBundle,
  type RsvpLiveLocation,
  type ScheduleSuggestionLocation,
} from '../../lib/party';
import {
  JALALI_MONTHS_EN,
  JALALI_MONTHS_FA,
  JALALI_WEEKDAYS_SHORT_EN,
  JALALI_WEEKDAYS_SHORT_FA,
  formatShamsiDate,
  getIranianDayInfo,
  getIranianDayInfoFromIso,
  getShamsiMonthHolidays,
  getTodayIsoLocal,
  isoDateToJalali,
  jalaliDayOfWeek,
  jalaliMonthLength,
  jalaliToIsoDate,
  toPersianDigits,
} from '../../lib/jalali';
import { ShamsiDatePicker } from '../../components/party/ShamsiDatePicker';
import {
  PartyLiveAttendeesRadar,
  PartyLocationPickerModal,
  PartyVenueMapCard,
} from '../../components/party/PartyLocationComponents';
import { TelegramMapView } from '../../components/chat/TelegramMapView';
import { ReportModal } from '../../components/ReportModal';
import { UserProfileModal } from '../../components/UserProfileModal';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { useToast } from '../../contexts/ToastContext';
import { useSwipeBack } from '../../contexts/SwipeBackContext';
import { useCachedMedia } from '../../hooks/useCachedMedia';
import type {
  ExpenseSplitMode,
  PartyMedia,
  PartyProposal,
  PartyRsvpStatus,
  PartyStatus,
  PartyVote,
  Profile,
} from '../../types/database';

type PartyTab = 'upcoming' | 'calendar' | 'memories';

const PartyGalleryMediaCard: React.FC<{
  item: PartyMedia;
  canDelete: boolean;
  lang: 'en' | 'fa';
  onOpenLightbox: (url: string, caption?: string | null) => void;
  onDelete: () => void;
}> = ({ item, canDelete, lang, onOpenLightbox, onDelete }) => {
  const { t } = useLanguage();
  const {
    displayUrl,
    isCachedLocally,
    isExpiredOnServer,
    isAvailable,
    isCachingNow,
    retention,
    saveToDevice,
  } = useCachedMedia({
    bucket: 'party-media',
    storagePath: item.storage_path,
    signedUrl: item.signed_url,
    createdAt: item.created_at,
    isExpired: item.is_expired,
    mediaCategory: item.media_type === 'video' ? 'party_video' : 'party_photo',
    mimeType: item.media_type === 'video' ? 'video/mp4' : 'image/jpeg',
    fileName: item.caption || `party-${item.id}`,
    autoCache: item.media_type === 'photo',
    lang,
  });

  return (
    <div className="relative rounded-2xl overflow-hidden border border-[var(--border-hairline)] bg-[var(--bg-subtle)] group flex flex-col">
      {!isAvailable && isExpiredOnServer ? (
        <div className="h-40 px-3 flex flex-col items-center justify-center text-center gap-1.5 text-[var(--text-muted)]">
          <CloudOff className="w-6 h-6 opacity-75" />
          <span className="text-xs font-semibold">{t.chats.mediaExpiredTitle}</span>
          <span className="text-[10.5px] leading-snug opacity-80">{t.chats.partyMediaExpiredDesc}</span>
        </div>
      ) : (
        <>
          {displayUrl && item.media_type === 'photo' && (
            <button
              type="button"
              onClick={() => {
                void saveToDevice();
                onOpenLightbox(displayUrl, item.caption);
              }}
              className="w-full block cursor-pointer"
            >
              <img
                src={displayUrl}
                alt={item.caption ?? ''}
                className="w-full h-40 object-cover group-hover:scale-[1.03] transition-transform duration-200"
              />
            </button>
          )}
          {displayUrl && item.media_type === 'video' && (
            <video
              src={displayUrl}
              controls
              onPlay={() => void saveToDevice()}
              className="w-full h-40 object-cover bg-black"
            />
          )}
        </>
      )}

      {canDelete && (
        <button
          type="button"
          onClick={onDelete}
          aria-label={t.common.delete}
          className="absolute top-2 end-2 p-1.5 rounded-lg bg-black/60 text-white hover:bg-rose-600 cursor-pointer transition-colors"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      )}

      <div className="p-2.5 space-y-1">
        {item.caption && <div className="text-xs text-[var(--text-secondary)] truncate">{item.caption}</div>}
        {(isCachedLocally || (retention && !retention.expired)) && (
          <div className="flex items-center justify-between gap-1.5 text-[10px] text-[var(--text-muted)]">
            {isCachedLocally ? (
              <span className="inline-flex items-center gap-1 text-emerald-500 font-medium">
                <CheckCircle2 className="w-3 h-3 shrink-0" />
                <span>{t.chats.mediaSavedOnDevice}</span>
              </span>
            ) : retention && !retention.expired ? (
              <span className="inline-flex items-center gap-1 font-mono-num">
                <Clock className="w-3 h-3 shrink-0" />
                <span>{retention.label}</span>
              </span>
            ) : (
              <span />
            )}

            {!isCachedLocally && !isExpiredOnServer && isAvailable && (
              <button
                type="button"
                disabled={isCachingNow}
                onClick={() => void saveToDevice()}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[var(--bg-surface-elevated)] hover:bg-[var(--accent-soft)] text-[var(--accent)] font-semibold cursor-pointer transition-colors"
              >
                <HardDriveDownload className="w-3 h-3" />
                <span>{isCachingNow ? t.chats.savingToDevice : t.chats.saveToDeviceBtn}</span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export const PartyPage: React.FC = () => {
  const { profile, role } = useAuth();
  const { t, lang } = useLanguage();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const locale = lang === 'fa' ? 'fa-IR' : 'en-US';

  const [tab, setTab] = useState<PartyTab>('upcoming');
  const [isUpcomingExpanded, setIsUpcomingExpanded] = useState(false);
  const [selectedMemoryPartyId, setSelectedMemoryPartyId] = useState<string | null>(null);
  const [lightboxMediaUrl, setLightboxMediaUrl] = useState<{ url: string; caption?: string | null } | null>(null);
  const [bundle, setBundle] = useState<PartiesBundle | null>(null);
  const [loading, setLoading] = useState(true);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingPartyId, setEditingPartyId] = useState<string | null>(null);
  const [showReportModal, setShowReportModal] = useState(false);
  const [inspectProfile, setInspectProfile] = useState<{ userId: string; profile?: Profile | null } | null>(null);
  const [nowTick, setNowTick] = useState(() => Date.now());

  const selectedPartyId = searchParams.get('p');

  const { setCanSwipeBack } = useSwipeBack();
  const hasPartyBackBtn = isUpcomingExpanded || Boolean(selectedMemoryPartyId) || showCreateModal || Boolean(editingPartyId);
  useEffect(() => {
    setCanSwipeBack(hasPartyBackBtn, () => {
      if (showCreateModal || editingPartyId) {
        setShowCreateModal(false);
        setEditingPartyId(null);
      } else if (selectedMemoryPartyId) {
        setSelectedMemoryPartyId(null);
      } else if (isUpcomingExpanded) {
        setIsUpcomingExpanded(false);
      }
    });
    return () => setCanSwipeBack(false);
  }, [editingPartyId, hasPartyBackBtn, isUpcomingExpanded, selectedMemoryPartyId, setCanSwipeBack, showCreateModal]);

  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 10_000);
    return () => window.clearInterval(id);
  }, []);

  const todayStr = getTodayIsoLocal();
  const todayJalali = isoDateToJalali(todayStr) ?? { jy: 1405, jm: 8, jd: 23 };
  const [calYear, setCalYear] = useState(todayJalali.jy);
  const [calMonth, setCalMonth] = useState(todayJalali.jm);
  const [selectedCalDate, setSelectedCalDate] = useState<string>(todayStr);

  // Propose / Edit party form (No currency field; defaults internally to Toman)
  const [pName, setPName] = useState('');
  const [pDate, setPDate] = useState(todayStr);
  const [pTime, setPTime] = useState('20:00');
  const [pLocation, setPLocation] = useState('');
  const [pMapLink, setPMapLink] = useState('');
  const [pCost, setPCost] = useState('0');
  const [pType, setPType] = useState('Gathering');
  const [pProgram, setPProgram] = useState('');
  const [pDesc, setPDesc] = useState('');
  const [pPosterFile, setPPosterFile] = useState<File | null>(null);
  const [pPosterPreview, setPPosterPreview] = useState<string | null>(null);
  const [savingParty, setSavingParty] = useState(false);
  const [showPartyMapPicker, setShowPartyMapPicker] = useState(false);
  const [partyGpsBusy, setPartyGpsBusy] = useState(false);

  useEffect(() => {
    if (!pPosterFile) {
      setPPosterPreview(null);
      return;
    }
    const url = URL.createObjectURL(pPosterFile);
    setPPosterPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [pPosterFile]);

  // Voting + Reschedule states
  const [voteScope, setVoteScope] = useState<PartyVote['vote_scope']>('approval');
  const [voteOption, setVoteOption] = useState('');
  const [suggestDate, setSuggestDate] = useState(todayStr);
  const [suggestTime, setSuggestTime] = useState('20:00');
  const [suggestLoc, setSuggestLoc] = useState<ScheduleSuggestionLocation | null>(null);
  const [showVoteLocPicker, setShowVoteLocPicker] = useState(false);
  const [showDirectReschedule, setShowDirectReschedule] = useState(false);
  const [rescheduleDate, setRescheduleDate] = useState(todayStr);
  const [rescheduleTime, setRescheduleTime] = useState('20:00');

  // RSVP states
  const [rsvpStatus, setRsvpStatus] = useState<PartyRsvpStatus>('coming');
  const [rsvpReason, setRsvpReason] = useState('');
  const [rsvpEta, setRsvpEta] = useState('20:30');
  const [rsvpLiveLoc, setRsvpLiveLoc] = useState<RsvpLiveLocation | null>(null);
  const [showRsvpLocPicker, setShowRsvpLocPicker] = useState(false);
  const [rsvpGpsBusy, setRsvpGpsBusy] = useState(false);

  // Expense states
  const [expName, setExpName] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expCategory, setExpCategory] = useState('Food & Drinks');
  const [expPayerCard, setExpPayerCard] = useState('');
  const [expSplitMode, setExpSplitMode] = useState<ExpenseSplitMode>('shared');
  const [expPayerId, setExpPayerId] = useState('');
  const [expParticipants, setExpParticipants] = useState<string[]>([]);
  const [expCustomAmounts, setExpCustomAmounts] = useState<Record<string, string>>({});

  // Memory & Media states
  const [memActivities, setMemActivities] = useState('');
  const [memDesc, setMemDesc] = useState('');
  const [memBest, setMemBest] = useState('');
  const [memReview, setMemReview] = useState('');
  const [memRating, setMemRating] = useState(5);
  const [mediaCaption, setMediaCaption] = useState('');
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const mediaInputRef = useRef<HTMLInputElement | null>(null);

  const loadData = useCallback(async () => {
    try {
      const data = await fetchPartiesBundle();
      setBundle(data);
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast, t.common.errorGeneric]);

  useEffect(() => {
    void loadData();
    const unsubscribe = subscribeToPartyRealtime(() => {
      void loadData();
    });
    return unsubscribe;
  }, [loadData]);

  const parties = bundle?.parties ?? [];

  // Only truly upcoming/active/ongoing events remain in Upcoming (completed, cancelled, and finished events leave Upcoming)
  const orderedParties = useMemo(() => {
    const active = parties.filter((p) => isPartyUpcoming(p, nowTick));
    const approved = active.filter((p) => p.status === 'approved');
    const proposed = active.filter((p) => p.status !== 'approved');
    return [...approved, ...proposed];
  }, [parties, nowTick]);

  // Only held events (approved & finished, OR explicitly completed) appear in Memories
  const memoryParties = useMemo(
    () =>
      parties
        .filter((p) => isPartyEligibleForMemories(p, nowTick))
        .sort((a, b) => b.party_date.localeCompare(a.party_date)),
    [parties, nowTick],
  );

  const selectedMemoryParty: PartyProposal | null = useMemo(() => {
    if (!selectedMemoryPartyId) return null;
    return memoryParties.find((p) => p.id === selectedMemoryPartyId) ?? null;
  }, [memoryParties, selectedMemoryPartyId]);

  // Schedule an exact tick at the soonest approved upcoming party's start time
  // so it moves from Upcoming to Memories the instant its countdown reaches zero.
  useEffect(() => {
    const now = Date.now();
    let soonestDelayMs: number | null = null;
    for (const p of parties) {
      if (p.status !== 'approved') continue;
      const startTs = getPartyStartTimestamp(p.party_date, p.start_time);
      if (startTs === null || startTs <= now) continue;
      const delay = startTs - now + 250;
      if (soonestDelayMs === null || delay < soonestDelayMs) {
        soonestDelayMs = delay;
      }
    }
    if (soonestDelayMs === null || soonestDelayMs > 24 * 60 * 60 * 1000) return;
    const timeoutId = window.setTimeout(() => setNowTick(Date.now()), soonestDelayMs);
    return () => window.clearTimeout(timeoutId);
  }, [parties, nowTick]);

  // If the expanded upcoming party just transitioned out of Upcoming (e.g. countdown ended -> Memories), close expanded view cleanly.
  useEffect(() => {
    if (!isUpcomingExpanded || !selectedPartyId) return;
    const stillInUpcoming = orderedParties.some((p) => p.id === selectedPartyId);
    if (!stillInUpcoming) {
      setIsUpcomingExpanded(false);
    }
  }, [isUpcomingExpanded, orderedParties, selectedPartyId]);

  const activeParty: PartyProposal | null = useMemo(() => {
    if (selectedPartyId) {
      return orderedParties.find((p) => p.id === selectedPartyId) ?? orderedParties[0] ?? null;
    }
    return orderedParties[0] ?? null;
  }, [orderedParties, selectedPartyId]);

  const selectParty = (id: string) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set('p', id);
        return next;
      },
      { replace: true },
    );
  };

  const activeVotes = useMemo(
    () => (bundle?.votes ?? []).filter((v) => v.party_id === activeParty?.id),
    [bundle?.votes, activeParty?.id],
  );
  const activeRsvps = useMemo(
    () => (bundle?.rsvps ?? []).filter((r) => r.party_id === activeParty?.id),
    [bundle?.rsvps, activeParty?.id],
  );
  const activeExpenses = useMemo(
    () => (bundle?.expenses ?? []).filter((ex) => ex.party_id === activeParty?.id),
    [bundle?.expenses, activeParty?.id],
  );
  const activeMemories = useMemo(
    () => (bundle?.memories ?? []).filter((m) => m.party_id === activeParty?.id),
    [bundle?.memories, activeParty?.id],
  );
  const activeMedia = useMemo(
    () => (bundle?.media ?? []).filter((m) => m.party_id === activeParty?.id),
    [bundle?.media, activeParty?.id],
  );

  // STRICT FILTER: Only members whose RSVP is 'coming' or 'late' appear in Expense Management
  const eligibleExpenseUsers = useMemo(() => {
    const allowedRsvps = activeRsvps.filter((r) => r.status === 'coming' || r.status === 'late');
    const seen = new Set<string>();
    const list: { id: string; label: string; status: PartyRsvpStatus }[] = [];
    for (const r of allowedRsvps) {
      if (seen.has(r.user_id)) continue;
      seen.add(r.user_id);
      const p = r.profile ?? bundle?.profilesMap.get(r.user_id) ?? (profile?.id === r.user_id ? profile : undefined);
      list.push({
        id: r.user_id,
        label: p?.display_name || p?.username || r.user_id.slice(0, 8),
        status: r.status,
      });
    }
    return list;
  }, [activeRsvps, bundle?.profilesMap, profile]);

  useEffect(() => {
    if (!activeParty || !profile) return;
    setSuggestDate(activeParty.party_date);
    setSuggestTime(activeParty.start_time.slice(0, 5));
    setSuggestLoc(null);
    setRescheduleDate(activeParty.party_date);
    setRescheduleTime(activeParty.start_time.slice(0, 5));
    setShowDirectReschedule(false);

    const mine = activeRsvps.find((r) => r.user_id === profile.id);
    if (mine) {
      const parsedMine = parseRsvpReasonAndLiveLocation(mine.reason);
      setRsvpStatus(mine.status);
      setRsvpReason(parsedMine.cleanReason);
      setRsvpEta(mine.estimated_arrival_time?.slice(0, 5) ?? '20:30');
      setRsvpLiveLoc(
        parsedMine.liveLocation && isRsvpLiveLocationActive(parsedMine.liveLocation)
          ? parsedMine.liveLocation
          : null,
      );
    } else {
      setRsvpStatus('coming');
      setRsvpReason('');
      setRsvpLiveLoc(null);
    }
  }, [activeParty, activeRsvps, profile]);

  useEffect(() => {
    const eligibleIds = eligibleExpenseUsers.map((u) => u.id);
    if (eligibleIds.length === 0) {
      setExpPayerId('');
      setExpParticipants([]);
      return;
    }
    setExpPayerId((prev) => (prev && eligibleIds.includes(prev) ? prev : eligibleIds.includes(profile?.id ?? '') ? (profile?.id ?? eligibleIds[0]) : eligibleIds[0]));
    setExpParticipants(eligibleIds);
  }, [eligibleExpenseUsers, profile?.id]);

  const isStaff = role === 'owner' || role === 'admin';
  const canManageParty = Boolean(activeParty && (activeParty.creator_id === profile?.id || isStaff));

  const partyCurrencyLabel = lang === 'fa' ? 'تومان' : 'Toman';
  const formatAmount = (amount: number) => `${formatTomanDots(String(Math.round(amount)))} ${partyCurrencyLabel}`;

  const openCreateModal = () => {
    setEditingPartyId(null);
    setPName('');
    setPDate(todayStr);
    setPTime('20:00');
    setPLocation('');
    setPMapLink('');
    setPCost('0');
    setPType(lang === 'fa' ? 'دورهمی' : 'Gathering');
    setPProgram('');
    setPDesc('');
    setPPosterFile(null);
    setShowCreateModal(true);
  };

  const openEditModal = (party: PartyProposal) => {
    setEditingPartyId(party.id);
    setPName(party.name);
    setPDate(party.party_date);
    setPTime(party.start_time.slice(0, 5));
    setPLocation(party.location);
    setPMapLink(party.map_link ?? '');
    setPCost(formatTomanDots(String(party.estimated_cost_per_person ?? 0)));
    setPType(party.party_type || (lang === 'fa' ? 'دورهمی' : 'Gathering'));
    setPProgram(party.program ?? '');
    setPDesc(party.description ?? '');
    setPPosterFile(null);
    setShowCreateModal(true);
  };

  const handleSavePartyModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !pName.trim() || !pLocation.trim() || savingParty) return;
    const numericCost = Math.max(0, parseFormattedNumber(pCost));

    setSavingParty(true);
    try {
      if (editingPartyId) {
        await updatePartyProposal(editingPartyId, {
          name: pName.trim(),
          party_date: pDate,
          start_time: pTime,
          location: pLocation.trim(),
          map_link: pMapLink.trim() || null,
          estimated_cost_per_person: numericCost,
          currency: 'Toman',
          party_type: pType.trim() || 'Gathering',
          program: pProgram.trim(),
          description: pDesc.trim(),
        });
        if (pPosterFile) {
          await uploadPartyPoster(editingPartyId, profile.id, pPosterFile);
        }
        setShowCreateModal(false);
        setEditingPartyId(null);
        setPPosterFile(null);
        await loadData();
        showToast(t.common.savedSuccess, 'success');
      } else {
        const created = await createPartyProposal({
          creatorId: profile.id,
          name: pName,
          party_date: pDate,
          start_time: pTime,
          location: pLocation,
          map_link: pMapLink,
          estimated_cost_per_person: numericCost,
          currency: 'Toman',
          party_type: pType,
          program: pProgram,
          description: pDesc,
          posterFile: pPosterFile,
        });
        setShowCreateModal(false);
        setPName('');
        setPLocation('');
        setPMapLink('');
        setPProgram('');
        setPDesc('');
        setPPosterFile(null);
        await loadData();
        selectParty(created.id);
        setTab('upcoming');
        setIsUpcomingExpanded(true);
        showToast(t.common.savedSuccess, 'success');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    } finally {
      setSavingParty(false);
    }
  };

  const applyScheduleChange = async (
    newIsoDate: string,
    newTime: string,
    newLocation?: ScheduleSuggestionLocation | null,
  ) => {
    if (!activeParty || !canManageParty) return;
    const nextLocationText = newLocation?.label?.trim() || undefined;
    const nextMapUrl = newLocation ? buildGoogleMapsSearchUrl(newLocation.lat, newLocation.lng) : undefined;
    try {
      await updatePartyProposal(activeParty.id, {
        party_date: newIsoDate,
        start_time: newTime,
        ...(nextLocationText ? { location: nextLocationText } : {}),
        ...(nextMapUrl ? { map_link: nextMapUrl } : {}),
      });
      setShowDirectReschedule(false);
      showToast(t.party.scheduleUpdatedSuccess, 'success');
      await loadData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    }
  };

  const submitVote = async (approve: boolean) => {
    if (!profile || !activeParty) return;
    const preferredText =
      voteScope === 'time_location'
        ? encodeScheduleSuggestion(suggestDate, suggestTime, voteOption, suggestLoc)
        : voteOption.trim();

    try {
      await castPartyVote({
        partyId: activeParty.id,
        userId: profile.id,
        voteScope,
        approve,
        preferredOption: preferredText || undefined,
      });
      setVoteOption('');
      setSuggestLoc(null);
      showToast(t.common.savedSuccess, 'success');
      await loadData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    }
  };

  const handleRsvpGpsQuickShare = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setShowRsvpLocPicker(true);
      return;
    }
    setRsvpGpsBusy(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const now = new Date();
        setRsvpLiveLoc({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
          updatedAt: now.toISOString(),
          liveUntil: new Date(now.getTime() + 60 * 60 * 1000).toISOString(),
        });
        setRsvpGpsBusy(false);
        showToast(lang === 'fa' ? 'موقعیت زنده دریافت شد — ذخیره را بزنید' : 'Live GPS captured — tap Save RSVP', 'success');
      },
      () => {
        setRsvpGpsBusy(false);
        setShowRsvpLocPicker(true);
      },
      { enableHighAccuracy: true, timeout: 7000 },
    );
  };

  const handlePartyModalGps = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setShowPartyMapPicker(true);
      return;
    }
    setPartyGpsBusy(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        setPMapLink(buildGoogleMapsSearchUrl(lat, lng));
        setPartyGpsBusy(false);
        showToast(lang === 'fa' ? 'موقعیت روی نقشه ثبت شد' : 'GPS location attached', 'success');
      },
      () => {
        setPartyGpsBusy(false);
        setShowPartyMapPicker(true);
      },
      { enableHighAccuracy: true, timeout: 7000 },
    );
  };

  const handleRsvpSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !activeParty) return;
    const check = validatePartyRsvpInput(rsvpStatus, rsvpReason, rsvpEta);
    if (!check.valid) {
      showToast(t.party.rsvpValidationError, 'error');
      return;
    }
    const activeLiveToSave = rsvpStatus === 'not_coming' ? null : rsvpLiveLoc;
    try {
      await upsertPartyRsvp({
        partyId: activeParty.id,
        userId: profile.id,
        status: rsvpStatus,
        reason: rsvpReason,
        estimatedArrivalTime: rsvpEta,
        liveLocation: activeLiveToSave,
      });
      showToast(t.common.savedSuccess, 'success');
      await loadData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    }
  };

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !activeParty || !expName.trim()) return;
    if (eligibleExpenseUsers.length === 0) {
      showToast(t.party.rsvpEligibleEmpty, 'error');
      return;
    }
    const eligibleSet = new Set(eligibleExpenseUsers.map((u) => u.id));
    const filteredParticipants = expParticipants.filter((uid) => eligibleSet.has(uid));
    const participants =
      filteredParticipants.length > 0 ? filteredParticipants : [eligibleExpenseUsers[0].id];
    const payer = expPayerId && eligibleSet.has(expPayerId) ? expPayerId : eligibleExpenseUsers[0].id;
    const numericAmount = Math.max(0, parseFormattedNumber(expAmount));
    const customNumeric: Record<string, number> = {};

    if (expSplitMode === 'individual') {
      for (const uid of participants) {
        customNumeric[uid] = parseFormattedNumber(expCustomAmounts[uid] ?? '0');
      }
      const check = calculateIndividualSplit(numericAmount, participants, customNumeric);
      if (!check.valid) {
        showToast(check.error ?? t.party.individualShareTotalMismatch, 'error');
        return;
      }
    }

    try {
      await createPartyExpense({
        partyId: activeParty.id,
        creatorId: profile.id,
        payerId: payer,
        name: expName,
        amount: numericAmount,
        currency: 'Toman',
        category: expCategory,
        payerCard: expPayerCard,
        splitMode: expSplitMode,
        participantIds: participants,
        customAmounts: expSplitMode === 'individual' ? customNumeric : undefined,
      });
      setExpName('');
      setExpAmount('');
      setExpPayerCard('');
      setExpCustomAmounts({});
      showToast(t.common.savedSuccess, 'success');
      await loadData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    }
  };

  const handleCopyCardNumber = async (formattedCard: string) => {
    const cleanDigits = extractBankCardDigits(formattedCard);
    if (!cleanDigits) return;
    try {
      await navigator.clipboard.writeText(cleanDigits);
      showToast(t.party.cardCopiedSuccess, 'success');
    } catch {
      showToast(t.common.errorGeneric, 'error');
    }
  };

  const handleAddMemory = async (e: React.FormEvent, targetParty: PartyProposal | null = activeParty) => {
    e.preventDefault();
    if (!profile || !targetParty) return;
    try {
      await createPartyMemory({
        partyId: targetParty.id,
        authorId: profile.id,
        activities: memActivities,
        description: memDesc,
        bestMemory: memBest,
        eventReview: memReview,
        rating: memRating,
      });
      setMemActivities('');
      setMemDesc('');
      setMemBest('');
      setMemReview('');
      showToast(t.common.savedSuccess, 'success');
      await loadData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    }
  };

  const handleUploadMedia = async (
    e: React.ChangeEvent<HTMLInputElement>,
    targetParty: PartyProposal | null = activeParty,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !profile || !targetParty) return;
    if (!hasPartyStarted(targetParty.party_date, targetParty.start_time) && targetParty.status !== 'completed') {
      showToast(t.party.partyMediaLockedTitle, 'error');
      return;
    }
    setUploadingMedia(true);
    try {
      await uploadPartyMedia({
        partyId: targetParty.id,
        uploaderId: profile.id,
        file,
        caption: mediaCaption,
      });
      setMediaCaption('');
      showToast(t.common.savedSuccess, 'success');
      await loadData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error');
    } finally {
      setUploadingMedia(false);
    }
  };

  const partyStatusLabel = (s: PartyStatus) => {
    if (s === 'approved') return t.party.statusApproved;
    if (s === 'completed') return t.party.statusCompleted;
    if (s === 'cancelled') return t.party.statusCancelled;
    return t.party.statusProposed;
  };

  const partyStatusClass = (s: PartyStatus) => {
    if (s === 'approved') return 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400';
    if (s === 'completed') return 'bg-[var(--accent-soft)] text-[var(--accent)]';
    if (s === 'cancelled') return 'bg-rose-500/12 text-rose-600 dark:text-rose-400';
    return 'bg-amber-500/12 text-amber-600 dark:text-amber-400';
  };

  const shamsiMonths = lang === 'fa' ? JALALI_MONTHS_FA : JALALI_MONTHS_EN;
  const weekdayHeaders = lang === 'fa' ? JALALI_WEEKDAYS_SHORT_FA : JALALI_WEEKDAYS_SHORT_EN;

  const calendarDays = useMemo(() => {
    const firstDay = jalaliDayOfWeek(calYear, calMonth, 1);
    const totalDays = jalaliMonthLength(calYear, calMonth);
    const cells: Array<{ dateStr: string; dayNum: number } | null> = [];
    for (let i = 0; i < firstDay; i++) cells.push(null);
    for (let d = 1; d <= totalDays; d++) {
      cells.push({
        dateStr: jalaliToIsoDate(calYear, calMonth, d),
        dayNum: d,
      });
    }
    return cells;
  }, [calYear, calMonth]);

  const partiesByDate = useMemo(() => {
    const map = new Map<string, PartyProposal[]>();
    for (const p of parties) {
      const list = map.get(p.party_date) ?? [];
      list.push(p);
      map.set(p.party_date, list);
    }
    return map;
  }, [parties]);

  const calendarMonthHolidays = useMemo(() => getShamsiMonthHolidays(calYear, calMonth), [calYear, calMonth]);
  const selectedDayInfo = useMemo(() => getIranianDayInfoFromIso(selectedCalDate), [selectedCalDate]);
  const calendarGregorianSpan = useMemo(() => {
    const startIso = jalaliToIsoDate(calYear, calMonth, 1);
    const endIso = jalaliToIsoDate(calYear, calMonth, jalaliMonthLength(calYear, calMonth));
    const fmt = new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric' });
    const startLabel = fmt.format(new Date(`${startIso}T12:00:00`));
    const endLabel = fmt.format(new Date(`${endIso}T12:00:00`));
    return startLabel === endLabel ? startLabel : `${startLabel} – ${endLabel}`;
  }, [calYear, calMonth]);

  const tabs: { id: PartyTab; label: string; icon: React.ReactNode }[] = [
    { id: 'upcoming', label: t.party.tabUpcoming, icon: <CalendarHeart className="w-4 h-4" /> },
    { id: 'calendar', label: t.party.tabCalendar, icon: <Calendar className="w-4 h-4" /> },
    { id: 'memories', label: t.party.tabMemories, icon: <Sparkles className="w-4 h-4" /> },
  ];

  const activePartyStarted = activeParty
    ? hasPartyStarted(activeParty.party_date, activeParty.start_time, nowTick)
    : false;
  const countdownUntilStart = activeParty
    ? getTimeUntilPartyStart(activeParty.party_date, activeParty.start_time, nowTick)
    : null;

  const isUpcomingSingleCard =
    tab === 'upcoming' && !loading && orderedParties.length > 0 && !isUpcomingExpanded;
  const goingCount = activeRsvps.filter((r) => r.status === 'coming' || r.status === 'late').length;
  const approvalVotesCount = activeVotes.filter((v) => v.vote_scope === 'approval' && v.approve).length;

  const formatCountdownText = (c: { days: number; hours: number; minutes: number }) => {
    if (lang === 'fa') {
      if (c.days > 0) {
        return `${toPersianDigits(c.days)} روز و ${toPersianDigits(c.hours)} ساعت مانده`;
      }
      if (c.hours > 0) {
        return `${toPersianDigits(c.hours)} ساعت و ${toPersianDigits(c.minutes)} دقیقه مانده`;
      }
      return `${toPersianDigits(c.minutes)} دقیقه مانده`;
    }
    if (c.days > 0) return `${c.days}d ${c.hours}h left`;
    if (c.hours > 0) return `${c.hours}h ${c.minutes}m left`;
    return `${c.minutes}m left`;
  };

  const isExpandedView =
    (tab === 'upcoming' && isUpcomingExpanded) ||
    (tab === 'memories' && Boolean(selectedMemoryParty));

  return (
    <div className={isUpcomingSingleCard ? 'space-y-3 sm:space-y-5' : 'space-y-5'}>
      {!isExpandedView && (
        <>
          {/* Telegram-style Header Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">{t.party.title}</h1>
              <p
                className={`${
                  isUpcomingSingleCard ? 'hidden sm:block' : 'block'
                } text-xs sm:text-sm text-[var(--text-secondary)] max-w-2xl mt-0.5`}
              >
                {t.party.subtitle}
              </p>
            </div>

            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-2xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-semibold shadow-sm transition-colors cursor-pointer shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>{t.party.createPartyBtn}</span>
            </button>
          </div>

          {/* Telegram Pill Segmented Control */}
          <div className="inline-flex items-center p-1 rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] overflow-x-auto max-w-full shadow-xs">
            {tabs.map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setTab(item.id);
                    if (item.id === 'upcoming') {
                      setIsUpcomingExpanded(false);
                    } else if (item.id === 'memories') {
                      setSelectedMemoryPartyId(null);
                    }
                  }}
                  className={`inline-flex items-center gap-2 min-h-[38px] px-3.5 rounded-xl text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-[var(--accent)] text-white shadow-xs'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
                  }`}
                >
                  <span>{item.icon}</span>
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </>
      )}

      {loading ? (
        <div className="rounded-3xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] p-12 flex justify-center">
          <Loader2 className="w-6 h-6 animate-spin text-[var(--accent)]" />
        </div>
      ) : tab === 'calendar' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Upgraded Shamsi Persian Calendar Card with Real Official Holidays */}
          <div className="lg:col-span-7 rounded-3xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] p-5 sm:p-6 space-y-4 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  if (calMonth === 1) {
                    setCalMonth(12);
                    setCalYear((y) => y - 1);
                  } else setCalMonth((m) => m - 1);
                }}
                aria-label="Previous month"
                className="w-10 h-10 rounded-full flex items-center justify-center hover:bg-[var(--bg-subtle)] border border-[var(--border-hairline)] cursor-pointer transition-colors"
              >
                <ChevronLeft className="w-4 h-4 rtl:rotate-180" />
              </button>

              <div className="text-center">
                <h2 className="font-display text-base sm:text-lg font-bold">
                  {shamsiMonths[calMonth - 1]}{' '}
                  <span className="font-mono-num text-[var(--accent)]">
                    {lang === 'fa' ? toPersianDigits(calYear) : calYear}
                  </span>
                </h2>
                <div className="text-[11px] text-[var(--text-muted)] flex items-center justify-center gap-1.5">
                  <span>{t.party.allMonthsShamsiHint}</span>
                  <span aria-hidden="true">·</span>
                  <span dir="ltr" className="font-mono-num">{calendarGregorianSpan}</span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  if (calMonth === 12) {
                    setCalMonth(1);
                    setCalYear((y) => y + 1);
                  } else setCalMonth((m) => m + 1);
                }}
                aria-label="Next month"
                className="w-10 h-10 rounded-full flex items-center justify-center hover:bg-[var(--bg-subtle)] border border-[var(--border-hairline)] cursor-pointer transition-colors"
              >
                <ChevronRight className="w-4 h-4 rtl:rotate-180" />
              </button>
            </div>

            <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-semibold">
              {weekdayHeaders.map((w, idx) => (
                <div
                  key={idx}
                  className={`py-1 truncate ${idx === 6 ? 'text-rose-500 font-bold' : 'text-[var(--text-muted)]'}`}
                >
                  {w}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1.5 text-center text-xs">
              {calendarDays.map((cell, idx) => {
                if (!cell) return <div key={`empty-${idx}`} />;
                const events = partiesByDate.get(cell.dateStr) ?? [];
                const isSelected = selectedCalDate === cell.dateStr;
                const isToday = cell.dateStr === todayStr;
                const dayInfo = getIranianDayInfo(calYear, calMonth, cell.dayNum);
                const occasionTitle =
                  lang === 'fa' ? dayInfo.occasionsFa.join(' · ') : dayInfo.occasionsEn.join(' · ');

                return (
                  <button
                    key={cell.dateStr}
                    type="button"
                    title={occasionTitle || undefined}
                    onClick={() => setSelectedCalDate(cell.dateStr)}
                    className={`relative min-h-[52px] rounded-2xl flex flex-col items-center justify-center gap-0.5 border transition-all cursor-pointer ${
                      isSelected
                        ? dayInfo.isHoliday
                          ? 'bg-rose-500 text-white border-rose-500 shadow-xs'
                          : 'bg-[var(--accent)] text-white border-[var(--accent)] shadow-xs'
                        : isToday
                        ? 'border-[var(--accent)]/60 bg-[var(--accent-soft)] text-[var(--accent)]'
                        : dayInfo.isOfficialHoliday
                        ? 'border-rose-500/35 bg-rose-500/8 text-rose-600 dark:text-rose-400 hover:bg-rose-500/14'
                        : dayInfo.isFriday
                        ? 'border-[var(--border-hairline)] text-rose-500 hover:bg-rose-500/10'
                        : 'border-[var(--border-hairline)] hover:bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                    }`}
                  >
                    <span className="font-mono-num font-bold text-[13px] leading-none">
                      {lang === 'fa' ? toPersianDigits(cell.dayNum) : cell.dayNum}
                    </span>

                    <div className="flex items-center justify-center gap-1 min-h-[12px]">
                      {dayInfo.isOfficialHoliday && (
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            isSelected ? 'bg-white' : 'bg-rose-500'
                          }`}
                        />
                      )}
                      {events.length > 0 && (
                        <span
                          className={`text-[9px] leading-none font-mono-num font-bold ${
                            isSelected ? 'text-white' : 'text-[var(--accent)]'
                          }`}
                        >
                          {lang === 'fa' ? toPersianDigits(events.length) : events.length}★
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Calendar Legend + Jump to Today */}
            <div className="pt-2 border-t border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="flex flex-wrap items-center gap-3 text-[var(--text-muted)]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-[var(--accent)]" />
                  <span>{t.party.todayLegend}</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-500" />
                  <span>{t.party.holidayLegend}</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="text-[var(--accent)] font-bold">★</span>
                  <span>{t.party.eventLegend}</span>
                </span>
              </div>

              <button
                type="button"
                onClick={() => {
                  const nowJ = isoDateToJalali(todayStr) ?? todayJalali;
                  setCalYear(nowJ.jy);
                  setCalMonth(nowJ.jm);
                  setSelectedCalDate(todayStr);
                }}
                className="text-xs font-semibold text-[var(--accent)] hover:underline px-2 py-1 cursor-pointer"
              >
                {lang === 'fa' ? 'رفتن به امروز' : 'Jump to Today'}
              </button>
            </div>

            {/* Official Holidays List for This Month */}
            <div className="pt-3 border-t border-[var(--border-hairline)] space-y-2">
              <div className="text-xs font-bold text-[var(--text-primary)]">{t.party.monthHolidaysTitle}</div>
              {calendarMonthHolidays.length === 0 ? (
                <p className="text-[11px] text-[var(--text-muted)]">{t.party.noMonthHolidays}</p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {calendarMonthHolidays.map((h) => {
                    const isActiveDay = selectedCalDate === h.isoDate;
                    const label = lang === 'fa' ? h.info.occasionsFa.join('، ') : h.info.occasionsEn.join(', ');
                    return (
                      <button
                        key={h.isoDate}
                        type="button"
                        onClick={() => setSelectedCalDate(h.isoDate)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] border transition-colors cursor-pointer ${
                          isActiveDay
                            ? 'bg-rose-500 text-white border-rose-500 shadow-xs'
                            : 'bg-rose-500/8 text-rose-600 dark:text-rose-400 border-rose-500/25 hover:bg-rose-500/15'
                        }`}
                      >
                        <span className="font-mono-num font-bold">
                          {lang === 'fa' ? toPersianDigits(h.jd) : h.jd}
                        </span>
                        <span className="truncate max-w-[220px]">{label}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Selected Day Occasions + Parties Panel */}
          <div className="lg:col-span-5 rounded-3xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] p-5 sm:p-6 space-y-3.5 shadow-sm">
            <div className="flex items-start justify-between gap-2 pb-3 border-b border-[var(--border-hairline)]">
              <div className="space-y-1 min-w-0">
                <h3 className="font-display text-sm sm:text-base font-bold">
                  {formatShamsiDate(selectedCalDate, lang, { withWeekday: lang === 'fa' })}
                </h3>
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)] font-mono-num">
                  <span>{formatShamsiDate(selectedCalDate, lang, { numericOnly: true })}</span>
                  <span aria-hidden="true">·</span>
                  <span dir="ltr">
                    {new Date(`${selectedCalDate}T12:00:00`).toLocaleDateString('en-GB', {
                      day: 'numeric',
                      month: 'short',
                      year: 'numeric',
                    })}
                  </span>
                </div>
              </div>

              {selectedDayInfo && (
                <span
                  className={`px-2.5 py-1 rounded-xl text-[11px] font-semibold shrink-0 ${
                    selectedDayInfo.isOfficialHoliday || selectedDayInfo.isFriday
                      ? 'bg-rose-500/12 text-rose-600 dark:text-rose-400'
                      : 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {selectedDayInfo.isOfficialHoliday
                    ? t.party.officialHolidayBadge
                    : selectedDayInfo.isFriday
                    ? t.party.fridayBadge
                    : t.party.workingDayBadge}
                </span>
              )}
            </div>

            {selectedDayInfo && (selectedDayInfo.occasionsFa.length > 0 || selectedDayInfo.isFriday) && (
              <div className="p-3 rounded-2xl bg-rose-500/8 border border-rose-500/20 space-y-1">
                {selectedDayInfo.occasionsFa.length > 0 ? (
                  (lang === 'fa' ? selectedDayInfo.occasionsFa : selectedDayInfo.occasionsEn).map((occ, idx) => (
                    <div key={idx} className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                      • {occ}
                    </div>
                  ))
                ) : (
                  <div className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                    • {t.party.fridayBadge}
                  </div>
                )}
              </div>
            )}

            {(partiesByDate.get(selectedCalDate) ?? []).length === 0 ? (
              <div className="py-8 text-center text-xs text-[var(--text-secondary)]">
                {t.party.noEventsOnDate}
              </div>
            ) : (
              <div className="divide-y divide-[var(--border-hairline)]">
                {(partiesByDate.get(selectedCalDate) ?? []).map((p) => {
                  const goesToMemories = isPartyEligibleForMemories(p, nowTick);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        if (goesToMemories) {
                          setSelectedMemoryPartyId(p.id);
                          setTab('memories');
                        } else {
                          selectParty(p.id);
                          setTab('upcoming');
                          setIsUpcomingExpanded(true);
                        }
                      }}
                      className="w-full text-start py-3 px-2 rounded-xl hover:bg-[var(--bg-subtle)] space-y-1 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-sm truncate">{p.name}</span>
                        <span className={`px-2 py-0.5 rounded-lg text-[10px] font-semibold ${partyStatusClass(p.status)}`}>
                          {partyStatusLabel(p.status)}
                        </span>
                      </div>
                      <div className="text-xs text-[var(--text-muted)] font-mono-num flex items-center gap-2">
                        <span>{p.start_time.slice(0, 5)}</span>
                        <span aria-hidden="true">·</span>
                        <span className="truncate">{p.location}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      ) : tab === 'memories' ? (
        selectedMemoryParty ? (
          /* Tapped Memory Event Detail + Photo/Video Gallery */
          (() => {
            const memMedia = (bundle?.media ?? []).filter((m) => m.party_id === selectedMemoryParty.id);
            const memNotes = (bundle?.memories ?? []).filter((m) => m.party_id === selectedMemoryParty.id);
            const memExpenses = (bundle?.expenses ?? []).filter((ex) => ex.party_id === selectedMemoryParty.id);
            const memRsvps = (bundle?.rsvps ?? []).filter(
              (r) => r.party_id === selectedMemoryParty.id && (r.attended || r.status === 'coming' || r.status === 'late'),
            );
            const canManageSelectedMem =
              selectedMemoryParty.creator_id === profile?.id || isStaff;

            return (
              <div className="max-w-4xl mx-auto space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedMemoryPartyId(null)}
                    aria-label={t.party.backToMemories}
                    className="w-10 h-10 rounded-full bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] hover:bg-[var(--bg-subtle)] text-[var(--text-primary)] shadow-xs flex items-center justify-center cursor-pointer transition-colors"
                  >
                    <ChevronLeft className="w-5 h-5 rtl:rotate-180 text-[var(--accent)]" />
                  </button>

                  <span className="px-3 py-1 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-semibold">
                    {t.party.heldBadge}
                  </span>
                </div>

                {/* Held Event Summary & Details Card */}
                <div className="rounded-3xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] overflow-hidden shadow-sm">
                  {selectedMemoryParty.poster_url ? (
                    <div className="relative h-48 sm:h-60 w-full bg-[var(--bg-subtle)]">
                      <img
                        src={selectedMemoryParty.poster_url}
                        alt={selectedMemoryParty.name}
                        className="w-full h-full object-cover"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent pointer-events-none" />
                    </div>
                  ) : (
                    <div
                      className="h-20 w-full flex items-center px-6"
                      style={{
                        background:
                          'linear-gradient(125deg, color-mix(in srgb, var(--accent) 22%, transparent) 0%, transparent 75%)',
                      }}
                    >
                      <Sparkles className="w-6 h-6 text-[var(--accent)]" />
                    </div>
                  )}

                  <div className="p-5 sm:p-6 space-y-4">
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="px-2 py-0.5 rounded-lg font-semibold bg-[var(--accent-soft)] text-[var(--accent)]">
                          {t.party.heldBadge}
                        </span>
                        {selectedMemoryParty.party_type && (
                          <span className="text-[var(--text-muted)]">· {selectedMemoryParty.party_type}</span>
                        )}
                      </div>
                      <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight">
                        {selectedMemoryParty.name}
                      </h2>
                      <div className="text-xs text-[var(--text-secondary)] flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-1">
                        <span className="inline-flex items-center gap-1 font-medium">
                          <Calendar className="w-3.5 h-3.5 text-[var(--accent)]" />
                          {formatShamsiDate(selectedMemoryParty.party_date, lang, { withWeekday: lang === 'fa' })}
                        </span>
                        <span className="inline-flex items-center gap-1 font-mono-num">
                          <Clock className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                          {selectedMemoryParty.start_time.slice(0, 5)}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                          {selectedMemoryParty.location}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Users className="w-3.5 h-3.5 text-[var(--accent)]" />
                          <span className="font-mono-num font-semibold">
                            {lang === 'fa' ? toPersianDigits(memRsvps.length) : memRsvps.length}
                          </span>
                        </span>
                        {(selectedMemoryParty.estimated_cost_per_person ?? 0) > 0 && (
                          <span className="font-mono-num font-semibold text-[var(--accent)]">
                            {formatAmount(selectedMemoryParty.estimated_cost_per_person ?? 0)}
                          </span>
                        )}
                      </div>
                    </div>

                    {selectedMemoryParty.description && (
                      <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                        {selectedMemoryParty.description}
                      </p>
                    )}

                    {selectedMemoryParty.program && (
                      <div className="p-3.5 rounded-2xl bg-[var(--bg-subtle)] text-xs space-y-1">
                        <div className="font-semibold text-[var(--text-primary)]">{t.party.programLabel}</div>
                        <p className="text-[var(--text-secondary)] whitespace-pre-wrap leading-relaxed">
                          {selectedMemoryParty.program}
                        </p>
                      </div>
                    )}

                    <PartyVenueMapCard
                      location={selectedMemoryParty.location}
                      mapLink={selectedMemoryParty.map_link}
                      lang={lang}
                    />
                  </div>
                </div>

                {/* Attendees List for Held Event */}
                <div className="rounded-3xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] p-5 sm:p-6 space-y-3 shadow-sm">
                  <h3 className="font-display text-base font-bold flex items-center gap-2">
                    <Users className="w-4 h-4 text-[var(--accent)]" />
                    <span>{t.party.rsvpHeading}</span>
                  </h3>
                  {memRsvps.length === 0 ? (
                    <div className="text-xs text-[var(--text-muted)]">{t.party.rsvpEligibleEmpty}</div>
                  ) : (
                    <div className="divide-y divide-[var(--border-hairline)] text-xs">
                      {memRsvps.map((r) => (
                        <div key={r.user_id} className="py-2.5 flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold">
                              {r.profile?.display_name || r.profile?.username || r.user_id.slice(0, 8)}
                            </span>
                            <span className="text-[var(--text-muted)]">
                              · {r.status === 'coming' ? t.party.rsvpComing : r.status === 'late' ? t.party.rsvpLate : t.party.rsvpNotComing}
                              {r.attended ? ` (${lang === 'fa' ? 'حاضر بود' : 'Attended'})` : ''}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Expenses & Dong Splitter Summary for Held Event */}
                {memExpenses.length > 0 && (
                  <div className="rounded-3xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] p-5 sm:p-6 space-y-4 shadow-sm">
                    <h3 className="font-display text-base font-bold flex items-center gap-2">
                      <Receipt className="w-4 h-4 text-[var(--accent)]" />
                      <span>{t.party.expensesHeading}</span>
                    </h3>
                    <div className="divide-y divide-[var(--border-hairline)] text-xs">
                      {memExpenses.map((ex) => {
                        const shares = (bundle?.shares ?? []).filter((s) => s.expense_id === ex.id);
                        const payerProf = ex.payer_id ? bundle?.profilesMap.get(ex.payer_id) : undefined;
                        const parsedCat = parseExpenseCategory(ex.category);
                        return (
                          <div key={ex.id} className="py-3.5 space-y-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2 min-w-0">
                                <span className="font-bold text-sm">{ex.name}</span>
                                <span className="font-mono-num font-semibold text-[var(--accent)]">
                                  {formatAmount(ex.amount)}
                                </span>
                                <span className="text-[11px] text-[var(--text-muted)]">
                                  · {parsedCat.category}
                                  {payerProf ? ` · ${t.party.expensePayerLabel}: ${payerProf.display_name || payerProf.username}` : ''}
                                </span>
                              </div>
                            </div>
                            {parsedCat.cardNumber && (
                              <div className="inline-flex flex-wrap items-center gap-2 px-3 py-1.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-xs">
                                <CreditCard className="w-3.5 h-3.5 text-[var(--accent)]" />
                                <span dir="ltr" className="font-mono-num font-semibold tracking-wider">
                                  {parsedCat.cardNumber}
                                </span>
                              </div>
                            )}
                            {shares.length > 0 && (
                              <div className="flex flex-wrap gap-2">
                                {shares.map((s) => {
                                  const uProf = bundle?.profilesMap.get(s.user_id);
                                  return (
                                    <div
                                      key={s.user_id}
                                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-[11px] font-mono-num ${
                                        s.is_settled
                                          ? 'border-emerald-500/40 text-emerald-600 dark:text-emerald-400 bg-emerald-500/10'
                                          : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)]'
                                      }`}
                                    >
                                      {s.is_settled && <CheckCircle2 className="w-3 h-3" />}
                                      <span>
                                        {uProf?.display_name || uProf?.username || s.user_id.slice(0, 6)}: {formatAmount(s.amount_owed)}
                                      </span>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Photo & Video Gallery for Held Event */}
                <div className="rounded-3xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] p-5 sm:p-6 space-y-4 shadow-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-display text-base font-bold flex items-center gap-2">
                      <ImagePlus className="w-4 h-4 text-[var(--accent)]" />
                      <span>{t.party.galleryTitle}</span>
                    </h3>
                    <span className="text-xs font-mono-num text-[var(--text-muted)]">
                      {lang === 'fa' ? toPersianDigits(memMedia.length) : memMedia.length} {t.party.photosCountLabel}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={mediaCaption}
                      onChange={(e) => setMediaCaption(e.target.value)}
                      placeholder={t.party.mediaCaptionPlaceholder}
                      className="flex-1 min-w-[180px] min-h-[42px] px-3.5 rounded-xl app-input text-xs"
                    />
                    <input
                      ref={mediaInputRef}
                      type="file"
                      accept="image/*,video/*"
                      onChange={(ev) => void handleUploadMedia(ev, selectedMemoryParty)}
                      className="sr-only"
                    />
                    <button
                      type="button"
                      disabled={uploadingMedia}
                      onClick={() => mediaInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 min-h-[42px] px-4 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold cursor-pointer transition-colors"
                    >
                      {uploadingMedia ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImagePlus className="w-4 h-4" />}
                      <span>{t.party.uploadPartyMediaBtn}</span>
                    </button>
                  </div>

                  {memMedia.length === 0 ? (
                    <div className="py-8 text-center text-xs text-[var(--text-muted)] rounded-2xl bg-[var(--bg-subtle)]">
                      {t.party.noMediaInEvent}
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                      {memMedia.map((m) => {
                        const canDeleteMedia = m.uploader_id === profile?.id || canManageSelectedMem;
                        return (
                          <PartyGalleryMediaCard
                            key={m.id}
                            item={m}
                            canDelete={canDeleteMedia}
                            lang={lang}
                            onOpenLightbox={(url, caption) => setLightboxMediaUrl({ url, caption })}
                            onDelete={() => {
                              void deletePartyMedia(m.id, m.storage_path)
                                .then(loadData)
                                .catch((err) =>
                                  showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error'),
                                );
                            }}
                          />
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Memories & Reviews Section for Held Event */}
                <div className="rounded-3xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] p-5 sm:p-6 space-y-4 shadow-sm">
                  <form
                    onSubmit={(ev) => void handleAddMemory(ev, selectedMemoryParty)}
                    className="space-y-2.5 text-xs"
                  >
                    <h3 className="font-display text-base font-bold flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-[var(--accent)]" />
                      <span>{t.party.memoriesHeading}</span>
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="text"
                        value={memBest}
                        onChange={(e) => setMemBest(e.target.value)}
                        placeholder={t.party.bestMemoryLabel}
                        className="min-h-[42px] px-3.5 rounded-xl app-input"
                      />
                      <input
                        type="text"
                        value={memActivities}
                        onChange={(e) => setMemActivities(e.target.value)}
                        placeholder={t.party.activitiesLabel}
                        className="min-h-[42px] px-3.5 rounded-xl app-input"
                      />
                    </div>
                    <textarea
                      rows={2}
                      value={memReview}
                      onChange={(e) => setMemReview(e.target.value)}
                      placeholder={t.party.reviewLabel}
                      className="w-full px-3.5 py-2.5 rounded-xl app-input resize-none"
                    />
                    <div className="flex items-center justify-between">
                      <label className="inline-flex items-center gap-2">
                        <span>{t.party.ratingLabel}:</span>
                        <select
                          value={memRating}
                          onChange={(e) => setMemRating(Number(e.target.value))}
                          className="px-2.5 py-1.5 rounded-lg app-input font-mono-num"
                        >
                          {[5, 4, 3, 2, 1].map((n) => (
                            <option key={n} value={n}>
                              {n}
                            </option>
                          ))}
                        </select>
                      </label>
                      <button
                        type="submit"
                        className="min-h-[40px] px-4 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white font-semibold cursor-pointer transition-colors"
                      >
                        {t.party.addMemoryBtn}
                      </button>
                    </div>
                  </form>

                  {memNotes.length > 0 && (
                    <div className="space-y-2.5 pt-3 border-t border-[var(--border-hairline)]">
                      {memNotes.map((mem) => {
                        const canDeleteMem = mem.author_id === profile?.id || canManageSelectedMem;
                        const authorProf = bundle?.profilesMap.get(mem.author_id);
                        return (
                          <article
                            key={mem.id}
                            className="p-4 rounded-2xl bg-[var(--bg-subtle)] text-xs space-y-1.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-[var(--accent)]">
                                {authorProf?.display_name || authorProf?.username || mem.author_id.slice(0, 6)}
                              </span>
                              <div className="flex items-center gap-2">
                                {mem.rating && (
                                  <span className="inline-flex items-center gap-1 font-mono-num font-semibold text-amber-500">
                                    <Star className="w-3.5 h-3.5 fill-current" />
                                    <span>{lang === 'fa' ? toPersianDigits(mem.rating) : mem.rating}/5</span>
                                  </span>
                                )}
                                {canDeleteMem && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      void deletePartyMemory(mem.id)
                                        .then(loadData)
                                        .catch((err) =>
                                          showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error'),
                                        );
                                    }}
                                    aria-label={t.common.delete}
                                    className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/10 cursor-pointer shrink-0"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                            {mem.best_memory && <div className="font-semibold text-sm">{mem.best_memory}</div>}
                            {mem.activities && (
                              <p className="text-[var(--text-muted)]">{mem.activities}</p>
                            )}
                            {mem.event_review && (
                              <p className="text-[var(--text-secondary)] leading-relaxed">{mem.event_review}</p>
                            )}
                          </article>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            );
          })()
        ) : (
          /* Memories Tab: Sleek Cards Only for Approved & Completed Held Events */
          <div className="space-y-5">
            {memoryParties.length === 0 ? (
              <div className="rounded-3xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] p-12 text-center space-y-3">
                <div className="w-12 h-12 mx-auto rounded-full bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center">
                  <Sparkles className="w-6 h-6" />
                </div>
                <p className="text-sm text-[var(--text-secondary)]">{t.party.noMemoriesYet}</p>
              </div>
            ) : (
              <div className="space-y-4 max-w-2xl mx-auto">
                {memoryParties.map((p) => {
                  const partyMedia = (bundle?.media ?? []).filter((m) => m.party_id === p.id);
                  const partyMems = (bundle?.memories ?? []).filter((m) => m.party_id === p.id);
                  const coverPhoto =
                    partyMedia.find((m) => m.media_type === 'photo' && m.signed_url)?.signed_url ?? p.poster_url;
                  const ratings = partyMems.map((m) => m.rating).filter((r): r is number => typeof r === 'number');
                  const avgRating =
                    ratings.length > 0 ? (ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(1) : null;
                  const highlightMem = partyMems[0]?.best_memory || p.description;
                  const attendeesCount = (bundle?.rsvps ?? []).filter(
                    (r) => r.party_id === p.id && (r.attended || r.status === 'coming' || r.status === 'late'),
                  ).length;

                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setSelectedMemoryPartyId(p.id)}
                      className="group text-start rounded-3xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] hover:border-[var(--accent)]/60 overflow-hidden shadow-sm hover:shadow-md active:scale-[0.99] transition-all cursor-pointer flex flex-col"
                    >
                      {/* Event Photo Cover + Overlaid Title */}
                      <div className="relative h-48 w-full bg-[var(--bg-subtle)] overflow-hidden">
                        {coverPhoto ? (
                          <img
                            src={coverPhoto}
                            alt={p.name}
                            className="w-full h-full object-cover group-hover:scale-[1.04] transition-transform duration-300"
                          />
                        ) : (
                          <div
                            className="w-full h-full flex items-center justify-center"
                            style={{
                              background:
                                'linear-gradient(135deg, color-mix(in srgb, var(--accent) 28%, var(--bg-subtle)) 0%, color-mix(in srgb, var(--accent) 10%, transparent) 100%)',
                            }}
                          >
                            <div className="w-14 h-14 rounded-2xl bg-[var(--bg-surface-elevated)]/85 backdrop-blur-md border border-[var(--border-hairline)] text-[var(--accent)] flex items-center justify-center shadow-xs">
                              <Sparkles className="w-7 h-7" />
                            </div>
                          </div>
                        )}
                        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/25 to-black/20 pointer-events-none" />

                        {/* Top Badges */}
                        <div className="absolute top-3 inset-x-3 flex items-center justify-between gap-2">
                          <span className="px-2.5 py-1 rounded-xl bg-black/55 backdrop-blur-md border border-white/15 text-white text-[10px] font-semibold">
                            {t.party.heldBadge}
                          </span>
                          <div className="flex items-center gap-1.5">
                            {avgRating && (
                              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-xl bg-black/55 backdrop-blur-md border border-white/15 text-amber-400 text-[10px] font-mono-num font-bold">
                                <Star className="w-3 h-3 fill-current" />
                                <span>{lang === 'fa' ? toPersianDigits(avgRating) : avgRating}</span>
                              </span>
                            )}
                            {partyMedia.length > 0 && (
                              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-xl bg-black/55 backdrop-blur-md border border-white/15 text-white text-[10px] font-mono-num font-semibold">
                                <ImagePlus className="w-3 h-3" />
                                <span>{lang === 'fa' ? toPersianDigits(partyMedia.length) : partyMedia.length}</span>
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Bottom Title Overlay */}
                        <div className="absolute bottom-3 inset-x-3 space-y-0.5 text-white">
                          {p.party_type && (
                            <div className="text-[10px] text-white/80 font-medium">{p.party_type}</div>
                          )}
                          <h3 className="font-display text-base sm:text-lg font-bold line-clamp-1">{p.name}</h3>
                        </div>
                      </div>

                      {/* Essential Details Body */}
                      <div className="p-4 flex-1 flex flex-col justify-between gap-3 w-full">
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-secondary)]">
                            <span className="inline-flex items-center gap-1">
                              <Calendar className="w-3.5 h-3.5 text-[var(--accent)]" />
                              <span>{formatShamsiDate(p.party_date, lang)}</span>
                            </span>
                            <span className="inline-flex items-center gap-1 min-w-0">
                              <MapPin className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                              <span className="truncate">{p.location}</span>
                            </span>
                          </div>
                          {highlightMem && (
                            <p className="text-xs text-[var(--text-muted)] line-clamp-2 leading-relaxed">
                              {highlightMem}
                            </p>
                          )}
                        </div>

                        <div className="pt-2.5 border-t border-[var(--border-hairline)] flex items-center justify-between text-[11px]">
                          <span className="inline-flex items-center gap-2 text-[var(--text-muted)] font-mono-num">
                            <span className="inline-flex items-center gap-1">
                              <Users className="w-3.5 h-3.5 text-[var(--accent)]" />
                              {lang === 'fa' ? toPersianDigits(attendeesCount) : attendeesCount}
                            </span>
                            <span>·</span>
                            <span>
                              {lang === 'fa' ? toPersianDigits(partyMems.length) : partyMems.length}{' '}
                              {t.party.memoriesCountLabel}
                            </span>
                          </span>
                          <span className="inline-flex items-center gap-1 font-semibold text-[var(--accent)] group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5 transition-transform">
                            <span>{t.party.tapForGallery}</span>
                            <ChevronRight className="w-3.5 h-3.5 rtl:rotate-180" />
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )
      ) : orderedParties.length === 0 ? (
        <div className="rounded-3xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] p-8 sm:p-12 text-center space-y-3">
          <div className="w-14 h-14 mx-auto rounded-full bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center">
            <CalendarHeart className="w-7 h-7" />
          </div>
          <h2 className="font-display text-lg font-bold">{t.party.emptyTitle}</h2>
          <p className="text-sm text-[var(--text-secondary)] max-w-md mx-auto leading-relaxed">{t.party.emptyDesc}</p>
        </div>
      ) : !isUpcomingExpanded ? (
        <div className="space-y-4 max-w-2xl mx-auto">
          {orderedParties.map((p) => {
            const pStarted = hasPartyStarted(p.party_date, p.start_time, nowTick);
            const pCountdown = getTimeUntilPartyStart(p.party_date, p.start_time, nowTick);
            const pRsvps = (bundle?.rsvps ?? []).filter((r) => r.party_id === p.id);
            const pGoing = pRsvps.filter((r) => r.status === 'coming' || r.status === 'late').length;
            const pVotes = (bundle?.votes ?? []).filter((v) => v.party_id === p.id);
            const pApproval = pVotes.filter((v) => v.vote_scope === 'approval' && v.approve).length;

            return (
              <div
                key={p.id}
                role="button"
                tabIndex={0}
                onClick={() => {
                  selectParty(p.id);
                  setIsUpcomingExpanded(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    selectParty(p.id);
                    setIsUpcomingExpanded(true);
                  }
                }}
                aria-label={`${p.name} — ${t.party.tapForDetails}`}
                className="group w-full rounded-3xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] hover:border-[var(--accent)]/60 overflow-hidden shadow-sm hover:shadow-md active:scale-[0.99] transition-all text-start cursor-pointer flex flex-col justify-between"
              >
                {/* Poster / Atmospheric Header */}
                <div className="relative h-44 sm:h-56 w-full bg-[var(--bg-subtle)] overflow-hidden shrink-0">
                  {p.poster_url ? (
                    <>
                      <img
                        src={p.poster_url}
                        alt={p.name}
                        className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-black/30 pointer-events-none" />
                    </>
                  ) : (
                    <div
                      className="w-full h-full flex items-center justify-center"
                      style={{
                        background:
                          'linear-gradient(135deg, color-mix(in srgb, var(--accent) 26%, var(--bg-subtle)) 0%, color-mix(in srgb, var(--accent) 8%, transparent) 100%)',
                      }}
                    >
                      <div className="w-16 h-16 rounded-3xl bg-[var(--bg-surface-elevated)]/85 backdrop-blur-md border border-[var(--border-hairline)] text-[var(--accent)] flex items-center justify-center shadow-sm">
                        <CalendarHeart className="w-8 h-8" />
                      </div>
                    </div>
                  )}

                  <div className="absolute top-3 inset-x-3 flex items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`px-2.5 py-1 rounded-xl text-[11px] font-semibold backdrop-blur-md shadow-xs ${
                          p.poster_url
                            ? 'bg-black/55 text-white border border-white/15'
                            : partyStatusClass(p.status)
                        }`}
                      >
                        {partyStatusLabel(p.status)}
                      </span>
                      {p.party_type && (
                        <span
                          className={`px-2.5 py-1 rounded-xl text-[11px] font-medium backdrop-blur-md ${
                            p.poster_url
                              ? 'bg-black/45 text-white/90 border border-white/15'
                              : 'bg-[var(--bg-surface-elevated)]/90 text-[var(--text-secondary)] border border-[var(--border-hairline)]'
                          }`}
                        >
                          {p.party_type}
                        </span>
                      )}
                    </div>
                  </div>

                  {(pCountdown || (pStarted && p.status !== 'completed' && p.status !== 'cancelled')) && (
                    <div className="absolute bottom-3 start-3">
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-[var(--accent)] text-white text-[11px] font-semibold shadow-sm font-mono-num">
                        <Clock className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {pCountdown ? formatCountdownText(pCountdown) : t.party.startedNowBadge}
                        </span>
                      </span>
                    </div>
                  )}
                </div>

                {/* Essential Event Info Body */}
                <div className="p-4 sm:p-6 space-y-3">
                  <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight line-clamp-2 text-[var(--text-primary)]">
                    {p.name}
                  </h2>

                  <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
                    <div className="rounded-2xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] p-2.5 sm:p-3 space-y-1 min-w-0">
                      <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                        <Calendar className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                        <span className="truncate">{t.party.dateLabel}</span>
                      </div>
                      <div className="text-xs sm:text-sm font-semibold text-[var(--text-primary)] truncate">
                        {formatShamsiDate(p.party_date, lang, { withWeekday: lang === 'fa' })}
                      </div>
                    </div>

                    <div className="rounded-2xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] p-2.5 sm:p-3 space-y-1 min-w-0">
                      <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                        <Clock className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                        <span className="truncate">{t.party.timeLabel}</span>
                      </div>
                      <div className="text-xs sm:text-sm font-mono-num font-semibold text-[var(--text-primary)] truncate">
                        {lang === 'fa' ? toPersianDigits(p.start_time.slice(0, 5)) : p.start_time.slice(0, 5)}
                      </div>
                    </div>

                    <div className="rounded-2xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] p-2.5 sm:p-3 space-y-1 min-w-0">
                      <div className="flex items-center justify-between gap-1 text-[11px] text-[var(--text-muted)]">
                        <span className="inline-flex items-center gap-1.5 min-w-0">
                          <MapPin className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                          <span className="truncate">{t.party.locationLabel}</span>
                        </span>
                        <a
                          href={
                            (() => {
                              const c = parseCoordsFromMapLink(p.map_link);
                              if (c) return buildGoogleMapsSearchUrl(c.lat, c.lng);
                              return p.map_link?.trim() || buildGoogleMapsQueryUrl(p.location);
                            })()
                          }
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          title={lang === 'fa' ? 'باز کردن در گوگل مپ' : 'Open in Google Maps'}
                          aria-label={lang === 'fa' ? 'باز کردن در گوگل مپ' : 'Open in Google Maps'}
                          className="p-1 rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] hover:bg-[var(--accent)] hover:text-white transition-colors shrink-0"
                        >
                          <Navigation className="w-3 h-3" />
                        </a>
                      </div>
                      <div className="text-xs sm:text-sm font-semibold text-[var(--text-primary)] truncate">
                        {p.location}
                      </div>
                    </div>

                    <div className="rounded-2xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] p-2.5 sm:p-3 space-y-1 min-w-0">
                      <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                        <CreditCard className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                        <span className="truncate">{t.party.estimatedCostLabel}</span>
                      </div>
                      <div className="text-xs sm:text-sm font-mono-num font-bold text-[var(--accent)] truncate">
                        {formatAmount(p.estimated_cost_per_person ?? 0)}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Bottom Summary Strip */}
                <div className="px-4 py-3 sm:px-6 sm:py-4 border-t border-[var(--border-hairline)] bg-[var(--bg-subtle)]/55 flex items-center justify-between gap-3 shrink-0">
                  <div className="flex items-center gap-3 text-xs text-[var(--text-secondary)] font-medium min-w-0">
                    <span className="inline-flex items-center gap-1.5 shrink-0">
                      <Users className="w-3.5 h-3.5 text-[var(--accent)]" />
                      <span className="font-mono-num font-semibold text-[var(--text-primary)]">
                        {lang === 'fa' ? toPersianDigits(pGoing) : pGoing}
                      </span>
                      <span>{t.party.goingCountLabel}</span>
                    </span>
                    <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
                    <span className="inline-flex items-center gap-1 shrink-0">
                      <ThumbsUp className="w-3.5 h-3.5 text-emerald-500" />
                      <span className="font-mono-num font-semibold text-[var(--text-primary)]">
                        {lang === 'fa' ? toPersianDigits(pApproval) : pApproval}
                      </span>
                    </span>
                  </div>

                  <span className="inline-flex items-center gap-1 text-xs sm:text-sm font-semibold text-[var(--accent)] shrink-0 group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5 transition-transform">
                    <span>{t.party.tapForDetails}</span>
                    <ChevronRight className="w-4 h-4 rtl:rotate-180" />
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="max-w-4xl mx-auto space-y-4">
          {/* Back Bar to Single Event Card */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setIsUpcomingExpanded(false)}
              aria-label={t.party.backToCard}
              className="w-10 h-10 rounded-full bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] hover:bg-[var(--bg-subtle)] text-[var(--text-primary)] shadow-xs flex items-center justify-center cursor-pointer transition-colors"
            >
              <ChevronLeft className="w-5 h-5 rtl:rotate-180 text-[var(--accent)]" />
            </button>
          </div>

          {/* Full Event Workspace */}
          {activeParty && (
            <section className="space-y-4">
              {/* Hero Card: Poster + Metadata + Community Voting & Reschedule */}
              <div className="rounded-3xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] overflow-hidden shadow-sm">
                {activeParty.poster_url ? (
                  <div className="relative h-48 sm:h-56 w-full bg-[var(--bg-subtle)]">
                    <img
                      src={activeParty.poster_url}
                      alt={activeParty.name}
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-transparent pointer-events-none" />
                  </div>
                ) : (
                  <div
                    className="h-16 w-full"
                    style={{
                      background:
                        'linear-gradient(125deg, color-mix(in srgb, var(--accent) 18%, transparent) 0%, transparent 75%)',
                    }}
                  />
                )}

                <div className="p-5 sm:p-6 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className={`px-2 py-0.5 rounded-lg font-semibold ${partyStatusClass(activeParty.status)}`}>
                          {partyStatusLabel(activeParty.status)}
                        </span>
                        {activeParty.party_type && (
                          <span className="text-[var(--text-muted)]">· {activeParty.party_type}</span>
                        )}
                      </div>
                      <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight">
                        {activeParty.name}
                      </h2>
                      <div className="text-xs text-[var(--text-secondary)] flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="inline-flex items-center gap-1 font-medium">
                          <Calendar className="w-3.5 h-3.5 text-[var(--accent)]" />
                          {formatShamsiDate(activeParty.party_date, lang, { withWeekday: lang === 'fa' })}
                        </span>
                        <span className="inline-flex items-center gap-1 font-mono-num">
                          <Clock className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                          {activeParty.start_time.slice(0, 5)}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                          {activeParty.location}
                        </span>
                        <span className="font-mono-num font-semibold text-[var(--accent)]">
                          {formatAmount(activeParty.estimated_cost_per_person ?? 0)}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setShowReportModal(true)}
                        aria-label={t.report.reportBtn}
                        title={t.report.reportBtn}
                        className="w-10 h-10 rounded-full flex items-center justify-center border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-rose-500 hover:bg-rose-500/10 cursor-pointer transition-colors"
                      >
                        <Flag className="w-4 h-4" />
                      </button>
                      {canManageParty && (
                        <>
                          <button
                            type="button"
                            onClick={() => setShowDirectReschedule((prev) => !prev)}
                            title={t.party.directRescheduleBtn}
                            aria-label={t.party.directRescheduleBtn}
                            className={`w-10 h-10 rounded-full flex items-center justify-center border cursor-pointer transition-colors ${
                              showDirectReschedule
                                ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                                : 'border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--accent)] hover:bg-[var(--bg-subtle)]'
                            }`}
                          >
                            <CalendarClock className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(activeParty)}
                            aria-label={t.party.editPartyBtn}
                            title={t.party.editPartyBtn}
                            className="w-10 h-10 rounded-full flex items-center justify-center border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--accent)] hover:bg-[var(--bg-subtle)] cursor-pointer transition-colors"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                          <select
                            value={activeParty.status}
                            onChange={(e) => {
                              const nextStatus = e.target.value as PartyStatus;
                              void updatePartyProposal(activeParty.id, { status: nextStatus })
                                .then(() => {
                                  if (nextStatus === 'completed') {
                                    setSelectedMemoryPartyId(activeParty.id);
                                    setTab('memories');
                                    setIsUpcomingExpanded(false);
                                  }
                                  return loadData();
                                })
                                .catch((err) => showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error'));
                            }}
                            className="min-h-[40px] px-3 rounded-xl app-input text-xs font-medium"
                          >
                            {PARTY_STATUS_ORDER.map((s) => (
                              <option key={s} value={s}>
                                {partyStatusLabel(s)}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() => {
                                void deletePartyProposal(activeParty.id)
                                  .then(() => {
                                    setSearchParams((prev) => {
                                      const next = new URLSearchParams(prev);
                                      next.delete('p');
                                      return next;
                                    });
                                    setIsUpcomingExpanded(false);
                                    return loadData();
                                  })
                                  .catch((err) => showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error'));
                            }}
                            aria-label={t.party.deletePartyBtn}
                            className="w-10 h-10 rounded-full flex items-center justify-center border border-rose-500/30 text-rose-500 hover:bg-rose-500/10 cursor-pointer transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Direct Quick Reschedule Panel for Creator/Staff */}
                  {canManageParty && showDirectReschedule && (
                    <div className="p-3.5 rounded-2xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] space-y-2.5">
                      <div className="text-xs font-semibold text-[var(--accent)]">{t.party.directRescheduleBtn}</div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end">
                        <div className="sm:col-span-2">
                          <ShamsiDatePicker
                            value={rescheduleDate}
                            onChange={setRescheduleDate}
                            lang={lang}
                            compact
                          />
                        </div>
                        <input
                          type="time"
                          dir="ltr"
                          value={rescheduleTime}
                          onChange={(e) => setRescheduleTime(e.target.value)}
                          className="min-h-[38px] px-3 rounded-xl app-input text-xs font-mono-num"
                        />
                      </div>
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setShowDirectReschedule(false)}
                          className="min-h-[36px] px-3 rounded-xl text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle-hover)] cursor-pointer"
                        >
                          {t.common.cancel}
                        </button>
                        <button
                          type="button"
                          onClick={() => void applyScheduleChange(rescheduleDate, rescheduleTime)}
                          className="min-h-[36px] px-4 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold cursor-pointer"
                        >
                          {t.party.rescheduleSaveBtn}
                        </button>
                      </div>
                    </div>
                  )}

                  {activeParty.description && (
                    <p className="text-sm text-[var(--text-secondary)] leading-relaxed">{activeParty.description}</p>
                  )}

                  {activeParty.program && (
                    <div className="p-3.5 rounded-2xl bg-[var(--bg-subtle)] text-xs space-y-1">
                      <div className="font-semibold text-[var(--text-primary)]">{t.party.programLabel}</div>
                      <p className="text-[var(--text-secondary)] whitespace-pre-wrap leading-relaxed">
                        {activeParty.program}
                      </p>
                    </div>
                  )}

                  <PartyVenueMapCard
                    location={activeParty.location}
                    mapLink={activeParty.map_link}
                    lang={lang}
                  />

                  {/* Community Voting + Suggest/Apply New Date, Time & Location */}
                  <div className="pt-4 border-t border-[var(--border-hairline)] space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs font-semibold">
                        {t.party.votingHeading}{' '}
                        <span className="text-[var(--accent)] font-mono-num">
                          · {activeVotes.filter((v) => v.vote_scope === voteScope && v.approve).length}{' '}
                          {t.party.votesForLabel}
                        </span>
                      </div>

                      <div className="inline-flex p-1 rounded-xl bg-[var(--bg-subtle)] gap-1">
                        {([
                          { id: 'approval' as PartyVote['vote_scope'], label: t.party.voteScopeApproval },
                          { id: 'time_location' as PartyVote['vote_scope'], label: t.party.voteScopeTimeLocation },
                          { id: 'best_party' as PartyVote['vote_scope'], label: t.party.voteScopeBestParty },
                        ]).map((sc) => (
                          <button
                            key={sc.id}
                            type="button"
                            onClick={() => setVoteScope(sc.id)}
                            className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                              voteScope === sc.id
                                ? 'bg-[var(--bg-surface-elevated)] text-[var(--text-primary)] shadow-xs'
                                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                            }`}
                          >
                            {sc.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {profile && (
                      <div className="space-y-2.5 p-3.5 rounded-2xl bg-[var(--bg-subtle)]">
                        {voteScope === 'time_location' ? (
                          <div className="space-y-2.5">
                            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                              <div className="sm:col-span-5">
                                <ShamsiDatePicker
                                  label={t.party.voteSuggestDateLabel}
                                  value={suggestDate}
                                  onChange={setSuggestDate}
                                  lang={lang}
                                  compact
                                />
                              </div>
                              <div className="sm:col-span-3">
                                <label className="text-[11px] font-medium text-[var(--text-muted)] block px-1 mb-1">
                                  {t.party.voteSuggestTimeLabel}
                                </label>
                                <input
                                  type="time"
                                  dir="ltr"
                                  value={suggestTime}
                                  onChange={(e) => setSuggestTime(e.target.value)}
                                  className="w-full min-h-[38px] px-3 rounded-xl app-input text-xs font-mono-num"
                                />
                              </div>
                              <div className="sm:col-span-4">
                                <label className="text-[11px] font-medium text-[var(--text-muted)] block px-1 mb-1">
                                  {t.party.locationLabel}
                                </label>
                                <input
                                  type="text"
                                  value={voteOption}
                                  onChange={(e) => setVoteOption(e.target.value)}
                                  placeholder={t.party.voteSuggestNoteLabel}
                                  className="w-full min-h-[38px] px-3 rounded-xl app-input text-xs"
                                />
                              </div>
                            </div>

                            {/* Suggest New Location on Free Interactive Map */}
                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                              <button
                                type="button"
                                onClick={() => setShowVoteLocPicker(true)}
                                className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface-elevated)] hover:border-[var(--accent)] text-xs font-semibold text-[var(--accent)] cursor-pointer transition-colors"
                              >
                                <MapPin className="w-3.5 h-3.5" />
                                <span>
                                  {suggestLoc
                                    ? lang === 'fa'
                                      ? 'تغییر لوکیشن پیشنهادی'
                                      : 'Change suggested location'
                                    : lang === 'fa'
                                    ? 'انتخاب لوکیشن جدید روی نقشه'
                                    : 'Pick new location on map'}
                                </span>
                              </button>

                              {suggestLoc && (
                                <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] text-[11px] font-medium max-w-full">
                                  <MapPin className="w-3 h-3 shrink-0" />
                                  <span className="truncate">
                                    {suggestLoc.label || `${suggestLoc.lat.toFixed(4)}, ${suggestLoc.lng.toFixed(4)}`}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => setSuggestLoc(null)}
                                    aria-label={t.common.delete}
                                    className="p-0.5 rounded-full hover:bg-black/10 cursor-pointer"
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                </div>
                              )}
                            </div>
                          </div>
                        ) : (
                          <input
                            type="text"
                            value={voteOption}
                            onChange={(e) => setVoteOption(e.target.value)}
                            placeholder={t.party.votePreferredOptionPlaceholder}
                            className="w-full min-h-[38px] px-3 rounded-xl app-input text-xs"
                          />
                        )}

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void submitVote(true)}
                            className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer transition-colors"
                          >
                            <ThumbsUp className="w-3.5 h-3.5" />
                            <span>{t.party.voteApprove}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void submitVote(false)}
                            className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface-elevated)] hover:bg-[var(--bg-subtle-hover)] text-xs font-semibold cursor-pointer transition-colors"
                          >
                            <ThumbsDown className="w-3.5 h-3.5" />
                            <span>{t.party.voteDecline}</span>
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Registered suggestions / votes list */}
                    {activeVotes.some((v) => v.vote_scope === voteScope && v.preferred_option) && (
                      <div className="space-y-2 text-xs">
                        {activeVotes
                          .filter((v) => v.vote_scope === voteScope && v.preferred_option)
                          .map((v) => {
                            const parsedSched = parseScheduleSuggestion(v.preferred_option);
                            const voterProf = bundle?.profilesMap.get(v.user_id);
                            return (
                              <div
                                key={v.id}
                                className="px-3 py-2.5 rounded-2xl bg-[var(--bg-subtle)] space-y-2"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                                    <span className="font-semibold text-[var(--text-primary)]">
                                      {voterProf?.display_name || voterProf?.username || v.user_id.slice(0, 6)}
                                    </span>
                                    <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
                                    {parsedSched ? (
                                      <span className="text-[var(--text-secondary)]">
                                        {formatShamsiDate(parsedSched.isoDate, lang)} ·{' '}
                                        <span className="font-mono-num">{parsedSched.time}</span>
                                        {parsedSched.note ? ` — ${parsedSched.note}` : ''}
                                      </span>
                                    ) : (
                                      <span className="text-[var(--text-secondary)]">{v.preferred_option}</span>
                                    )}
                                  </div>
                                  {parsedSched && canManageParty && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void applyScheduleChange(
                                          parsedSched.isoDate,
                                          parsedSched.time,
                                          parsedSched.location,
                                        )
                                      }
                                      className="inline-flex items-center gap-1 min-h-[30px] px-2.5 rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] hover:bg-[var(--accent)] hover:text-white text-[11px] font-semibold cursor-pointer transition-colors"
                                    >
                                      <Check className="w-3 h-3" />
                                      <span>{t.party.applySuggestedScheduleBtn}</span>
                                    </button>
                                  )}
                                </div>

                                {parsedSched?.location && (
                                  <div className="rounded-xl overflow-hidden border border-[var(--border-hairline)] bg-[var(--bg-surface-elevated)] flex flex-col sm:flex-row sm:items-center gap-2.5 p-2">
                                    <a
                                      href={buildGoogleMapsSearchUrl(parsedSched.location.lat, parsedSched.location.lng)}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="block w-full sm:w-36 h-20 rounded-lg overflow-hidden shrink-0"
                                    >
                                      <TelegramMapView
                                        lat={parsedSched.location.lat}
                                        lng={parsedSched.location.lng}
                                        zoom={14}
                                        interactive={false}
                                        className="w-full h-20"
                                      />
                                    </a>
                                    <div className="flex-1 min-w-0 px-1 space-y-1">
                                      <div className="font-semibold text-xs truncate flex items-center gap-1">
                                        <MapPin className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                                        <span className="truncate">
                                          {parsedSched.location.label ||
                                            `${parsedSched.location.lat.toFixed(5)}, ${parsedSched.location.lng.toFixed(5)}`}
                                        </span>
                                      </div>
                                      <div className="flex flex-wrap items-center gap-2">
                                        <a
                                          href={buildGoogleMapsSearchUrl(
                                            parsedSched.location.lat,
                                            parsedSched.location.lng,
                                          )}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--accent)] hover:underline"
                                        >
                                          <span>Google Maps</span>
                                          <ExternalLink className="w-3 h-3" />
                                        </a>
                                        <a
                                          href={buildGoogleMapsDirectionsUrl(
                                            parsedSched.location.lat,
                                            parsedSched.location.lng,
                                          )}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--accent)]"
                                        >
                                          <Navigation className="w-3 h-3" />
                                          <span>{lang === 'fa' ? 'مسیریابی' : 'Directions'}</span>
                                        </a>
                                      </div>
                                    </div>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* RSVP & Attendance */}
              <div className="rounded-3xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] p-5 sm:p-6 space-y-4 shadow-sm">
                <h3 className="font-display text-base font-bold flex items-center gap-2">
                  <Users className="w-4 h-4 text-[var(--accent)]" />
                  <span>{t.party.rsvpHeading}</span>
                </h3>
                <form onSubmit={handleRsvpSave} className="space-y-3">
                  <div className="inline-flex flex-wrap p-1 rounded-xl bg-[var(--bg-subtle)] gap-1">
                    {(['coming', 'late', 'not_coming'] as PartyRsvpStatus[]).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setRsvpStatus(st)}
                        className={`min-h-[38px] px-3.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                          rsvpStatus === st
                            ? 'bg-[var(--accent)] text-white shadow-xs'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {st === 'coming'
                          ? t.party.rsvpComing
                          : st === 'late'
                          ? t.party.rsvpLate
                          : t.party.rsvpNotComing}
                      </button>
                    ))}
                  </div>
                  {(rsvpStatus === 'late' || rsvpStatus === 'not_coming') && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input
                        type="text"
                        required
                        value={rsvpReason}
                        onChange={(e) => setRsvpReason(e.target.value)}
                        placeholder={t.party.rsvpReasonLabel}
                        className="min-h-[42px] px-3.5 rounded-xl app-input text-xs"
                      />
                      {rsvpStatus === 'late' && (
                        <input
                          type="time"
                          dir="ltr"
                          required
                          value={rsvpEta}
                          onChange={(e) => setRsvpEta(e.target.value)}
                          className="min-h-[42px] px-3.5 rounded-xl app-input text-xs font-mono-num"
                        />
                      )}
                    </div>
                  )}

                  {/* Optional Live Location Sharing in Your RSVP */}
                  {(rsvpStatus === 'coming' || rsvpStatus === 'late') && (
                    <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/70 p-3 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
                              rsvpLiveLoc
                                ? 'bg-emerald-500 text-white'
                                : 'bg-[var(--bg-surface-elevated)] text-[var(--text-muted)]'
                            }`}
                          >
                            <Radio className="w-3.5 h-3.5" />
                          </span>
                          <div className="min-w-0">
                            <div className="text-xs font-semibold">
                              {lang === 'fa' ? 'موقعیت زنده شما (اختیاری)' : 'Your Live Location (Optional)'}
                            </div>
                            <div className="text-[10.5px] text-[var(--text-muted)]">
                              {lang === 'fa'
                                ? 'اگر دوست دارید بقیه ببینند الان کجا هستید، لوکیشن زنده بفرستید'
                                : 'Optionally share where you are on the way to the party'}
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={handleRsvpGpsQuickShare}
                            disabled={rsvpGpsBusy}
                            className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-[11px] font-semibold cursor-pointer transition-colors"
                          >
                            {rsvpGpsBusy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Crosshair className="w-3.5 h-3.5" />
                            )}
                            <span>{lang === 'fa' ? 'ارسال با GPS' : 'Share GPS'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setShowRsvpLocPicker(true)}
                            className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface-elevated)] hover:border-emerald-500 text-[11px] font-semibold cursor-pointer transition-colors"
                          >
                            <MapPin className="w-3.5 h-3.5 text-emerald-500" />
                            <span>{lang === 'fa' ? 'انتخاب روی نقشه' : 'Pick on map'}</span>
                          </button>
                          {rsvpLiveLoc && (
                            <button
                              type="button"
                              onClick={() => setRsvpLiveLoc(null)}
                              className="inline-flex items-center gap-1 min-h-[34px] px-2.5 rounded-xl bg-rose-500/10 text-rose-500 hover:bg-rose-500/20 text-[11px] font-semibold cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                              <span>{lang === 'fa' ? 'توقف' : 'Stop'}</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {rsvpLiveLoc && (
                        <div className="rounded-xl overflow-hidden border border-emerald-500/30 bg-[var(--bg-surface-elevated)] flex flex-col sm:flex-row sm:items-center gap-2.5 p-2">
                          <a
                            href={buildGoogleMapsSearchUrl(rsvpLiveLoc.lat, rsvpLiveLoc.lng)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="block w-full sm:w-36 h-20 rounded-lg overflow-hidden shrink-0"
                          >
                            <TelegramMapView
                              lat={rsvpLiveLoc.lat}
                              lng={rsvpLiveLoc.lng}
                              zoom={15}
                              interactive={false}
                              isLive={true}
                              className="w-full h-20"
                            />
                          </a>
                          <div className="flex-1 min-w-0 px-1 space-y-1 text-[11px]">
                            <div className="font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                              <span>
                                {lang === 'fa'
                                  ? 'آماده اشتراک‌گذاری (دکمه ذخیره RSVP را بزنید)'
                                  : 'Live pin attached (tap Save RSVP to publish)'}
                              </span>
                            </div>
                            <div className="font-mono-num text-[var(--text-muted)]">
                              {rsvpLiveLoc.lat.toFixed(5)}, {rsvpLiveLoc.lng.toFixed(5)}
                            </div>
                            <a
                              href={buildGoogleMapsSearchUrl(rsvpLiveLoc.lat, rsvpLiveLoc.lng)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-semibold text-[var(--accent)] hover:underline"
                            >
                              <span>Google Maps</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  <div>
                    <button
                      type="submit"
                      className="min-h-[40px] px-4 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold cursor-pointer transition-colors"
                    >
                      {t.party.saveRsvpBtn}
                    </button>
                  </div>
                </form>

                {/* Live Attendees Map Radar */}
                <PartyLiveAttendeesRadar
                  rsvps={activeRsvps}
                  partyMapLink={activeParty.map_link}
                  partyLocationName={activeParty.location}
                  nowTick={nowTick}
                  lang={lang}
                  onInspectProfile={(uid, prof) => setInspectProfile({ userId: uid, profile: prof })}
                />

                {activeRsvps.length > 0 && (
                  <div className="pt-3 border-t border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] text-xs">
                    {activeRsvps.map((r) => {
                      const parsedRsvp = parseRsvpReasonAndLiveLocation(r.reason);
                      const liveActive =
                        (r.status === 'coming' || r.status === 'late') &&
                        isRsvpLiveLocationActive(parsedRsvp.liveLocation, nowTick);
                      return (
                      <div key={r.user_id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setInspectProfile({ userId: r.user_id, profile: r.profile })}
                            className="font-semibold hover:text-[var(--accent)] hover:underline cursor-pointer"
                          >
                            {r.profile?.display_name || r.profile?.username || r.user_id.slice(0, 8)}
                          </button>
                          <span className="text-[var(--text-muted)]">
                            ·{' '}
                            {r.status === 'coming'
                              ? t.party.rsvpComing
                              : r.status === 'late'
                              ? t.party.rsvpLate
                              : t.party.rsvpNotComing}
                          </span>
                          {r.estimated_arrival_time && r.status === 'late' && (
                            <span className="font-mono-num text-[var(--accent)]">
                              ({r.estimated_arrival_time.slice(0, 5)})
                            </span>
                          )}
                          {parsedRsvp.cleanReason && (
                            <span className="text-[var(--text-muted)]">({parsedRsvp.cleanReason})</span>
                          )}
                          {liveActive && parsedRsvp.liveLocation && (
                            <a
                              href={buildGoogleMapsSearchUrl(parsedRsvp.liveLocation.lat, parsedRsvp.liveLocation.lng)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[10.5px] font-semibold hover:bg-emerald-500 hover:text-white transition-colors"
                            >
                              <span className="w-1.5 h-1.5 rounded-full bg-current animate-pulse" />
                              <span>{lang === 'fa' ? 'لوکیشن زنده · گوگل مپ' : 'Live · Google Maps'}</span>
                              <ExternalLink className="w-2.5 h-2.5" />
                            </a>
                          )}
                        </div>
                        {canManageParty && (
                          <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                            <span className="text-[var(--text-secondary)]">{t.party.markAttended}</span>
                            <span className="relative inline-flex shrink-0 items-center">
                              <input
                                type="checkbox"
                                checked={Boolean(r.attended)}
                                onChange={(e) => {
                                  const checked = e.target.checked;
                                  void setPartyAttendance(activeParty.id, r.user_id, checked)
                                    .then(loadData)
                                    .catch((err) => showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error'));
                                }}
                                className="sr-only peer"
                              />
                              <span className="w-8 h-5 rounded-full bg-[var(--bg-subtle-hover)] border border-[var(--border-hairline)] peer-checked:bg-[var(--accent)] transition-colors" />
                              <span className="absolute start-0.5 w-3.5 h-3.5 rounded-full bg-white shadow-xs transition-transform peer-checked:translate-x-3.5 rtl:peer-checked:-translate-x-3.5" />
                            </span>
                          </label>
                        )}
                      </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Expense & Dong Splitter (Only Coming / Late RSVPs + Card Number + Persian Words) */}
              <div className="rounded-3xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] p-5 sm:p-6 space-y-4 shadow-sm">
                <div className="space-y-0.5">
                  <h3 className="font-display text-base font-bold flex items-center gap-2">
                    <Receipt className="w-4 h-4 text-[var(--accent)]" />
                    <span>{t.party.expensesHeading}</span>
                  </h3>
                  <p className="text-[11px] text-[var(--text-muted)]">{t.party.rsvpEligibleHint}</p>
                </div>

                {eligibleExpenseUsers.length === 0 ? (
                  <div className="p-4 rounded-2xl bg-[var(--bg-subtle)] text-xs text-[var(--text-secondary)]">
                    {t.party.rsvpEligibleEmpty}
                  </div>
                ) : (
                  <form onSubmit={handleAddExpense} className="space-y-3 text-xs">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
                      <div className="space-y-1">
                        <label className="text-[11px] font-medium text-[var(--text-muted)] block px-1">
                          {t.party.expenseNameLabel}
                        </label>
                        <input
                          type="text"
                          required
                          value={expName}
                          onChange={(e) => setExpName(e.target.value)}
                          placeholder={t.party.expenseNameLabel}
                          className="w-full min-h-[42px] px-3.5 rounded-xl app-input"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="text-[11px] font-medium text-[var(--text-muted)] block px-1">
                          {t.party.expenseAmountLabel} ({partyCurrencyLabel})
                        </label>
                        <input
                          type="text"
                          inputMode="numeric"
                          dir="ltr"
                          required
                          value={expAmount}
                          onChange={(e) => setExpAmount(formatTomanDots(e.target.value))}
                          placeholder="0"
                          className="w-full min-h-[42px] px-3.5 rounded-xl app-input font-mono-num"
                        />
                        {(() => {
                          const numExp = parseFormattedNumber(expAmount);
                          if (numExp <= 0) return null;
                          return (
                            <p className="text-[11px] text-[var(--text-muted)] px-1 leading-snug">
                              {numExp.toLocaleString(locale)} {partyCurrencyLabel} ({numberToPersianWords(numExp)} {lang === 'fa' ? 'تومان' : ''})
                            </p>
                          );
                        })()}
                      </div>

                      <div className="space-y-1">
                        <label className="text-[11px] font-medium text-[var(--text-muted)] block px-1">
                          {t.party.expenseCategoryLabel}
                        </label>
                        <input
                          type="text"
                          value={expCategory}
                          onChange={(e) => setExpCategory(e.target.value)}
                          placeholder={t.party.expenseCategoryLabel}
                          className="w-full min-h-[42px] px-3.5 rounded-xl app-input"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="text-[11px] font-medium text-[var(--text-muted)] block px-1">
                          {t.party.expensePayerLabel}
                        </label>
                        <select
                          aria-label={t.party.expensePayerLabel}
                          value={expPayerId}
                          onChange={(e) => setExpPayerId(e.target.value)}
                          className="w-full min-h-[42px] px-3.5 rounded-xl app-input"
                        >
                          {eligibleExpenseUsers.map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.label} ({u.status === 'late' ? t.party.rsvpLate : t.party.rsvpComing})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-1">
                        <label className="text-[11px] font-medium text-[var(--text-muted)] block px-1">
                          {t.party.expenseCardLabel}
                        </label>
                        <div className="relative">
                          <CreditCard className="w-4 h-4 text-[var(--accent)] absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            type="text"
                            inputMode="numeric"
                            dir="ltr"
                            value={expPayerCard}
                            onChange={(e) => setExpPayerCard(formatBankCardNumber(e.target.value))}
                            placeholder={t.party.expenseCardPlaceholder}
                            className="w-full min-h-[42px] ps-9 pe-3.5 rounded-xl app-input font-mono-num tracking-wider"
                          />
                        </div>
                      </div>

                      <div className="space-y-1">
                        <label className="text-[11px] font-medium text-[var(--text-muted)] block px-1">
                          {t.party.expenseSplitModeLabel}
                        </label>
                        <select
                          value={expSplitMode}
                          onChange={(e) => setExpSplitMode(e.target.value as ExpenseSplitMode)}
                          className="w-full min-h-[42px] px-3.5 rounded-xl app-input"
                        >
                          <option value="shared">{t.party.splitShared}</option>
                          <option value="individual">{t.party.splitIndividual}</option>
                        </select>
                      </div>
                    </div>

                    <div className="p-3.5 rounded-2xl bg-[var(--bg-subtle)] space-y-2.5">
                      <div className="font-semibold text-[var(--text-secondary)]">
                        {t.party.expenseParticipantsLabel}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {eligibleExpenseUsers.map((u) => {
                          const included = expParticipants.includes(u.id);
                          return (
                            <div
                              key={u.id}
                              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border transition-colors ${
                                included
                                  ? 'bg-[var(--bg-surface-elevated)] border-[var(--accent)]/40'
                                  : 'bg-[var(--bg-surface)] border-[var(--border-hairline)]'
                              }`}
                            >
                              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={included}
                                  onChange={(e) =>
                                    setExpParticipants((prev) =>
                                      e.target.checked
                                        ? Array.from(new Set([...prev, u.id]))
                                        : prev.filter((id) => id !== u.id),
                                    )
                                  }
                                  className="accent-[var(--accent)]"
                                />
                                <span>{u.label}</span>
                              </label>
                              {included && expSplitMode === 'individual' && (
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  dir="ltr"
                                  value={expCustomAmounts[u.id] ?? ''}
                                  onChange={(e) =>
                                    setExpCustomAmounts((prev) => ({
                                      ...prev,
                                      [u.id]: formatTomanDots(e.target.value),
                                    }))
                                  }
                                  placeholder="0"
                                  className="w-24 min-h-[30px] px-2 rounded-lg app-input font-mono-num"
                                />
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <button
                      type="submit"
                      className="min-h-[42px] px-5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white font-semibold cursor-pointer transition-colors"
                    >
                      {t.party.addExpenseBtn}
                    </button>
                  </form>
                )}

                {activeExpenses.length > 0 && (
                  <div className="divide-y divide-[var(--border-hairline)] text-xs pt-2">
                    {activeExpenses.map((ex) => {
                      const canConfirm = ex.payer_id === profile?.id || isStaff;
                      const shares = (bundle?.shares ?? []).filter((s) => s.expense_id === ex.id);
                      const payerProf = ex.payer_id ? bundle?.profilesMap.get(ex.payer_id) : undefined;
                      const parsedCat = parseExpenseCategory(ex.category);
                      return (
                        <div key={ex.id} className="py-3.5 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2 min-w-0">
                              <span className="font-bold text-sm">{ex.name}</span>
                              <span className="font-mono-num font-semibold text-[var(--accent)]">
                                {formatAmount(ex.amount)}
                              </span>
                              <span className="text-[11px] text-[var(--text-muted)]">
                                · {parsedCat.category}
                                {payerProf ? ` · ${t.party.expensePayerLabel}: ${payerProf.display_name || payerProf.username}` : ''}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <span
                                className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                                  ex.is_confirmed
                                    ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400'
                                    : 'bg-amber-500/12 text-amber-600 dark:text-amber-400'
                                }`}
                              >
                                {ex.is_confirmed ? t.party.confirmedBadge : t.party.pendingConfirmBadge}
                              </span>
                              {canConfirm && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    void toggleConfirmPartyExpense(ex.id, !ex.is_confirmed)
                                      .then(loadData)
                                      .catch((err) => showToast(err.message, 'error'));
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] hover:bg-[var(--accent)] hover:text-white font-semibold transition-colors cursor-pointer"
                                >
                                  {t.party.confirmPaymentBtn}
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Payer Card Strip with One-Tap Copy */}
                          {parsedCat.cardNumber && (
                            <div className="inline-flex flex-wrap items-center gap-2 px-3 py-1.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
                              <CreditCard className="w-3.5 h-3.5 text-[var(--accent)]" />
                              <span dir="ltr" className="font-mono-num font-semibold tracking-wider text-xs">
                                {parsedCat.cardNumber}
                              </span>
                              <button
                                type="button"
                                onClick={() => void handleCopyCardNumber(parsedCat.cardNumber!)}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[var(--bg-surface-elevated)] hover:bg-[var(--accent)] hover:text-white text-[11px] font-semibold transition-colors cursor-pointer"
                              >
                                <Copy className="w-3 h-3" />
                                <span>{t.party.copyCardBtn}</span>
                              </button>
                            </div>
                          )}

                          {shares.length > 0 && (
                            <div className="flex flex-wrap gap-2">
                              {shares.map((s) => {
                                const uProf = bundle?.profilesMap.get(s.user_id);
                                return (
                                  <button
                                    key={s.user_id}
                                    type="button"
                                    disabled={!(ex.creator_id === profile?.id || isStaff)}
                                    onClick={() => {
                                      void toggleSettleExpenseShare(ex.id, s.user_id, s.amount_owed, !s.is_settled)
                                        .then(loadData)
                                        .catch((err) =>
                                          showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error'),
                                        );
                                    }}
                                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-[11px] font-mono-num transition-colors cursor-pointer ${
                                      s.is_settled
                                        ? 'border-emerald-500/40 text-emerald-600 dark:text-emerald-400 bg-emerald-500/10'
                                        : 'border-[var(--border-hairline)] hover:bg-[var(--bg-subtle)]'
                                    }`}
                                  >
                                    {s.is_settled && <CheckCircle2 className="w-3 h-3" />}
                                    <span>
                                      {uProf?.display_name || uProf?.username || s.user_id.slice(0, 6)}:{' '}
                                      {formatAmount(s.amount_owed)}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Memories Card */}
              <div className="rounded-3xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] p-5 sm:p-6 space-y-4 shadow-sm">
                <form
                  onSubmit={handleAddMemory}
                  className="space-y-2.5 text-xs"
                >
                  <h4 className="font-semibold text-sm">{t.party.memoriesHeading}</h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      value={memBest}
                      onChange={(e) => setMemBest(e.target.value)}
                      placeholder={t.party.bestMemoryLabel}
                      className="min-h-[42px] px-3.5 rounded-xl app-input"
                    />
                    <input
                      type="text"
                      value={memActivities}
                      onChange={(e) => setMemActivities(e.target.value)}
                      placeholder={t.party.activitiesLabel}
                      className="min-h-[42px] px-3.5 rounded-xl app-input"
                    />
                  </div>
                  <textarea
                    rows={2}
                    value={memReview}
                    onChange={(e) => setMemReview(e.target.value)}
                    placeholder={t.party.reviewLabel}
                    className="w-full px-3.5 py-2.5 rounded-xl app-input resize-none"
                  />
                  <div className="flex items-center justify-between">
                    <label className="inline-flex items-center gap-2">
                      <span>{t.party.ratingLabel}:</span>
                      <select
                        value={memRating}
                        onChange={(e) => setMemRating(Number(e.target.value))}
                        className="px-2.5 py-1.5 rounded-lg app-input font-mono-num"
                      >
                        {[5, 4, 3, 2, 1].map((n) => (
                          <option key={n} value={n}>
                            {n}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button
                      type="submit"
                      className="min-h-[40px] px-4 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white font-semibold cursor-pointer transition-colors"
                    >
                      {t.party.addMemoryBtn}
                    </button>
                  </div>
                </form>

                {activeMemories.length > 0 && (
                  <div className="space-y-2 pt-2 border-t border-[var(--border-hairline)]">
                    {activeMemories.map((mem) => {
                      const canDeleteMem = mem.author_id === profile?.id || canManageParty;
                      return (
                        <div
                          key={mem.id}
                          className="p-3.5 rounded-2xl bg-[var(--bg-subtle)] text-xs flex items-start justify-between gap-2"
                        >
                          <div className="space-y-1 min-w-0">
                            {mem.best_memory && <div className="font-semibold text-sm">{mem.best_memory}</div>}
                            {mem.event_review && (
                              <p className="text-[var(--text-secondary)] leading-relaxed">{mem.event_review}</p>
                            )}
                          </div>
                          {canDeleteMem && (
                            <button
                              type="button"
                              onClick={() => {
                                void deletePartyMemory(mem.id)
                                  .then(loadData)
                                  .catch((err) =>
                                    showToast(err instanceof Error ? err.message : t.common.errorGeneric, 'error'),
                                  );
                              }}
                              aria-label={t.common.delete}
                              className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/10 cursor-pointer shrink-0"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </section>
          )}
        </div>
      )}

      {/* Propose / Edit Party Modal — Full Screen Immersive Telegram View */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-[var(--bg-canvas)] flex flex-col w-full h-full overflow-hidden">
          <form
            onSubmit={handleSavePartyModal}
            className="w-full h-full bg-[var(--bg-canvas)] flex flex-col overflow-hidden"
          >
            {/* Top Telegram Navigation Header */}
            <div className="px-4 py-3 bg-[var(--bg-surface-elevated)] border-b border-[var(--border-hairline)] flex items-center justify-between gap-3 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setShowCreateModal(false);
                  setEditingPartyId(null);
                }}
                className="min-h-[38px] px-2.5 rounded-xl text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer transition-colors"
              >
                {t.common.cancel}
              </button>
              <h3 className="font-display text-sm sm:text-base font-bold truncate">
                {editingPartyId ? t.party.editPartyBtn : t.party.createPartyBtn}
              </h3>
              <button
                type="submit"
                disabled={savingParty || !pName.trim() || !pLocation.trim()}
                className="min-h-[38px] px-3.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-45 text-white text-xs sm:text-sm font-semibold cursor-pointer transition-colors"
              >
                {savingParty
                  ? t.common.loading
                  : editingPartyId
                  ? t.party.saveEditBtn
                  : t.chats.createBtn}
              </button>
            </div>

            <div className="p-4 sm:p-5 space-y-4 overflow-y-auto">
              {/* Event Main Info Card */}
              <div className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] p-4 space-y-3">
                <div className="flex items-center gap-3">
                  <label className="relative w-14 h-14 rounded-2xl bg-[var(--accent)]/15 text-[var(--accent)] border border-[var(--accent)]/25 flex items-center justify-center shrink-0 overflow-hidden cursor-pointer hover:bg-[var(--accent)]/20 transition-colors">
                    {pPosterPreview ? (
                      <img src={pPosterPreview} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <ImagePlus className="w-5 h-5" />
                    )}
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => setPPosterFile(e.target.files?.[0] ?? null)}
                      className="sr-only"
                    />
                  </label>
                  <div className="flex-1 min-w-0">
                    <input
                      type="text"
                      required
                      value={pName}
                      onChange={(e) => setPName(e.target.value)}
                      placeholder={t.party.nameLabel}
                      className="w-full min-h-[42px] px-2 bg-transparent border-b border-[var(--border-hairline)] focus:border-[var(--accent)] focus:outline-none text-sm font-semibold"
                    />
                  </div>
                </div>

                {/* Shamsi Persian Date Picker + Start Time */}
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                  <div className="sm:col-span-8">
                    <ShamsiDatePicker
                      label={t.party.dateLabel}
                      value={pDate}
                      onChange={setPDate}
                      lang={lang}
                    />
                  </div>
                  <div className="sm:col-span-4 space-y-1">
                    <label className="text-[11px] font-medium text-[var(--text-muted)] block px-1">
                      {t.party.timeLabel}
                    </label>
                    <input
                      type="time"
                      dir="ltr"
                      required
                      value={pTime}
                      onChange={(e) => setPTime(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 rounded-xl app-input text-sm font-mono-num"
                    />
                  </div>
                </div>
              </div>

              {/* Location & Interactive Map Card */}
              <div className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-[var(--text-primary)]">
                    <MapPin className="w-4 h-4 text-[var(--accent)]" />
                    <span>{t.party.locationLabel}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handlePartyModalGps}
                      disabled={partyGpsBusy}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[var(--bg-subtle)] hover:bg-[var(--accent-soft)] text-[11px] font-semibold text-[var(--accent)] cursor-pointer transition-colors"
                    >
                      {partyGpsBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Crosshair className="w-3.5 h-3.5" />}
                      <span>{lang === 'fa' ? 'موقعیت فعلی من' : 'My GPS'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowPartyMapPicker(true)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-[11px] font-semibold cursor-pointer transition-colors"
                    >
                      <MapPin className="w-3.5 h-3.5" />
                      <span>{lang === 'fa' ? 'انتخاب روی نقشه' : 'Pick on Map'}</span>
                    </button>
                  </div>
                </div>

                <input
                  type="text"
                  required
                  value={pLocation}
                  onChange={(e) => setPLocation(e.target.value)}
                  placeholder={t.party.locationLabel}
                  className="w-full min-h-[42px] px-3.5 rounded-xl app-input text-sm"
                />

                {(() => {
                  const modalCoords = parseCoordsFromMapLink(pMapLink);
                  if (!modalCoords) return null;
                  return (
                    <div className="relative rounded-2xl overflow-hidden border border-[var(--border-hairline)]">
                      <TelegramMapView
                        lat={modalCoords.lat}
                        lng={modalCoords.lng}
                        zoom={15}
                        interactive={false}
                        className="w-full h-36"
                      />
                      <a
                        href={buildGoogleMapsSearchUrl(modalCoords.lat, modalCoords.lng)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="absolute top-2 end-2 z-10 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-black/60 backdrop-blur-md text-white text-[10.5px] font-semibold hover:bg-[var(--accent)] transition-colors"
                      >
                        <span>Google Maps</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  );
                })()}

                <input
                  type="url"
                  dir="ltr"
                  value={pMapLink}
                  onChange={(e) => setPMapLink(e.target.value)}
                  placeholder={
                    lang === 'fa'
                      ? 'لینک گوگل مپ (خودکار با انتخاب از نقشه پر می‌شود)'
                      : 'Google Maps URL (auto-filled when picking on map)'
                  }
                  className="w-full min-h-[40px] px-3.5 rounded-xl app-input text-xs font-mono-num"
                />
              </div>

              {/* Estimated Cost (Only when editing) + Party Type */}
              <div className="rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] p-4 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
                  {editingPartyId && (
                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-[var(--text-muted)] block px-1">
                        {t.party.estimatedCostLabel} ({partyCurrencyLabel})
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        dir="ltr"
                        value={pCost}
                        onChange={(e) => setPCost(formatTomanDots(e.target.value))}
                        placeholder="0"
                        className="w-full min-h-[42px] px-3.5 rounded-xl app-input text-sm font-mono-num"
                      />
                      {(() => {
                        const numCost = parseFormattedNumber(pCost);
                        const formattedNum = numCost.toLocaleString(locale);
                        return (
                          <p className="text-[11px] text-[var(--text-muted)] px-1 leading-snug tabular-nums">
                            {lang === 'fa'
                              ? numCost > 0
                                ? `${formattedNum} تومان (${numberToPersianWords(numCost)} تومان)`
                                : `${formattedNum} تومان`
                              : `${formattedNum} Toman`}
                          </p>
                        );
                      })()}
                    </div>
                  )}

                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-[var(--text-muted)] block px-1">
                      {t.party.typeLabel}
                    </label>
                    <input
                      type="text"
                      value={pType}
                      onChange={(e) => setPType(e.target.value)}
                      placeholder={t.party.typeLabel}
                      className="w-full min-h-[42px] px-3.5 rounded-xl app-input text-sm"
                    />
                  </div>
                </div>

                <textarea
                  rows={2}
                  value={pProgram}
                  onChange={(e) => setPProgram(e.target.value)}
                  placeholder={t.party.programLabel}
                  className="w-full px-3.5 py-2.5 rounded-xl app-input text-sm resize-none"
                />
                <textarea
                  rows={2}
                  value={pDesc}
                  onChange={(e) => setPDesc(e.target.value)}
                  placeholder={t.party.descriptionLabel}
                  className="w-full px-3.5 py-2.5 rounded-xl app-input text-sm resize-none"
                />
              </div>
            </div>
          </form>
        </div>
      )}

      {profile && activeParty && (
        <ReportModal
          open={showReportModal}
          reporterId={profile.id}
          targetType="party"
          targetId={activeParty.id}
          targetLabel={activeParty.name}
          onClose={() => setShowReportModal(false)}
        />
      )}

      <UserProfileModal
        open={Boolean(inspectProfile)}
        onClose={() => setInspectProfile(null)}
        userId={inspectProfile?.userId}
        initialProfile={inspectProfile?.profile}
        onStartChat={() => {
          navigate('/app/contacts');
        }}
      />

      {lightboxMediaUrl && (
        <div
          onClick={() => setLightboxMediaUrl(null)}
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex flex-col items-center justify-center p-4 gap-3"
        >
          <button
            type="button"
            onClick={() => setLightboxMediaUrl(null)}
            aria-label={t.party.closePreviewBtn}
            className="self-end w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxMediaUrl.url}
            alt={lightboxMediaUrl.caption ?? ''}
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[80vh] rounded-2xl object-contain shadow-2xl"
          />
          {lightboxMediaUrl.caption && (
            <p className="text-sm text-white/90 text-center max-w-lg">{lightboxMediaUrl.caption}</p>
          )}
        </div>
      )}

      {/* Map Pickers for Propose Party, Community Voting (Time & Location), and Your RSVP Live Location */}
      <PartyLocationPickerModal
        open={showPartyMapPicker}
        onClose={() => setShowPartyMapPicker(false)}
        lang={lang}
        title={lang === 'fa' ? 'انتخاب محل مهمانی روی نقشه' : 'Select Party Location'}
        subtitle={lang === 'fa' ? 'پین را روی محل دقیق مهمانی قرار دهید' : 'Tap or drag pin to the party venue'}
        initialLat={parseCoordsFromMapLink(pMapLink)?.lat ?? 35.7219}
        initialLng={parseCoordsFromMapLink(pMapLink)?.lng ?? 51.3347}
        initialLabel={pLocation}
        labelPlaceholder={t.party.locationLabel}
        confirmLabel={lang === 'fa' ? 'ثبت محل مهمانی' : 'Set Party Location'}
        onConfirm={({ lat, lng, label }) => {
          setPMapLink(buildGoogleMapsSearchUrl(lat, lng));
          if (label) setPLocation(label);
          else if (!pLocation.trim()) setPLocation(`${lat.toFixed(5)}, ${lng.toFixed(5)}`);
        }}
      />

      <PartyLocationPickerModal
        open={showVoteLocPicker}
        onClose={() => setShowVoteLocPicker(false)}
        lang={lang}
        title={lang === 'fa' ? 'پیشنهاد لوکیشن جدید' : 'Suggest New Location'}
        subtitle={lang === 'fa' ? 'مکان پیشنهادی خود را روی نقشه انتخاب کنید' : 'Pick your suggested venue on the map'}
        initialLat={
          suggestLoc?.lat ??
          parseCoordsFromMapLink(activeParty?.map_link)?.lat ??
          35.7219
        }
        initialLng={
          suggestLoc?.lng ??
          parseCoordsFromMapLink(activeParty?.map_link)?.lng ??
          51.3347
        }
        initialLabel={suggestLoc?.label ?? voteOption}
        labelPlaceholder={lang === 'fa' ? 'نام مکان پیشنهادی' : 'Suggested venue name'}
        confirmLabel={lang === 'fa' ? 'افزودن به رای زمان و مکان' : 'Attach to Time & Location Vote'}
        onConfirm={({ lat, lng, label }) => {
          const cleanLabel = label || voteOption.trim() || `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
          setSuggestLoc({ lat, lng, label: cleanLabel });
          if (label && !voteOption.trim()) setVoteOption(label);
        }}
      />

      <PartyLocationPickerModal
        open={showRsvpLocPicker}
        onClose={() => setShowRsvpLocPicker(false)}
        lang={lang}
        title={lang === 'fa' ? 'اشتراک موقعیت زنده در RSVP' : 'Share Live Location in RSVP'}
        subtitle={lang === 'fa' ? 'موقعیت فعلی شما با شرکت‌کنندگان مهمانی به اشتراک گذاشته می‌شود' : 'Share where you are with party guests'}
        initialLat={
          rsvpLiveLoc?.lat ??
          parseCoordsFromMapLink(activeParty?.map_link)?.lat ??
          35.7219
        }
        initialLng={
          rsvpLiveLoc?.lng ??
          parseCoordsFromMapLink(activeParty?.map_link)?.lng ??
          51.3347
        }
        showLabelInput={false}
        isLive={true}
        showDurationSelector={true}
        confirmLabel={lang === 'fa' ? 'تایید موقعیت زنده' : 'Attach Live Location'}
        onConfirm={({ lat, lng, liveMinutes }) => {
          const now = new Date();
          setRsvpLiveLoc({
            lat,
            lng,
            updatedAt: now.toISOString(),
            liveUntil: new Date(now.getTime() + liveMinutes * 60 * 1000).toISOString(),
          });
        }}
      />
    </div>
  );
};
