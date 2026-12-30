import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Ban,
  Check,
  Gift,
  Megaphone,
  RefreshCw,
  RotateCcw,
  ScrollText,
  Search,
  Settings,
  Shield,
  ShieldAlert,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import {
  COINS,
  getBaseMps,
  getEffectiveClickValue,
  getEffectiveMps,
  PREMIUM_COIN_IDS,
  UPGRADES,
} from '../game/economy';
import { formatMoney, formatRate, formatWhole } from '../game/format';
import {
  ALL_WHEEL_REWARDS,
  DEFAULT_NEW_YEAR_EVENT_CONFIG,
} from '../game/newYearEvent';
import type {
  AdminGrantItemType,
  AdminGrantRecord,
  AdminLogRecord,
  AnnouncementRecord,
  BanRecord,
  CurrencyExpirationPolicy,
  EventAdminStatsResponse,
  GameConfig,
  NewYearEventConfig,
  PlayerSaveData,
  PremiumOrderRecord,
} from '../game/types';
import {
  banPlayerAdmin,
  fetchAdminGrants,
  fetchAdminLogs,
  fetchAllAnnouncementsAdmin,
  fetchAllBansAdmin,
  fetchAllPlayersAdmin,
  fetchPremiumOrdersAdmin,
  findPlayerByUsernameAdmin,
  grantItemToPlayerAdmin,
  publishAnnouncementAdmin,
  purgeNonRegisteredLeaderboardEntriesAdmin,
  resetPlayerProgressAdmin,
  saveGameConfigAdmin,
  toggleOrDeleteAnnouncementAdmin,
  unbanPlayerAdmin,
  verifyAdminAccessOnServer,
} from '../lib/adminService';
import {
  fetchEventAdminStats,
  fetchEventStatus,
  updateNewYearEventConfig,
} from '../lib/eventService';
import { VerifiedBadge } from './VerifiedBadge';

type AdminTab =
  | 'overview'
  | 'event'
  | 'give'
  | 'bans'
  | 'reset'
  | 'players'
  | 'announcements'
  | 'config'
  | 'logs';

interface AdminPanelViewProps {
  currentUserUid: string | null;
  gameConfig: GameConfig;
  eventConfig?: NewYearEventConfig;
  onConfigUpdated: (next: GameConfig) => void;
  onEventConfigUpdated?: (next: NewYearEventConfig) => void;
  onAnnouncementsUpdated: () => void;
  onSelfGranted: (reason?: 'grant' | 'reset') => void;
  onNotify: (message: string) => void;
}

const BAN_DURATIONS = [
  { label: '1 Hour', ms: 60 * 60 * 1000 },
  { label: '24 Hours', ms: 24 * 60 * 60 * 1000 },
  { label: '7 Days', ms: 7 * 24 * 60 * 60 * 1000 },
  { label: '30 Days', ms: 30 * 24 * 60 * 60 * 1000 },
  { label: 'Permanent', ms: 0 },
];

function formatDateTime(ms: number): string {
  if (!ms || !Number.isFinite(ms)) return '—';
  try {
    return new Date(ms).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
}

export function AdminPanelView({
  currentUserUid,
  gameConfig,
  eventConfig,
  onConfigUpdated,
  onEventConfigUpdated,
  onAnnouncementsUpdated,
  onSelfGranted,
  onNotify,
}: AdminPanelViewProps) {
  const [authState, setAuthState] = useState<'verifying' | 'authorized' | 'denied'>('verifying');
  const [deniedReason, setDeniedReason] = useState('Administrator privileges required.');
  const [tab, setTab] = useState<AdminTab>('overview');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Loaded admin data
  const [players, setPlayers] = useState<PlayerSaveData[]>([]);
  const [bans, setBans] = useState<BanRecord[]>([]);
  const [announcements, setAnnouncements] = useState<AnnouncementRecord[]>([]);
  const [grants, setGrants] = useState<AdminGrantRecord[]>([]);
  const [logs, setLogs] = useState<AdminLogRecord[]>([]);
  const [orders, setOrders] = useState<PremiumOrderRecord[]>([]);

  // Give form state
  const [giveUsername, setGiveUsername] = useState('');
  const [giveType, setGiveType] = useState<AdminGrantItemType>('money');
  const [giveItemId, setGiveItemId] = useState('cash_grant');
  const [giveAmount, setGiveAmount] = useState('1000');
  const [giveNote, setGiveNote] = useState('');
  const [giveConfirming, setGiveConfirming] = useState(false);
  const [giveBusy, setGiveBusy] = useState(false);

  // Ban form state
  const [banUsername, setBanUsername] = useState('');
  const [banDurationIdx, setBanDurationIdx] = useState(1);
  const [banReason, setBanReason] = useState('');
  const [banConfirming, setBanConfirming] = useState(false);
  const [banBusy, setBanBusy] = useState(false);
  const [unbanConfirmUid, setUnbanConfirmUid] = useState<string | null>(null);

  // Players search & selection
  const [playerQuery, setPlayerQuery] = useState('');
  const [selectedPlayer, setSelectedPlayer] = useState<PlayerSaveData | null>(null);

  // Restart Player Progress state
  const [resetSearchInput, setResetSearchInput] = useState('');
  const [resetSearching, setResetSearching] = useState(false);
  const [resetTarget, setResetTarget] = useState<PlayerSaveData | null>(null);
  const [resetNotFound, setResetNotFound] = useState<string | null>(null);
  const [resetStepConfirm, setResetStepConfirm] = useState(false);
  const [resetAckChecked, setResetAckChecked] = useState(false);
  const [resetConfirmText, setResetConfirmText] = useState('');
  const [resetBusy, setResetBusy] = useState(false);
  const [resetSuccessMsg, setResetSuccessMsg] = useState<string | null>(null);

  // Announcements form
  const [annTitle, setAnnTitle] = useState('');
  const [annMessage, setAnnMessage] = useState('');
  const [annCategory, setAnnCategory] = useState<AnnouncementRecord['category']>('update');
  const [annBusy, setAnnBusy] = useState(false);
  const [deleteAnnConfirmId, setDeleteAnnConfirmId] = useState<string | null>(null);

  // Config editor state
  const [draftConfig, setDraftConfig] = useState<GameConfig>(gameConfig);
  const [configBusy, setConfigBusy] = useState(false);

  // Activity log filter
  const [logFilter, setLogFilter] = useState<'all' | AdminLogRecord['category']>('all');
  const [purgeBusy, setPurgeBusy] = useState(false);

  // New Year's Fireworks Festival admin state
  const [eventStats, setEventStats] = useState<EventAdminStatsResponse | null>(null);
  const [eventStatsError, setEventStatsError] = useState<string | null>(null);
  const [eventConfigDraft, setEventConfigDraft] = useState<NewYearEventConfig>(
    eventConfig ?? DEFAULT_NEW_YEAR_EVENT_CONFIG
  );
  const [eventConfigBusy, setEventConfigBusy] = useState(false);
  const [eventStatsLoading, setEventStatsLoading] = useState(false);

  useEffect(() => {
    setDraftConfig(gameConfig);
  }, [gameConfig]);

  useEffect(() => {
    if (eventConfig) {
      setEventConfigDraft(eventConfig);
    }
  }, [eventConfig]);

  const loadFestivalAdminData = useCallback(async () => {
    setEventStatsLoading(true);
    setEventStatsError(null);
    try {
      const [statusRes, statsRes] = await Promise.all([
        fetchEventStatus(),
        fetchEventAdminStats(),
      ]);
      setEventConfigDraft(statusRes.config);
      if (statsRes.ok && statsRes.stats) {
        setEventStats(statsRes.stats);
      } else {
        setEventStatsError(statsRes.reason || 'Could not load festival analytics.');
      }
    } catch (err) {
      setEventStatsError(err instanceof Error ? err.message : 'Could not load festival analytics.');
    } finally {
      setEventStatsLoading(false);
    }
  }, []);

  const handleSaveEventConfig = useCallback(async () => {
    setEventConfigBusy(true);
    setEventStatsError(null);
    try {
      const parsedDeadline = Date.parse(eventConfigDraft.deadlineIso);
      if (!Number.isFinite(parsedDeadline)) {
        setEventStatsError('Please enter a valid ISO deadline timestamp (e.g. 2027-01-06T07:59:59.000Z).');
        return;
      }
      const res = await updateNewYearEventConfig({
        enabled: eventConfigDraft.enabled,
        title: eventConfigDraft.title.trim() || DEFAULT_NEW_YEAR_EVENT_CONFIG.title,
        deadlineIso: new Date(parsedDeadline).toISOString(),
        timezone: eventConfigDraft.timezone.trim() || DEFAULT_NEW_YEAR_EVENT_CONFIG.timezone,
        currencyExpirationPolicy: eventConfigDraft.currencyExpirationPolicy,
      });
      if (!res.ok || !res.config) {
        setEventStatsError(res.reason || 'Failed to update New Year’s Festival configuration.');
        return;
      }
      setEventConfigDraft(res.config);
      onEventConfigUpdated?.(res.config);
      onNotify("New Year's Festival settings saved.");
      void loadFestivalAdminData();
    } finally {
      setEventConfigBusy(false);
    }
  }, [eventConfigDraft, loadFestivalAdminData, onEventConfigUpdated, onNotify]);

  const loadAllAdminData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [p, b, a, g, l, o] = await Promise.all([
        fetchAllPlayersAdmin(),
        fetchAllBansAdmin(),
        fetchAllAnnouncementsAdmin(),
        fetchAdminGrants(),
        fetchAdminLogs(),
        fetchPremiumOrdersAdmin(),
      ]);
      setPlayers(p);
      setBans(b);
      setAnnouncements(a);
      setGrants(g);
      setLogs(l);
      setOrders(o);
      void loadFestivalAdminData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load admin dashboard data.');
    } finally {
      setLoading(false);
    }
  }, [loadFestivalAdminData]);

  // Verify admin access on server BEFORE showing controls
  useEffect(() => {
    let active = true;
    const verify = async () => {
      setAuthState('verifying');
      const res = await verifyAdminAccessOnServer();
      if (!active) return;
      if (!res.authorized) {
        setDeniedReason(res.reason || 'Access denied: owner credentials required.');
        setAuthState('denied');
        return;
      }
      setAuthState('authorized');
      void loadAllAdminData();
    };
    void verify();
    return () => {
      active = false;
    };
  }, [currentUserUid, loadAllAdminData]);

  // Adjust default itemId when giveType changes
  useEffect(() => {
    if (giveType === 'money') setGiveItemId('cash_grant');
    else if (giveType === 'reward') setGiveItemId('special_reward');
    else if (giveType === 'coin') setGiveItemId(COINS[1]?.id || 'bronze_crest');
    else if (giveType === 'premium') setGiveItemId('x2_money');
    else if (giveType === 'upgrade') setGiveItemId(UPGRADES[0]?.id || 'click_polish');
    else if (giveType === 'rebirth') setGiveItemId('rebirth_boost');
    setGiveConfirming(false);
  }, [giveType]);

  const economyStats = useMemo(() => {
    const totalWealth = players.reduce((s, p) => s + p.lifetimeEarnings, 0);
    const circulatingBalance = players.reduce((s, p) => s + p.balance, 0);
    const totalRebirths = players.reduce((s, p) => s + p.rebirthCount, 0);
    const totalMps = players.reduce((s, p) => s + getEffectiveMps(p), 0);
    const premiumOwners = players.filter(
      (p) =>
        p.hasDoubleMoney ||
        p.ownedCoinIds.includes('admin_coin') ||
        p.ownedCoinIds.includes('owner_coin')
    ).length;
    const activeBans = bans.filter(
      (b) => b.isActive && (b.expiresAtMs === 0 || b.expiresAtMs > Date.now())
    ).length;

    const flaggedPlayers = players.filter((p) => {
      if (p.isVerifiedOwner) return false;
      const baseMps = getBaseMps(p.mpsUpgradeLevels);
      const clickVal = getEffectiveClickValue(p);
      const hasHighEarningsWithNoClicks =
        p.lifetimeEarnings > 50_000 && p.totalClicks < 10 && baseMps <= 0;
      const extremeEarningsPerClick =
        p.totalClicks > 0 &&
        baseMps <= 0 &&
        p.lifetimeEarnings / p.totalClicks > Math.max(500, clickVal * 250);
      const suspiciousRebirth = p.rebirthCount > 0 && p.lifetimeEarnings < 10_000;
      return hasHighEarningsWithNoClicks || extremeEarningsPerClick || suspiciousRebirth;
    });

    const topGenerators = [...players]
      .sort((a, b) => getEffectiveMps(b) - getEffectiveMps(a))
      .slice(0, 5);

    return {
      totalWealth,
      circulatingBalance,
      totalRebirths,
      totalMps,
      premiumOwners,
      activeBans,
      flaggedPlayers,
      topGenerators,
    };
  }, [players, bans]);

  const filteredPlayers = useMemo(() => {
    const q = playerQuery.trim().toLowerCase();
    if (!q) return players;
    return players.filter(
      (p) => p.username.toLowerCase().includes(q) || p.ownerId.toLowerCase().includes(q)
    );
  }, [players, playerQuery]);

  const activeBans = useMemo(
    () =>
      bans.filter((b) => b.isActive && (b.expiresAtMs === 0 || b.expiresAtMs > Date.now())),
    [bans]
  );

  const pastBans = useMemo(
    () =>
      bans.filter((b) => !b.isActive || (b.expiresAtMs > 0 && b.expiresAtMs <= Date.now())),
    [bans]
  );

  const visibleLogs = useMemo(
    () => (logFilter === 'all' ? logs : logs.filter((l) => l.category === logFilter)),
    [logs, logFilter]
  );

  const resetHistoryLogs = useMemo(
    () => logs.filter((l) => l.category === 'reset'),
    [logs]
  );

  const handleConfirmGrant = async () => {
    setGiveBusy(true);
    setErrorMsg(null);
    try {
      const result = await grantItemToPlayerAdmin({
        targetUsername: giveUsername.trim(),
        itemType: giveType,
        itemId: giveItemId,
        amount: Number(giveAmount) || 0,
        note: giveNote,
      });
      setGiveConfirming(false);
      setGiveNote('');
      onNotify(`Granted to ${result.targetUsername}!`);
      if (result.targetUserId === currentUserUid) {
        onSelfGranted();
      }
      await loadAllAdminData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Grant failed.');
    } finally {
      setGiveBusy(false);
    }
  };

  const handleConfirmBan = async () => {
    setBanBusy(true);
    setErrorMsg(null);
    try {
      const dur = BAN_DURATIONS[banDurationIdx] || BAN_DURATIONS[1];
      await banPlayerAdmin({
        targetUsername: banUsername.trim(),
        durationLabel: dur.label,
        durationMs: dur.ms,
        reason: banReason,
      });
      setBanConfirming(false);
      setBanUsername('');
      setBanReason('');
      onNotify('Player banned and logged.');
      await loadAllAdminData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Ban failed.');
    } finally {
      setBanBusy(false);
    }
  };

  const handleUnban = async (ban: BanRecord) => {
    setErrorMsg(null);
    try {
      await unbanPlayerAdmin(ban);
      setUnbanConfirmUid(null);
      onNotify(`Unbanned ${ban.username}.`);
      await loadAllAdminData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unban failed.');
    }
  };

  const handleSearchResetPlayer = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const query = resetSearchInput.trim();
    setErrorMsg(null);
    setResetSuccessMsg(null);
    setResetNotFound(null);
    setResetStepConfirm(false);
    setResetAckChecked(false);
    setResetConfirmText('');
    if (!query) {
      setResetTarget(null);
      return;
    }
    setResetSearching(true);
    try {
      const found = await findPlayerByUsernameAdmin(query);
      if (!found) {
        setResetTarget(null);
        setResetNotFound(`No registered player found with username "${query}".`);
      } else {
        setResetTarget(found);
      }
    } catch (err) {
      setResetTarget(null);
      setErrorMsg(err instanceof Error ? err.message : 'Player search failed.');
    } finally {
      setResetSearching(false);
    }
  };

  const handleConfirmResetPlayer = async () => {
    if (!resetTarget) return;
    setResetBusy(true);
    setErrorMsg(null);
    setResetSuccessMsg(null);
    try {
      const result = await resetPlayerProgressAdmin({
        targetUserId: resetTarget.ownerId,
        targetUsername: resetTarget.username,
        confirmation: resetConfirmText,
        confirmedStep: resetAckChecked,
      });
      setResetStepConfirm(false);
      setResetAckChecked(false);
      setResetConfirmText('');
      setResetTarget(null);
      setResetSearchInput('');
      setResetSuccessMsg(
        `Progress reset succeeded for ${result.targetUsername}. Account details, verified status, and ${result.preservedPremiumCount} verified purchase entitlement(s) were preserved.`
      );
      onNotify(`Reset progress for ${result.targetUsername}.`);
      if (result.targetUserId === currentUserUid) {
        onSelfGranted('reset');
      }
      await loadAllAdminData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to reset player progress.');
    } finally {
      setResetBusy(false);
    }
  };

  const handlePublishAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    setAnnBusy(true);
    setErrorMsg(null);
    try {
      await publishAnnouncementAdmin({
        title: annTitle,
        message: annMessage,
        category: annCategory,
      });
      setAnnTitle('');
      setAnnMessage('');
      onNotify('Announcement published.');
      onAnnouncementsUpdated();
      await loadAllAdminData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not publish announcement.');
    } finally {
      setAnnBusy(false);
    }
  };

  const handleAnnouncementAction = async (
    ann: AnnouncementRecord,
    mode: 'toggle' | 'delete'
  ) => {
    setErrorMsg(null);
    try {
      await toggleOrDeleteAnnouncementAdmin(ann, mode);
      setDeleteAnnConfirmId(null);
      onNotify(mode === 'delete' ? 'Announcement deleted.' : 'Announcement visibility updated.');
      onAnnouncementsUpdated();
      await loadAllAdminData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Announcement update failed.');
    }
  };

  const handleSaveConfig = async () => {
    setConfigBusy(true);
    setErrorMsg(null);
    try {
      await saveGameConfigAdmin(draftConfig);
      onConfigUpdated({ ...draftConfig, updatedAtMs: Date.now() });
      onNotify('Game settings saved.');
      await loadAllAdminData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not save game settings.');
    } finally {
      setConfigBusy(false);
    }
  };

  if (authState === 'verifying') {
    return (
      <div className="mx-auto max-w-3xl px-4 py-20 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-[#2D3B73] bg-[#0D1433] shadow-lg">
          <Shield className="h-6 w-6 animate-pulse text-sky-400" />
        </div>
        <h1 className="font-display mt-4 text-xl font-bold text-white">
          Verifying administrator session…
        </h1>
        <p className="mt-1 text-sm text-[#B8C4E8]">
          Checking signed server token permissions before loading controls.
        </p>
      </div>
    );
  }

  if (authState === 'denied') {
    return (
      <div className="mx-auto max-w-xl px-4 py-16">
        <div className="rounded-3xl border border-rose-400/40 bg-[#0D1433]/92 p-8 text-center shadow-xl">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-500/20 text-rose-300">
            <ShieldAlert className="h-6 w-6" />
          </div>
          <h1 className="font-display mt-4 text-2xl font-extrabold text-white">
            Admin Access Restricted
          </h1>
          <p className="mt-2 text-sm text-[#B8C4E8]">{deniedReason}</p>
        </div>
      </div>
    );
  }

  const navItems: { id: AdminTab; label: string; icon: typeof Shield }[] = [
    { id: 'overview', label: 'Economy', icon: Activity },
    { id: 'event', label: 'Festival', icon: Sparkles },
    { id: 'give', label: 'Give System', icon: Gift },
    { id: 'bans', label: 'Bans', icon: Ban },
    { id: 'reset', label: 'Restart Player', icon: RotateCcw },
    { id: 'players', label: 'Players', icon: Users },
    { id: 'announcements', label: 'Announcements', icon: Megaphone },
    { id: 'config', label: 'Game Control', icon: Settings },
    { id: 'logs', label: 'Activity Logs', icon: ScrollText },
  ];

  return (
    <div className="mx-auto max-w-7xl px-4 pb-24 pt-6 sm:px-6 md:pb-12 md:pt-8">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-sky-300">
            <Shield className="h-3.5 w-3.5" />
            <span>Owner Command Center</span>
          </div>
          <h1 className="font-display mt-1 flex items-center gap-2 text-3xl font-extrabold tracking-tight text-white">
            <span>Admin Panel</span>
            <VerifiedBadge size="md" />
          </h1>
          <p className="mt-1 text-sm text-[#B8C4E8]">
            Server-verified console for junior_owner · All changes are recorded in immutable audit logs.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadAllAdminData()}
          disabled={loading}
          className="inline-flex shrink-0 items-center gap-2 self-start rounded-xl border border-[#2D3B73] bg-[#0D1433] px-4 py-2 text-xs font-bold text-white transition hover:border-amber-400/60 hover:bg-[#141D46] disabled:opacity-60 sm:self-auto"
        >
          <RefreshCw className={`h-3.5 w-3.5 text-amber-300 ${loading ? 'animate-spin' : ''}`} />
          <span>{loading ? 'Refreshing…' : 'Refresh Data'}</span>
        </button>
      </div>

      {/* Section Navigation */}
      <div className="mt-6 flex items-center gap-1.5 overflow-x-auto border-b border-[#233063] pb-3">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setTab(item.id);
                setErrorMsg(null);
              }}
              className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                active
                  ? 'bg-amber-400 text-[#070B1E] shadow-xs'
                  : 'border border-[#233063] bg-[#0D1433] text-[#B8C4E8] hover:text-white'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="mt-5 flex items-start gap-2 rounded-2xl border border-rose-400/40 bg-rose-950/50 px-4 py-3 text-xs font-semibold text-rose-200"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* ---------------- NEW YEAR'S FIREWORKS FESTIVAL ---------------- */}
      {tab === 'event' && (
        <div className="mt-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display flex items-center gap-2 text-2xl font-extrabold text-white">
                <Sparkles className="h-5 w-5 text-amber-300" />
                <span>New Year&apos;s Fireworks Festival</span>
              </h2>
              <p className="mt-0.5 text-xs text-[#B8C4E8]">
                Manage live availability, deadline, expiration policy, analytics, transactions, and anti-abuse flags.
              </p>
            </div>
            <button
              type="button"
              disabled={eventStatsLoading}
              onClick={() => void loadFestivalAdminData()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#2D3B73] bg-[#0D1433] px-3.5 py-2 text-xs font-bold text-white transition hover:border-amber-400/60 disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 text-amber-300 ${eventStatsLoading ? 'animate-spin' : ''}`} />
              <span>{eventStatsLoading ? 'Refreshing…' : 'Refresh Festival Stats'}</span>
            </button>
          </div>

          {eventStatsError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-2xl border border-rose-400/40 bg-rose-950/50 px-4 py-3 text-xs font-semibold text-rose-200"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{eventStatsError}</span>
            </div>
          )}

          {/* Festival KPIs */}
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
            {[
              { label: 'Participants', value: formatWhole(eventStats?.participatingPlayers ?? 0) },
              { label: 'Total FW Earned', value: formatWhole(eventStats?.totalFireworksEarned ?? 0) },
              { label: 'Total FW Spent', value: formatWhole(eventStats?.totalFireworksSpent ?? 0) },
              { label: 'Wheel Spins', value: formatWhole(eventStats?.totalWheelSpins ?? 0) },
              { label: 'Event Shop Buys', value: formatWhole(eventStats?.totalShopPurchases ?? 0) },
            ].map((card) => (
              <div
                key={card.label}
                className="rounded-2xl border border-[#2D3B73] bg-[#0D1433]/92 p-5 shadow-md"
              >
                <p className="text-xs font-medium text-[#9FB0DC]">{card.label}</p>
                <p className="font-mono mt-1.5 text-xl font-extrabold tabular-nums text-amber-300">
                  {card.value}
                </p>
              </div>
            ))}
          </div>

          <div className="grid gap-6 lg:grid-cols-[1.1fr_0.9fr]">
            {/* Event Configuration Controls */}
            <section className="rounded-3xl border border-[#2D3B73] bg-[#0D1433]/92 p-6 shadow-lg">
              <h3 className="font-display text-lg font-bold text-white">
                Festival Configuration
              </h3>
              <p className="mt-0.5 text-xs text-[#B8C4E8]">
                Disabling or expiring the event stops new click rewards, wheel spins, and shop purchases while keeping owned coins &amp; history intact.
              </p>

              <div className="mt-5 space-y-4">
                <div className="flex items-center justify-between gap-4 rounded-2xl border border-[#233063] bg-[#0A102B] p-4">
                  <div>
                    <p className="text-sm font-bold text-white">Event Enabled</p>
                    <p className="text-xs text-[#B8C4E8]">
                      Master switch for Fireworks rewards, Wheel, and Event Shop.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={eventConfigDraft.enabled}
                    onClick={() =>
                      setEventConfigDraft((prev) => ({ ...prev, enabled: !prev.enabled }))
                    }
                    className={`relative h-7 w-12 shrink-0 rounded-full transition ${
                      eventConfigDraft.enabled ? 'bg-amber-400' : 'bg-[#253264]'
                    }`}
                  >
                    <span
                      className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow-xs transition-all ${
                        eventConfigDraft.enabled ? 'left-6' : 'left-1'
                      }`}
                    />
                  </button>
                </div>

                <div>
                  <label className="text-xs font-bold text-white">Event Title</label>
                  <input
                    type="text"
                    maxLength={80}
                    value={eventConfigDraft.title}
                    onChange={(e) =>
                      setEventConfigDraft((prev) => ({ ...prev, title: e.target.value }))
                    }
                    className="mt-1.5 w-full rounded-xl border border-[#2D3B73] bg-[#0A102B] px-3 py-2 text-sm text-white outline-none focus:border-amber-400"
                  />
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="text-xs font-bold text-white">Deadline (ISO UTC)</label>
                    <input
                      type="text"
                      value={eventConfigDraft.deadlineIso}
                      onChange={(e) =>
                        setEventConfigDraft((prev) => ({ ...prev, deadlineIso: e.target.value }))
                      }
                      className="font-mono mt-1.5 w-full rounded-xl border border-[#2D3B73] bg-[#0A102B] px-3 py-2 text-xs text-white outline-none focus:border-amber-400"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-white">Display Timezone</label>
                    <input
                      type="text"
                      value={eventConfigDraft.timezone}
                      onChange={(e) =>
                        setEventConfigDraft((prev) => ({ ...prev, timezone: e.target.value }))
                      }
                      className="font-mono mt-1.5 w-full rounded-xl border border-[#2D3B73] bg-[#0A102B] px-3 py-2 text-xs text-white outline-none focus:border-amber-400"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-xs font-bold text-white">
                    Currency Expiration Policy
                  </label>
                  <select
                    value={eventConfigDraft.currencyExpirationPolicy}
                    onChange={(e) =>
                      setEventConfigDraft((prev) => ({
                        ...prev,
                        currencyExpirationPolicy: e.target.value as CurrencyExpirationPolicy,
                      }))
                    }
                    className="mt-1.5 w-full rounded-xl border border-[#2D3B73] bg-[#0A102B] px-3 py-2 text-sm text-white outline-none focus:border-amber-400"
                  >
                    <option value="preserve">Preserve balances (read-only after end)</option>
                    <option value="freeze">Freeze balances</option>
                    <option value="convert_disabled">Disable conversions &amp; spending</option>
                  </select>
                </div>

                <button
                  type="button"
                  disabled={eventConfigBusy}
                  onClick={() => void handleSaveEventConfig()}
                  className="inline-flex items-center gap-2 rounded-xl bg-amber-400 px-5 py-2.5 text-sm font-bold text-[#070B1E] transition hover:bg-amber-300 disabled:opacity-60"
                >
                  <Check className="h-4 w-4" />
                  <span>{eventConfigBusy ? 'Saving…' : 'Save Festival Settings'}</span>
                </button>
              </div>
            </section>

            {/* Reward Distribution */}
            <section className="rounded-3xl border border-[#2D3B73] bg-[#0D1433]/92 p-6 shadow-lg">
              <h3 className="font-display text-lg font-bold text-white">
                Wheel Reward Distribution
              </h3>
              <p className="mt-0.5 text-xs text-[#B8C4E8]">
                Recorded server-side outcomes across all non-test player spins.
              </p>
              <div className="mt-4 space-y-2.5">
                {ALL_WHEEL_REWARDS.map((reward) => {
                  const count = eventStats?.rewardCounts?.[reward.id] ?? 0;
                  const totalSpins = Math.max(1, eventStats?.totalWheelSpins ?? 0);
                  const pct = (eventStats?.totalWheelSpins ?? 0) > 0
                    ? ((count / totalSpins) * 100).toFixed(1)
                    : '0.0';
                  return (
                    <div
                      key={reward.id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-[#233063] bg-[#0A102B] px-3.5 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-bold text-white">{reward.label}</p>
                        <p className="text-[11px] text-[#9FB0DC]">
                          Configured odds: {reward.probabilityPercent}%
                        </p>
                      </div>
                      <div className="text-right font-mono tabular-nums">
                        <p className="font-bold text-amber-300">{formatWhole(count)}</p>
                        <p className="text-[11px] text-[#9FB0DC]">{pct}% actual</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>

          {/* Suspicious Activity & Transactions */}
          <div className="grid gap-6 lg:grid-cols-2">
            <section className="rounded-3xl border border-[#2D3B73] bg-[#0D1433]/92 p-6 shadow-lg">
              <h3 className="font-display text-lg font-bold text-white">
                Suspicious Activity Flags ({eventStats?.suspiciousRecords.length ?? 0})
              </h3>
              <p className="mt-0.5 text-xs text-[#B8C4E8]">
                Click-rate anomalies are logged for review without auto-banning legitimate players.
              </p>
              <div className="mt-4 max-h-80 space-y-2 overflow-y-auto pr-1">
                {!eventStats || eventStats.suspiciousRecords.length === 0 ? (
                  <p className="py-6 text-center text-xs text-[#9FB0DC]">
                    No suspicious event activity flagged.
                  </p>
                ) : (
                  eventStats.suspiciousRecords.map((rec) => (
                    <div
                      key={rec.id}
                      className="rounded-xl border border-amber-400/35 bg-amber-950/30 p-3 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-amber-200">{rec.username}</span>
                        <span className="text-[11px] text-[#B8C4E8]">
                          {formatDateTime(rec.serverTimeMs)}
                        </span>
                      </div>
                      <p className="mt-1 text-white">{rec.label || rec.rewardId}</p>
                    </div>
                  ))
                )}
              </div>
            </section>

            <section className="rounded-3xl border border-[#2D3B73] bg-[#0D1433]/92 p-6 shadow-lg">
              <h3 className="font-display text-lg font-bold text-white">
                Recent Festival Transactions
              </h3>
              <p className="mt-0.5 text-xs text-[#B8C4E8]">
                Latest click milestones, wheel spins, and Fireworks Shop purchases.
              </p>
              <div className="mt-4 max-h-80 space-y-2 overflow-y-auto pr-1">
                {!eventStats || eventStats.transactions.length === 0 ? (
                  <p className="py-6 text-center text-xs text-[#9FB0DC]">
                    No festival transactions recorded yet.
                  </p>
                ) : (
                  eventStats.transactions.slice(0, 40).map((tx) => (
                    <div
                      key={tx.id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-[#233063] bg-[#0A102B] px-3.5 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-bold text-white">
                          {tx.username} · <span className="text-amber-300">{tx.txType}</span>
                        </p>
                        <p className="truncate text-[11px] text-[#B8C4E8]">{tx.label}</p>
                      </div>
                      <div className="shrink-0 text-right font-mono text-[11px] tabular-nums">
                        {tx.fireworksDelta !== 0 && (
                          <p className={tx.fireworksDelta > 0 ? 'text-emerald-300' : 'text-rose-300'}>
                            {tx.fireworksDelta > 0 ? '+' : ''}
                            {formatWhole(tx.fireworksDelta)} FW
                          </p>
                        )}
                        {tx.moneyDelta !== 0 && (
                          <p className={tx.moneyDelta > 0 ? 'text-amber-300' : 'text-[#CBD5F5]'}>
                            {tx.moneyDelta > 0 ? '+' : '-'}
                            {formatMoney(Math.abs(tx.moneyDelta))}
                          </p>
                        )}
                        <p className="text-[10px] text-[#8E9DC8]">
                          {formatDateTime(tx.serverTimeMs)}
                        </p>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        </div>
      )}

      {/* ---------------- OVERVIEW & ECONOMY ---------------- */}
      {tab === 'overview' && (
        <div className="mt-6 space-y-6">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
            {[
              { label: 'Registered Players', value: formatWhole(players.length) },
              { label: 'Lifetime Wealth', value: formatMoney(economyStats.totalWealth) },
              { label: 'Circulating Balance', value: formatMoney(economyStats.circulatingBalance) },
              { label: 'Live Passive Output', value: formatRate(economyStats.totalMps) },
              { label: 'Total Rebirths', value: formatWhole(economyStats.totalRebirths) },
              { label: 'Active Bans / Premium Owners', value: `${economyStats.activeBans} / ${economyStats.premiumOwners}` },
            ].map((card) => (
              <div
                key={card.label}
                className="rounded-2xl border border-[#E5E0D5] bg-white p-5 shadow-xs"
              >
                <p className="text-xs font-medium text-[#5C6470]">{card.label}</p>
                <p className="font-mono mt-1.5 text-xl font-extrabold tabular-nums text-[#1D222B] sm:text-2xl">
                  {card.value}
                </p>
              </div>
            ))}
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            {/* Top Money Generators */}
            <section className="rounded-3xl border border-[#E5E0D5] bg-white p-6 shadow-xs">
              <h2 className="font-display text-lg font-bold text-[#1D222B]">
                Top Money Generators (MPS)
              </h2>
              <div className="mt-4 divide-y divide-[#EFECE5]">
                {economyStats.topGenerators.length === 0 ? (
                  <p className="py-4 text-sm text-[#5C6470]">No players recorded yet.</p>
                ) : (
                  economyStats.topGenerators.map((p) => (
                    <div key={p.ownerId} className="flex items-center justify-between gap-3 py-3">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span className="truncate text-sm font-bold text-[#1D222B]">
                          {p.username}
                        </span>
                        {p.isVerifiedOwner && <VerifiedBadge size="xs" />}
                      </div>
                      <span className="font-mono shrink-0 text-xs font-bold tabular-nums text-[#8F5E06]">
                        {formatRate(getEffectiveMps(p))}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </section>

            {/* Suspicious Activity Monitor */}
            <section className="rounded-3xl border border-[#E5E0D5] bg-white p-6 shadow-xs">
              <h2 className="font-display text-lg font-bold text-[#1D222B]">
                Suspicious Transaction Monitor
              </h2>
              <p className="mt-0.5 text-xs text-[#5C6470]">
                Flags accounts with extreme earnings-to-click ratios or mismatched rebirth counts.
              </p>
              <div className="mt-4 space-y-2.5">
                {economyStats.flaggedPlayers.length === 0 ? (
                  <div className="rounded-2xl bg-[#ECFDF5] px-4 py-3 text-xs font-semibold text-[#047857]">
                    No suspicious player economies detected.
                  </div>
                ) : (
                  economyStats.flaggedPlayers.map((p) => (
                    <div
                      key={p.ownerId}
                      className="flex items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-[#1D222B]">{p.username}</p>
                        <p className="font-mono text-[11px] tabular-nums text-[#92400E]">
                          {formatMoney(p.lifetimeEarnings)} · {p.totalClicks} clicks · {p.rebirthCount} rebirths
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setBanUsername(p.username);
                          setTab('bans');
                        }}
                        className="shrink-0 rounded-lg bg-[#1D222B] px-3 py-1.5 text-xs font-semibold text-white"
                      >
                        Review
                      </button>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>

          {/* Premium Orders */}
          <section className="rounded-3xl border border-[#E5E0D5] bg-white p-6 shadow-xs">
            <h2 className="font-display text-lg font-bold text-[#1D222B]">
              Verified Premium Orders (Pata Payments)
            </h2>
            <p className="mt-0.5 text-xs text-[#5C6470]">
              Server-verified real-money checkout receipts will appear here once Pata Payments is enabled.
            </p>
            {orders.length === 0 ? (
              <p className="mt-4 rounded-2xl bg-[#FAF8F2] px-4 py-5 text-center text-xs font-medium text-[#5C6470]">
                No real-money payment orders recorded yet. Checkout is currently disabled pending setup.
              </p>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[540px] text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#E5E0D5] text-[#5C6470]">
                      <th className="py-2 pr-3 font-semibold">Player</th>
                      <th className="py-2 pr-3 font-semibold">Product</th>
                      <th className="py-2 pr-3 font-semibold">Amount</th>
                      <th className="py-2 pr-3 font-semibold">Status</th>
                      <th className="py-2 font-semibold">Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFECE5]">
                    {orders.map((o) => (
                      <tr key={o.id}>
                        <td className="py-2.5 pr-3 font-bold text-[#1D222B]">{o.username}</td>
                        <td className="py-2.5 pr-3">{o.productId}</td>
                        <td className="font-mono py-2.5 pr-3 tabular-nums">${o.amountUsd.toFixed(2)}</td>
                        <td className="py-2.5 pr-3 uppercase">{o.status}</td>
                        <td className="py-2.5 text-[#5C6470]">{formatDateTime(o.createdAtMs)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          <section className="rounded-3xl border border-[#E5E0D5] bg-white p-6 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-lg font-bold text-[#1D222B]">
                  Leaderboard Hygiene (Registered Accounts Only)
                </h2>
                <p className="mt-0.5 text-xs text-[#5C6470]">
                  Scan and permanently remove any leftover guest, anonymous, or test entries from the public leaderboard while preserving all genuine registered players and junior_owner.
                </p>
              </div>
              <button
                type="button"
                disabled={purgeBusy}
                onClick={() => {
                  setPurgeBusy(true);
                  void purgeNonRegisteredLeaderboardEntriesAdmin()
                    .then((res) => {
                      if (res.removedCount === 0) {
                        onNotify('Leaderboard is already clean — only registered players present.');
                      } else {
                        onNotify(
                          `Removed ${res.removedCount} non-registered leaderboard entry(s).`
                        );
                        void loadAllAdminData();
                      }
                    })
                    .catch((err) => {
                      setErrorMsg(
                        err instanceof Error ? err.message : 'Unable to clean leaderboard entries.'
                      );
                    })
                    .finally(() => setPurgeBusy(false));
                }}
                className="shrink-0 rounded-xl bg-[#1D222B] px-4 py-2.5 text-xs font-bold text-white transition hover:bg-[#323A48] disabled:opacity-60"
              >
                {purgeBusy ? 'Cleaning...' : 'Clean Non-Registered Entries'}
              </button>
            </div>
          </section>
        </div>
      )}

      {/* ---------------- GIVE SYSTEM ---------------- */}
      {tab === 'give' && (
        <div className="mt-6 grid gap-6 lg:grid-cols-[0.95fr_1.15fr]">
          <section className="rounded-3xl border border-[#E5E0D5] bg-white p-6 shadow-xs">
            <h2 className="font-display text-xl font-bold text-[#1D222B]">
              Grant Items or Currency
            </h2>
            <p className="mt-1 text-xs text-[#5C6470]">
              Grant directly to junior_owner or any registered test player. Every grant writes an audit entry.
            </p>

            <div className="mt-5 space-y-4">
              <div>
                <label className="text-xs font-bold text-[#1D222B]">Player Username</label>
                <input
                  type="text"
                  value={giveUsername}
                  onChange={(e) => {
                    setGiveUsername(e.target.value);
                    setGiveConfirming(false);
                  }}
                  placeholder="e.g. junior_owner"
                  className="mt-1.5 w-full rounded-xl border border-[#D9D3C7] bg-[#FAF8F2] px-3.5 py-2.5 text-sm font-medium text-[#1D222B] outline-none focus:border-[#D99B1E]"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-[#1D222B]">Reward Category</label>
                <select
                  value={giveType}
                  onChange={(e) => setGiveType(e.target.value as AdminGrantItemType)}
                  className="mt-1.5 w-full rounded-xl border border-[#D9D3C7] bg-[#FAF8F2] px-3.5 py-2.5 text-sm font-medium text-[#1D222B] outline-none focus:border-[#D99B1E]"
                >
                  <option value="money">Money (Cash Grant)</option>
                  <option value="coin">Coin (Unlock & Equip)</option>
                  <option value="premium">Premium Item (x2 / Admin / Owner)</option>
                  <option value="upgrade">Upgrade Levels</option>
                  <option value="rebirth">Rebirths</option>
                  <option value="reward">Special Reward Cash</option>
                </select>
              </div>

              {giveType === 'coin' && (
                <div>
                  <label className="text-xs font-bold text-[#1D222B]">Select Coin</label>
                  <select
                    value={giveItemId}
                    onChange={(e) => setGiveItemId(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-[#D9D3C7] bg-[#FAF8F2] px-3.5 py-2.5 text-sm font-medium text-[#1D222B] outline-none focus:border-[#D99B1E]"
                  >
                    {COINS.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.multiplier.toLocaleString()}×)
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {giveType === 'premium' && (
                <div>
                  <label className="text-xs font-bold text-[#1D222B]">Select Premium Item</label>
                  <select
                    value={giveItemId}
                    onChange={(e) => setGiveItemId(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-[#D9D3C7] bg-[#FAF8F2] px-3.5 py-2.5 text-sm font-medium text-[#1D222B] outline-none focus:border-[#D99B1E]"
                  >
                    <option value="x2_money">x2 Money Pass ($1.00 value)</option>
                    <option value="admin_coin">Admin Coin — 1,000× ($10.00 value)</option>
                    <option value="owner_coin">Owner Coin — 10,000× ($15.00 value)</option>
                  </select>
                </div>
              )}

              {giveType === 'upgrade' && (
                <div>
                  <label className="text-xs font-bold text-[#1D222B]">Select Upgrade</label>
                  <select
                    value={giveItemId}
                    onChange={(e) => setGiveItemId(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-[#D9D3C7] bg-[#FAF8F2] px-3.5 py-2.5 text-sm font-medium text-[#1D222B] outline-none focus:border-[#D99B1E]"
                  >
                    {UPGRADES.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name} ({u.kind === 'click' ? 'Click' : 'MPS'})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {(giveType === 'money' ||
                giveType === 'reward' ||
                giveType === 'upgrade' ||
                giveType === 'rebirth') && (
                <div>
                  <label className="text-xs font-bold text-[#1D222B]">
                    {giveType === 'money' || giveType === 'reward'
                      ? 'Dollar Amount ($)'
                      : 'Levels / Count'}
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={giveAmount}
                    onChange={(e) => {
                      setGiveAmount(e.target.value);
                      setGiveConfirming(false);
                    }}
                    className="font-mono mt-1.5 w-full rounded-xl border border-[#D9D3C7] bg-[#FAF8F2] px-3.5 py-2.5 text-sm font-bold text-[#1D222B] outline-none focus:border-[#D99B1E]"
                  />
                </div>
              )}

              <div>
                <label className="text-xs font-bold text-[#1D222B]">Audit Note (optional)</label>
                <input
                  type="text"
                  maxLength={200}
                  value={giveNote}
                  onChange={(e) => setGiveNote(e.target.value)}
                  placeholder="Reason for this grant"
                  className="mt-1.5 w-full rounded-xl border border-[#D9D3C7] bg-[#FAF8F2] px-3.5 py-2.5 text-sm text-[#1D222B] outline-none focus:border-[#D99B1E]"
                />
              </div>

              {!giveConfirming ? (
                <button
                  type="button"
                  disabled={!giveUsername.trim()}
                  onClick={() => setGiveConfirming(true)}
                  className="w-full rounded-xl bg-[#D99B1E] px-4 py-3 text-sm font-bold text-white transition hover:bg-[#B97C0A] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Review & Confirm Grant
                </button>
              ) : (
                <div className="rounded-2xl border border-[#E6CFA0] bg-[#FFFDF6] p-4">
                  <p className="text-xs font-bold text-[#1D222B]">
                    Confirm granting <span className="text-[#8F5E06]">{giveType}</span> to{' '}
                    <span className="underline">{giveUsername.trim()}</span>?
                  </p>
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      onClick={() => setGiveConfirming(false)}
                      disabled={giveBusy}
                      className="flex-1 rounded-xl border border-[#E5E0D5] bg-white px-3 py-2 text-xs font-bold text-[#1D222B]"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleConfirmGrant()}
                      disabled={giveBusy}
                      className="flex-1 rounded-xl bg-[#1D222B] px-3 py-2 text-xs font-bold text-white disabled:opacity-60"
                    >
                      {giveBusy ? 'Granting…' : 'Confirm Grant'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>

          <section className="rounded-3xl border border-[#E5E0D5] bg-white p-6 shadow-xs">
            <h2 className="font-display text-xl font-bold text-[#1D222B]">
              Grant Transaction History
            </h2>
            <div className="mt-4 max-h-[520px] space-y-2.5 overflow-y-auto pr-1">
              {grants.length === 0 ? (
                <p className="py-6 text-center text-xs text-[#5C6470]">No grants recorded yet.</p>
              ) : (
                grants.map((g) => (
                  <div
                    key={g.id}
                    className="rounded-2xl border border-[#EFECE5] bg-[#FAF8F2] p-3.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-[#1D222B]">{g.itemLabel}</span>
                      <span className="font-mono font-bold text-[#8F5E06]">
                        {g.itemType === 'money' || g.itemType === 'reward'
                          ? formatMoney(g.amount)
                          : `×${formatWhole(g.amount)}`}
                      </span>
                    </div>
                    <p className="mt-1 text-[#5C6470]">
                      To <span className="font-semibold text-[#1D222B]">{g.targetUsername}</span> ·{' '}
                      {formatDateTime(g.createdAtMs)}
                    </p>
                    {g.note && <p className="mt-1 italic text-[#5C6470]">"{g.note}"</p>}
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      )}

      {/* ---------------- BAN SYSTEM ---------------- */}
      {tab === 'bans' && (
        <div className="mt-6 grid gap-6 lg:grid-cols-[0.9fr_1.2fr]">
          <section className="rounded-3xl border border-[#E5E0D5] bg-white p-6 shadow-xs">
            <h2 className="font-display text-xl font-bold text-[#1D222B]">
              Ban a Player
            </h2>
            <p className="mt-1 text-xs text-[#5C6470]">
              Banned players are immediately blocked from saving or playing until their suspension expires or is lifted.
            </p>

            <div className="mt-5 space-y-4">
              <div>
                <label className="text-xs font-bold text-[#1D222B]">Target Username</label>
                <input
                  type="text"
                  value={banUsername}
                  onChange={(e) => {
                    setBanUsername(e.target.value);
                    setBanConfirming(false);
                  }}
                  placeholder="Exact player username"
                  className="mt-1.5 w-full rounded-xl border border-[#D9D3C7] bg-[#FAF8F2] px-3.5 py-2.5 text-sm font-medium text-[#1D222B] outline-none focus:border-[#D99B1E]"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-[#1D222B]">Duration</label>
                <select
                  value={banDurationIdx}
                  onChange={(e) => setBanDurationIdx(Number(e.target.value))}
                  className="mt-1.5 w-full rounded-xl border border-[#D9D3C7] bg-[#FAF8F2] px-3.5 py-2.5 text-sm font-medium text-[#1D222B] outline-none focus:border-[#D99B1E]"
                >
                  {BAN_DURATIONS.map((d, idx) => (
                    <option key={d.label} value={idx}>
                      {d.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-xs font-bold text-[#1D222B]">Reason</label>
                <textarea
                  rows={3}
                  maxLength={300}
                  value={banReason}
                  onChange={(e) => {
                    setBanReason(e.target.value);
                    setBanConfirming(false);
                  }}
                  placeholder="Explain why this account is being suspended…"
                  className="mt-1.5 w-full resize-none rounded-xl border border-[#D9D3C7] bg-[#FAF8F2] px-3.5 py-2.5 text-sm text-[#1D222B] outline-none focus:border-[#D99B1E]"
                />
              </div>

              {!banConfirming ? (
                <button
                  type="button"
                  disabled={!banUsername.trim() || !banReason.trim()}
                  onClick={() => setBanConfirming(true)}
                  className="w-full rounded-xl bg-red-600 px-4 py-3 text-sm font-bold text-white transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Review & Ban Account
                </button>
              ) : (
                <div className="rounded-2xl border border-red-200 bg-red-50 p-4">
                  <p className="text-xs font-bold text-red-900">
                    Ban <span className="underline">{banUsername.trim()}</span> for{' '}
                    {BAN_DURATIONS[banDurationIdx]?.label}?
                  </p>
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      onClick={() => setBanConfirming(false)}
                      disabled={banBusy}
                      className="flex-1 rounded-xl border border-red-200 bg-white px-3 py-2 text-xs font-bold text-[#1D222B]"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleConfirmBan()}
                      disabled={banBusy}
                      className="flex-1 rounded-xl bg-red-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-60"
                    >
                      {banBusy ? 'Banning…' : 'Confirm Ban'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>

          <div className="space-y-6">
            <section className="rounded-3xl border border-[#E5E0D5] bg-white p-6 shadow-xs">
              <h2 className="font-display text-xl font-bold text-[#1D222B]">
                Active Bans ({activeBans.length})
              </h2>
              <div className="mt-4 space-y-3">
                {activeBans.length === 0 ? (
                  <p className="py-4 text-xs text-[#5C6470]">No players are currently banned.</p>
                ) : (
                  activeBans.map((b) => (
                    <div
                      key={b.userId}
                      className="rounded-2xl border border-red-200 bg-red-50/50 p-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-bold text-[#1D222B]">{b.username}</p>
                          <p className="mt-0.5 text-xs text-red-700">
                            {b.durationLabel} ·{' '}
                            {b.expiresAtMs === 0
                              ? 'Permanent'
                              : `Expires ${formatDateTime(b.expiresAtMs)}`}
                          </p>
                          <p className="mt-1 text-xs text-[#5C6470]">Reason: {b.reason}</p>
                        </div>

                        {unbanConfirmUid === b.userId ? (
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => setUnbanConfirmUid(null)}
                              className="rounded-lg border border-[#E5E0D5] bg-white px-2.5 py-1 text-xs font-semibold"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleUnban(b)}
                              className="rounded-lg bg-[#047857] px-2.5 py-1 text-xs font-semibold text-white"
                            >
                              Confirm Unban
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setUnbanConfirmUid(b.userId)}
                            className="rounded-lg bg-[#1D222B] px-3 py-1.5 text-xs font-semibold text-white"
                          >
                            Unban
                          </button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>

            <section className="rounded-3xl border border-[#E5E0D5] bg-white p-6 shadow-xs">
              <h2 className="font-display text-lg font-bold text-[#1D222B]">
                Previous Bans ({pastBans.length})
              </h2>
              <div className="mt-3 max-h-60 space-y-2 overflow-y-auto">
                {pastBans.length === 0 ? (
                  <p className="text-xs text-[#5C6470]">No previous ban records.</p>
                ) : (
                  pastBans.map((b) => (
                    <div
                      key={`${b.userId}_${b.updatedAtMs}`}
                      className="rounded-xl bg-[#FAF8F2] px-3.5 py-2.5 text-xs"
                    >
                      <span className="font-bold text-[#1D222B]">{b.username}</span>
                      <span className="mx-1.5 text-[#8B919C]">·</span>
                      <span className="text-[#5C6470]">{b.durationLabel} (lifted/expired)</span>
                      <p className="mt-0.5 text-[#5C6470]">{b.reason}</p>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        </div>
      )}

      {/* ---------------- RESTART PLAYER PROGRESS ---------------- */}
      {tab === 'reset' && (() => {
        const premiumCoinSet = new Set<string>(PREMIUM_COIN_IDS);
        const targetIsOwner = Boolean(
          resetTarget &&
            (resetTarget.isVerifiedOwner ||
              resetTarget.username.toLowerCase() === 'junior_owner' ||
              resetTarget.ownerId === currentUserUid)
        );
        const targetUpgradeCount = resetTarget
          ? Object.values(resetTarget.clickUpgradeLevels).reduce((s, v) => s + v, 0) +
            Object.values(resetTarget.mpsUpgradeLevels).reduce((s, v) => s + v, 0)
          : 0;
        const targetPremiumCoins = resetTarget
          ? resetTarget.ownedCoinIds.filter((id) => premiumCoinSet.has(id))
          : [];
        const targetRegularCoinsCount = resetTarget
          ? resetTarget.ownedCoinIds.filter((id) => !premiumCoinSet.has(id) && id !== 'bronze_starter').length
          : 0;
        const canExecuteReset =
          Boolean(resetTarget) &&
          resetStepConfirm &&
          resetAckChecked &&
          resetConfirmText.trim() === 'RESET' &&
          !resetBusy;

        return (
          <div className="mt-6 grid gap-6 lg:grid-cols-[1.05fr_0.95fr]">
            <section className="rounded-3xl border border-[#E5E0D5] bg-white p-6 shadow-xs">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-red-50 text-red-600">
                  <RotateCcw className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="font-display text-xl font-bold text-[#1D222B]">
                    Restart Player Progress
                  </h2>
                  <p className="mt-0.5 text-xs leading-relaxed text-[#5C6470]">
                    Search any player by username to reset all gameplay progress back to starting state while preserving their account, login credentials, payment records, and verified real-money purchases.
                  </p>
                </div>
              </div>

              {resetSuccessMsg && (
                <div className="mt-4 flex items-start gap-2 rounded-2xl border border-[#BBF7D0] bg-[#F0FDF4] px-4 py-3 text-xs font-semibold text-[#14532D]">
                  <Check className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{resetSuccessMsg}</span>
                </div>
              )}

              {/* Search Player Form */}
              <form onSubmit={(e) => void handleSearchResetPlayer(e)} className="mt-5">
                <label htmlFor="reset-player-search" className="text-xs font-bold text-[#1D222B]">
                  Player Username
                </label>
                <div className="mt-1.5 flex flex-col gap-2.5 sm:flex-row">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8B919C]" />
                    <input
                      id="reset-player-search"
                      type="text"
                      value={resetSearchInput}
                      onChange={(e) => {
                        setResetSearchInput(e.target.value);
                        setResetNotFound(null);
                      }}
                      placeholder="Enter exact player username"
                      className="w-full rounded-xl border border-[#D9D3C7] bg-[#FAF8F2] py-2.5 pl-10 pr-4 text-sm font-medium text-[#1D222B] outline-none focus:border-[#D99B1E]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={resetSearching || !resetSearchInput.trim()}
                    className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-[#1D222B] px-5 py-2.5 text-sm font-bold text-white transition hover:bg-[#323A48] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Search className="h-4 w-4" />
                    <span>{resetSearching ? 'Searching…' : 'Search Player'}</span>
                  </button>
                </div>
              </form>

              {resetNotFound && (
                <div className="mt-4 rounded-2xl border border-[#E5E0D5] bg-[#FAF8F2] px-4 py-3 text-xs font-medium text-[#5C6470]">
                  {resetNotFound}
                </div>
              )}

              {/* Matched Player Profile & Two-Step Confirmation */}
              {resetTarget && (
                <div className="mt-5 space-y-4 rounded-2xl border border-[#E5E0D5] bg-[#FAF8F2] p-5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <h3 className="font-display text-2xl font-extrabold text-[#1D222B]">
                          {resetTarget.username}
                        </h3>
                        {resetTarget.isVerifiedOwner && <VerifiedBadge size="sm" />}
                      </div>
                      <p className="font-mono mt-0.5 text-[11px] text-[#5C6470]">
                        UID: {resetTarget.ownerId} · Created {formatDateTime(resetTarget.createdAtMs)}
                      </p>
                    </div>
                    {targetIsOwner && (
                      <span className="rounded-lg bg-[#EFF6FF] px-2.5 py-1 text-xs font-bold text-[#1D4ED8]">
                        Verified Owner (Badge &amp; Admin Access Preserved)
                      </span>
                    )}
                  </div>

                  <dl className="grid grid-cols-2 gap-3 border-y border-[#E5E0D5] py-3.5 text-xs sm:grid-cols-3">
                    <div>
                      <dt className="text-[#5C6470]">Balance</dt>
                      <dd className="font-mono mt-0.5 font-bold tabular-nums text-[#1D222B]">
                        {formatMoney(resetTarget.balance)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#5C6470]">Lifetime Earnings</dt>
                      <dd className="font-mono mt-0.5 font-bold tabular-nums text-[#8F5E06]">
                        {formatMoney(resetTarget.lifetimeEarnings)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#5C6470]">Total Clicks</dt>
                      <dd className="font-mono mt-0.5 font-bold tabular-nums text-[#1D222B]">
                        {formatWhole(resetTarget.totalClicks)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#5C6470]">Rebirths</dt>
                      <dd className="font-mono mt-0.5 font-bold tabular-nums text-[#1D222B]">
                        {resetTarget.rebirthCount}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#5C6470]">Upgrade Levels</dt>
                      <dd className="font-mono mt-0.5 font-bold tabular-nums text-[#1D222B]">
                        {targetUpgradeCount}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#5C6470]">Regular Coins</dt>
                      <dd className="font-mono mt-0.5 font-bold tabular-nums text-[#1D222B]">
                        {targetRegularCoinsCount} purchased
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#5C6470]">Achievements</dt>
                      <dd className="font-mono mt-0.5 font-bold tabular-nums text-[#1D222B]">
                        {resetTarget.claimedAchievementIds.length} claimed
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#5C6470]">Daily Streak</dt>
                      <dd className="font-mono mt-0.5 font-bold tabular-nums text-[#1D222B]">
                        {resetTarget.loginStreak} day(s)
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#5C6470]">Preserved Purchases</dt>
                      <dd className="mt-0.5 font-bold text-[#047857]">
                        {(resetTarget.hasDoubleMoney ? 1 : 0) + targetPremiumCoins.length} kept
                      </dd>
                    </div>
                  </dl>

                  <div className="grid gap-3 text-xs sm:grid-cols-2">
                    <div className="rounded-xl border border-red-200 bg-white p-3">
                      <p className="font-bold text-red-700">Will Reset to Starting State</p>
                      <p className="mt-1 leading-relaxed text-[#5C6470]">
                        Balance, lifetime &amp; run earnings, total clicks, all click/MPS upgrades, regular coins &amp; equipped coin, rebirths, achievements, daily streak, and leaderboard rank.
                      </p>
                    </div>
                    <div className="rounded-xl border border-[#BBF7D0] bg-white p-3">
                      <p className="font-bold text-[#047857]">Will Be Preserved</p>
                      <p className="mt-1 leading-relaxed text-[#5C6470]">
                        Account, username, email &amp; login credentials, creation date, security settings, verified owner badge &amp; Admin Panel permissions, payment records, and verified purchases.
                      </p>
                    </div>
                  </div>

                  {!resetStepConfirm ? (
                    <button
                      type="button"
                      onClick={() => setResetStepConfirm(true)}
                      className="w-full rounded-xl bg-red-600 px-4 py-3 text-sm font-bold text-white transition hover:bg-red-700"
                    >
                      Restart Progress for {resetTarget.username}…
                    </button>
                  ) : (
                    <div className="space-y-3 rounded-2xl border border-red-300 bg-red-50 p-4">
                      <div className="flex items-start gap-2 text-xs text-red-900">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                        <div>
                          <p className="font-bold">
                            Warning: Reset all progress for <span className="underline">{resetTarget.username}</span>?
                          </p>
                          <p className="mt-0.5 leading-relaxed text-red-800">
                            This action immediately returns {resetTarget.username} to starting progress and cannot easily be undone. All actions are recorded in Admin Activity Logs.
                          </p>
                        </div>
                      </div>

                      <label className="flex cursor-pointer items-start gap-2 text-xs font-medium text-red-900">
                        <input
                          type="checkbox"
                          checked={resetAckChecked}
                          onChange={(e) => setResetAckChecked(e.target.checked)}
                          className="mt-0.5 h-4 w-4 rounded border-red-300 accent-red-600"
                        />
                        <span>
                          I confirm that I want to permanently reset all gameplay progress for{' '}
                          <strong>{resetTarget.username}</strong> while preserving their account and verified purchases.
                        </span>
                      </label>

                      <div>
                        <label
                          htmlFor="reset-confirm-phrase"
                          className="text-xs font-bold text-red-900"
                        >
                          Type <span className="font-mono">RESET</span> to confirm
                        </label>
                        <input
                          id="reset-confirm-phrase"
                          type="text"
                          value={resetConfirmText}
                          onChange={(e) => setResetConfirmText(e.target.value)}
                          placeholder="RESET"
                          autoComplete="off"
                          className="font-mono mt-1.5 w-full rounded-xl border border-red-300 bg-white px-3.5 py-2 text-sm font-bold text-[#1D222B] outline-none focus:border-red-600"
                        />
                      </div>

                      <div className="flex flex-col gap-2 sm:flex-row">
                        <button
                          type="button"
                          disabled={resetBusy}
                          onClick={() => {
                            setResetStepConfirm(false);
                            setResetAckChecked(false);
                            setResetConfirmText('');
                          }}
                          className="flex-1 rounded-xl border border-red-200 bg-white px-4 py-2.5 text-xs font-bold text-[#1D222B] disabled:opacity-50"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={!canExecuteReset}
                          onClick={() => void handleConfirmResetPlayer()}
                          className="flex-1 rounded-xl bg-red-600 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {resetBusy ? 'Resetting Progress…' : 'Confirm Full Progress Reset'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* Reset History Card */}
            <section className="rounded-3xl border border-[#E5E0D5] bg-white p-6 shadow-xs">
              <h2 className="font-display text-xl font-bold text-[#1D222B]">
                Reset History ({resetHistoryLogs.length})
              </h2>
              <p className="mt-0.5 text-xs text-[#5C6470]">
                Immutable audit entries recording admin, target player, timestamp, status, and reset categories.
              </p>

              <div className="mt-4 max-h-[560px] space-y-3 overflow-y-auto pr-1">
                {resetHistoryLogs.length === 0 ? (
                  <p className="rounded-2xl bg-[#FAF8F2] px-4 py-8 text-center text-xs font-medium text-[#5C6470]">
                    No player progress resets have been performed yet.
                  </p>
                ) : (
                  resetHistoryLogs.map((log) => (
                    <div
                      key={log.id}
                      className="rounded-2xl border border-[#EFECE5] bg-[#FAF8F2] p-4 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 font-bold text-[#1D222B]">
                          <RotateCcw className="h-3.5 w-3.5 text-red-600" />
                          <span>{log.targetUsername}</span>
                        </div>
                        <span className="rounded-md bg-[#ECFDF5] px-2 py-0.5 text-[11px] font-bold text-[#047857]">
                          Succeeded
                        </span>
                      </div>
                      <p className="mt-1 text-[#5C6470]">
                        By <span className="font-semibold text-[#1D222B]">{log.adminUsername}</span> ·{' '}
                        {formatDateTime(log.createdAtMs)}
                      </p>
                      <p className="mt-1.5 leading-relaxed text-[#1D222B]">{log.summary}</p>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        );
      })()}

      {/* ---------------- PLAYERS ---------------- */}
      {tab === 'players' && (
        <div className="mt-6 space-y-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative w-full max-w-md">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8B919C]" />
              <input
                type="text"
                value={playerQuery}
                onChange={(e) => setPlayerQuery(e.target.value)}
                placeholder="Search players by username or UID…"
                className="w-full rounded-xl border border-[#D9D3C7] bg-white py-2.5 pl-10 pr-4 text-sm text-[#1D222B] outline-none focus:border-[#D99B1E]"
              />
            </div>
            <p className="text-xs font-semibold text-[#5C6470]">
              Showing {filteredPlayers.length} of {players.length} players
            </p>
          </div>

          <div className="grid gap-6 lg:grid-cols-[1.35fr_0.9fr]">
            <div className="overflow-hidden rounded-3xl border border-[#E5E0D5] bg-white shadow-xs">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[520px] text-left text-xs">
                  <thead className="border-b border-[#E5E0D5] bg-[#FAF8F2] text-[#5C6470]">
                    <tr>
                      <th className="px-4 py-3 font-bold">Username</th>
                      <th className="px-4 py-3 text-right font-bold">Rebirths</th>
                      <th className="px-4 py-3 text-right font-bold">Coins</th>
                      <th className="px-4 py-3 text-right font-bold">Lifetime</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFECE5]">
                    {filteredPlayers.map((p) => (
                      <tr
                        key={p.ownerId}
                        onClick={() => setSelectedPlayer(p)}
                        className={`cursor-pointer transition hover:bg-[#FFFBF0] ${
                          selectedPlayer?.ownerId === p.ownerId ? 'bg-[#FFF6E0]' : ''
                        }`}
                      >
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-1.5 font-bold text-[#1D222B]">
                            <span>{p.username}</span>
                            {p.isVerifiedOwner && <VerifiedBadge size="xs" />}
                          </div>
                        </td>
                        <td className="font-mono px-4 py-3 text-right tabular-nums">
                          {p.rebirthCount}
                        </td>
                        <td className="font-mono px-4 py-3 text-right tabular-nums">
                          {p.ownedCoinIds.length}
                        </td>
                        <td className="font-mono px-4 py-3 text-right font-bold tabular-nums text-[#8F5E06]">
                          {formatMoney(p.lifetimeEarnings)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <aside className="rounded-3xl border border-[#E5E0D5] bg-white p-6 shadow-xs">
              {selectedPlayer ? (
                <div className="space-y-4">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <h3 className="font-display text-2xl font-extrabold text-[#1D222B]">
                        {selectedPlayer.username}
                      </h3>
                      {selectedPlayer.isVerifiedOwner && <VerifiedBadge size="sm" />}
                    </div>
                    <p className="font-mono mt-0.5 text-[11px] text-[#5C6470]">
                      UID: {selectedPlayer.ownerId}
                    </p>
                  </div>

                  <dl className="grid grid-cols-2 gap-3 border-y border-[#EFECE5] py-4 text-xs">
                    <div>
                      <dt className="text-[#5C6470]">Lifetime Earnings</dt>
                      <dd className="font-mono mt-0.5 font-bold tabular-nums text-[#8F5E06]">
                        {formatMoney(selectedPlayer.lifetimeEarnings)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#5C6470]">Balance</dt>
                      <dd className="font-mono mt-0.5 font-bold tabular-nums text-[#1D222B]">
                        {formatMoney(selectedPlayer.balance)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#5C6470]">Rebirths</dt>
                      <dd className="font-mono mt-0.5 font-bold tabular-nums">
                        {selectedPlayer.rebirthCount}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#5C6470]">Total Clicks</dt>
                      <dd className="font-mono mt-0.5 font-bold tabular-nums">
                        {formatWhole(selectedPlayer.totalClicks)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#5C6470]">Created</dt>
                      <dd className="mt-0.5 font-semibold text-[#1D222B]">
                        {formatDateTime(selectedPlayer.createdAtMs)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#5C6470]">x2 Money Pass</dt>
                      <dd className="mt-0.5 font-semibold text-[#1D222B]">
                        {selectedPlayer.hasDoubleMoney ? 'Owned' : 'No'}
                      </dd>
                    </div>
                  </dl>

                  <div>
                    <p className="text-xs font-bold text-[#1D222B]">
                      Owned Coins ({selectedPlayer.ownedCoinIds.length})
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-[#5C6470]">
                      {selectedPlayer.ownedCoinIds
                        .map((id) => COINS.find((c) => c.id === id)?.name || id)
                        .join(', ')}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        setGiveUsername(selectedPlayer.username);
                        setTab('give');
                      }}
                      className="flex-1 rounded-xl bg-[#D99B1E] px-3 py-2 text-xs font-bold text-white"
                    >
                      Give Item
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setResetSearchInput(selectedPlayer.username);
                        setResetTarget(selectedPlayer);
                        setResetNotFound(null);
                        setResetSuccessMsg(null);
                        setResetStepConfirm(false);
                        setResetAckChecked(false);
                        setResetConfirmText('');
                        setTab('reset');
                      }}
                      className="flex-1 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-bold text-red-700"
                    >
                      Restart
                    </button>
                    {!selectedPlayer.isVerifiedOwner && (
                      <button
                        type="button"
                        onClick={() => {
                          setBanUsername(selectedPlayer.username);
                          setTab('bans');
                        }}
                        className="flex-1 rounded-xl bg-red-600 px-3 py-2 text-xs font-bold text-white"
                      >
                        Ban
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <p className="py-12 text-center text-sm text-[#5C6470]">
                  Select any player from the table to inspect their profile and entitlements.
                </p>
              )}
            </aside>
          </div>
        </div>
      )}

      {/* ---------------- ANNOUNCEMENTS ---------------- */}
      {tab === 'announcements' && (
        <div className="mt-6 grid gap-6 lg:grid-cols-[0.9fr_1.2fr]">
          <form
            onSubmit={handlePublishAnnouncement}
            className="rounded-3xl border border-[#E5E0D5] bg-white p-6 shadow-xs"
          >
            <h2 className="font-display text-xl font-bold text-[#1D222B]">
              Publish Announcement
            </h2>
            <div className="mt-4 space-y-4">
              <div>
                <label className="text-xs font-bold text-[#1D222B]">Category</label>
                <select
                  value={annCategory}
                  onChange={(e) => setAnnCategory(e.target.value as AnnouncementRecord['category'])}
                  className="mt-1.5 w-full rounded-xl border border-[#D9D3C7] bg-[#FAF8F2] px-3.5 py-2.5 text-sm font-medium text-[#1D222B]"
                >
                  <option value="update">Game Update</option>
                  <option value="event">Special Event</option>
                  <option value="maintenance">Maintenance Notice</option>
                  <option value="notice">General Notice</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-bold text-[#1D222B]">Title</label>
                <input
                  type="text"
                  maxLength={80}
                  value={annTitle}
                  onChange={(e) => setAnnTitle(e.target.value)}
                  placeholder="Short headline"
                  className="mt-1.5 w-full rounded-xl border border-[#D9D3C7] bg-[#FAF8F2] px-3.5 py-2.5 text-sm text-[#1D222B]"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-[#1D222B]">Message</label>
                <textarea
                  rows={4}
                  maxLength={400}
                  value={annMessage}
                  onChange={(e) => setAnnMessage(e.target.value)}
                  placeholder="Announcement text shown at the top of the app…"
                  className="mt-1.5 w-full resize-none rounded-xl border border-[#D9D3C7] bg-[#FAF8F2] px-3.5 py-2.5 text-sm text-[#1D222B]"
                />
              </div>
              <button
                type="submit"
                disabled={annBusy || !annTitle.trim() || !annMessage.trim()}
                className="w-full rounded-xl bg-[#1D222B] px-4 py-3 text-sm font-bold text-white transition hover:bg-[#323A48] disabled:opacity-50"
              >
                {annBusy ? 'Publishing…' : 'Publish Announcement'}
              </button>
            </div>
          </form>

          <section className="rounded-3xl border border-[#E5E0D5] bg-white p-6 shadow-xs">
            <h2 className="font-display text-xl font-bold text-[#1D222B]">
              Manage Announcements ({announcements.length})
            </h2>
            <div className="mt-4 space-y-3">
              {announcements.length === 0 ? (
                <p className="py-6 text-center text-xs text-[#5C6470]">
                  No announcements published yet.
                </p>
              ) : (
                announcements.map((a) => (
                  <div
                    key={a.id}
                    className="rounded-2xl border border-[#EFECE5] bg-[#FAF8F2] p-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <span className="text-[11px] font-bold uppercase tracking-wider text-[#8F5E06]">
                          {a.category} · {a.isActive ? 'Visible' : 'Hidden'}
                        </span>
                        <h3 className="mt-0.5 text-sm font-bold text-[#1D222B]">{a.title}</h3>
                        <p className="mt-1 text-xs text-[#5C6470]">{a.message}</p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleAnnouncementAction(a, 'toggle')}
                          className="rounded-lg border border-[#E5E0D5] bg-white px-2.5 py-1 text-xs font-semibold text-[#1D222B]"
                        >
                          {a.isActive ? 'Hide' : 'Show'}
                        </button>
                        {deleteAnnConfirmId === a.id ? (
                          <button
                            type="button"
                            onClick={() => void handleAnnouncementAction(a, 'delete')}
                            className="rounded-lg bg-red-600 px-2.5 py-1 text-xs font-semibold text-white"
                          >
                            Confirm Delete
                          </button>
                        ) : (
                          <button
                            type="button"
                            aria-label="Delete announcement"
                            onClick={() => setDeleteAnnConfirmId(a.id)}
                            className="rounded-lg border border-red-200 bg-white p-1.5 text-red-600 hover:bg-red-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      )}

      {/* ---------------- GAME MANAGEMENT ---------------- */}
      {tab === 'config' && (
        <div className="mt-6 max-w-3xl rounded-3xl border border-[#E5E0D5] bg-white p-6 shadow-xs sm:p-8">
          <h2 className="font-display text-xl font-bold text-[#1D222B]">
            Live Game Controls & Events
          </h2>
          <p className="mt-1 text-xs text-[#5C6470]">
            Changes sync globally to all players. Maintenance mode locks non-owner accounts out gracefully.
          </p>

          <div className="mt-6 divide-y divide-[#EFECE5]">
            {[
              {
                key: 'maintenanceMode' as const,
                title: 'Maintenance Mode',
                desc: 'Temporarily pause gameplay for regular players while keeping owner access active.',
              },
              {
                key: 'shopEnabled' as const,
                title: 'Premium Shop Enabled',
                desc: 'Show or temporarily close the Premium Shop page.',
              },
              {
                key: 'leaderboardEnabled' as const,
                title: 'Global Leaderboard Enabled',
                desc: 'Allow players to view the global Top 100 leaderboard.',
              },
              {
                key: 'dailyRewardsEnabled' as const,
                title: 'Daily Rewards Enabled',
                desc: 'Allow players to claim daily streak login rewards.',
              },
              {
                key: 'eventActive' as const,
                title: 'Special Event Active',
                desc: 'Apply the event earnings multiplier across all clicking and passive MPS.',
              },
            ].map((row) => (
              <div key={row.key} className="flex items-center justify-between gap-4 py-4">
                <div>
                  <p className="text-sm font-bold text-[#1D222B]">{row.title}</p>
                  <p className="mt-0.5 text-xs text-[#5C6470]">{row.desc}</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={draftConfig[row.key]}
                  onClick={() =>
                    setDraftConfig((prev) => ({ ...prev, [row.key]: !prev[row.key] }))
                  }
                  className={`relative h-7 w-12 shrink-0 rounded-full transition ${
                    draftConfig[row.key] ? 'bg-[#D99B1E]' : 'bg-[#D9D3C7]'
                  }`}
                >
                  <span
                    className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow-xs transition-all ${
                      draftConfig[row.key] ? 'left-6' : 'left-1'
                    }`}
                  />
                </button>
              </div>
            ))}
          </div>

          <div className="mt-5 grid gap-4 border-t border-[#EFECE5] pt-5 sm:grid-cols-3">
            <div>
              <label className="text-xs font-bold text-[#1D222B]">Event Name</label>
              <input
                type="text"
                maxLength={60}
                value={draftConfig.eventName}
                onChange={(e) =>
                  setDraftConfig((prev) => ({ ...prev, eventName: e.target.value }))
                }
                className="mt-1.5 w-full rounded-xl border border-[#D9D3C7] bg-[#FAF8F2] px-3 py-2 text-sm text-[#1D222B]"
              />
            </div>
            <div>
              <label className="text-xs font-bold text-[#1D222B]">Event Multiplier (1–10×)</label>
              <input
                type="number"
                min="1"
                max="10"
                step="0.5"
                value={draftConfig.eventMultiplier}
                onChange={(e) =>
                  setDraftConfig((prev) => ({
                    ...prev,
                    eventMultiplier: Math.max(1, Math.min(10, Number(e.target.value) || 1)),
                  }))
                }
                className="font-mono mt-1.5 w-full rounded-xl border border-[#D9D3C7] bg-[#FAF8F2] px-3 py-2 text-sm font-bold text-[#1D222B]"
              />
            </div>
            <div>
              <label className="text-xs font-bold text-[#1D222B]">Daily Reward Mult (0.5–10×)</label>
              <input
                type="number"
                min="0.5"
                max="10"
                step="0.5"
                value={draftConfig.dailyRewardMultiplier}
                onChange={(e) =>
                  setDraftConfig((prev) => ({
                    ...prev,
                    dailyRewardMultiplier: Math.max(0.5, Math.min(10, Number(e.target.value) || 1)),
                  }))
                }
                className="font-mono mt-1.5 w-full rounded-xl border border-[#D9D3C7] bg-[#FAF8F2] px-3 py-2 text-sm font-bold text-[#1D222B]"
              />
            </div>
          </div>

          <button
            type="button"
            disabled={configBusy}
            onClick={() => void handleSaveConfig()}
            className="mt-6 inline-flex items-center gap-2 rounded-xl bg-[#1D222B] px-6 py-3 text-sm font-bold text-white transition hover:bg-[#323A48] disabled:opacity-60"
          >
            <Check className="h-4 w-4" />
            <span>{configBusy ? 'Saving…' : 'Save Live Settings'}</span>
          </button>
        </div>
      )}

      {/* ---------------- ACTIVITY LOGS ---------------- */}
      {tab === 'logs' && (
        <div className="mt-6 rounded-3xl border border-[#E5E0D5] bg-white p-6 shadow-xs">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-display text-xl font-bold text-[#1D222B]">
                Immutable Admin Activity Logs
              </h2>
              <p className="text-xs text-[#5C6470]">
                Ordinary players cannot read, edit, or delete these records.
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(['all', 'give', 'ban', 'unban', 'reset', 'announcement', 'config'] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setLogFilter(cat)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-bold capitalize ${
                    logFilter === cat
                      ? 'bg-[#1D222B] text-white'
                      : 'bg-[#EFECE5] text-[#5C6470]'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-5 max-h-[560px] space-y-2.5 overflow-y-auto pr-1">
            {visibleLogs.length === 0 ? (
              <p className="py-8 text-center text-xs text-[#5C6470]">
                No admin log entries match this filter.
              </p>
            ) : (
              visibleLogs.map((log) => (
                <div
                  key={log.id}
                  className="flex flex-col justify-between gap-2 rounded-2xl border border-[#EFECE5] bg-[#FAF8F2] p-4 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="rounded-md bg-white px-2 py-0.5 font-bold uppercase text-[#8F5E06] ring-1 ring-inset ring-[#E5E0D5]">
                        {log.category}
                      </span>
                      <span className="font-bold text-[#1D222B]">{log.action}</span>
                      <span className="text-[#5C6470]">by {log.adminUsername}</span>
                      {log.targetUsername && (
                        <span className="text-[#5C6470]">→ {log.targetUsername}</span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-[#1D222B]">{log.summary}</p>
                  </div>
                  <span className="shrink-0 text-[11px] font-medium text-[#5C6470]">
                    {formatDateTime(log.createdAtMs)}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
