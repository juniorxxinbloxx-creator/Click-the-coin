import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, RefreshCw, Trophy, Zap, Coins } from 'lucide-react';
import { formatMoney } from '../game/format';
import type { LeaderboardEntry } from '../game/types';
import { VerifiedBadge } from './VerifiedBadge';

const PAGE_SIZE = 25;

export type LeaderboardCategory = 'maxLifetimeEarnings' | 'moneyPerSecond' | 'rebirthCount';

interface LeaderboardViewProps {
  entries: LeaderboardEntry[];
  playerRank: number | null;
  playerEntry: LeaderboardEntry | null;
  totalPlayers: number;
  currentUid: string | null;
  loading: boolean;
  error: string | null;
  category: LeaderboardCategory;
  lastUpdatedMs: number | null;
  onCategoryChange: (cat: LeaderboardCategory) => void;
  onRefresh: () => void;
}

function getRankBadgeClass(rank: number): string {
  if (rank === 1) {
    return 'bg-amber-400/20 text-amber-200 ring-1 ring-inset ring-amber-400/60';
  }
  if (rank === 2) {
    return 'bg-slate-200/20 text-slate-100 ring-1 ring-inset ring-slate-300/50';
  }
  if (rank === 3) {
    return 'bg-orange-400/20 text-orange-200 ring-1 ring-inset ring-orange-400/50';
  }
  return 'bg-[#17224E] text-[#CBD5F5]';
}

export function LeaderboardView({
  entries,
  playerRank,
  playerEntry,
  totalPlayers,
  currentUid,
  loading,
  error,
  category,
  lastUpdatedMs,
  onCategoryChange,
  onRefresh,
}: LeaderboardViewProps) {
  const [page, setPage] = useState(1);
  const [timeAgo, setTimeAgo] = useState<string>('');

  const totalPages = Math.max(1, Math.ceil(entries.length / PAGE_SIZE));

  useEffect(() => {
    if (page > totalPages) {
      setPage(totalPages);
    }
  }, [page, totalPages]);

  useEffect(() => {
    if (!lastUpdatedMs) {
      setTimeAgo('');
      return;
    }
    const update = () => {
      const diffSec = Math.max(0, Math.floor((Date.now() - lastUpdatedMs) / 1000));
      if (diffSec < 5) {
        setTimeAgo('just now');
      } else if (diffSec < 60) {
        setTimeAgo(`${diffSec}s ago`);
      } else {
        const min = Math.floor(diffSec / 60);
        setTimeAgo(`${min}m ago`);
      }
    };
    update();
    const timer = window.setInterval(update, 2000);
    return () => window.clearInterval(timer);
  }, [lastUpdatedMs]);

  const startIndex = (page - 1) * PAGE_SIZE;
  const visibleEntries = entries.slice(startIndex, startIndex + PAGE_SIZE);

  const categoryTitles = {
    maxLifetimeEarnings: {
      title: 'Most Money (Net Worth)',
      description: 'Top 100 players ranked by highest net worth accumulated (historical peak earnings).',
      metricLabel: 'Net Worth',
      formatVal: (e: LeaderboardEntry) => formatMoney(e.maxLifetimeEarnings || e.lifetimeEarnings),
    },
    moneyPerSecond: {
      title: 'Money Per Second',
      description: 'Top 100 players ranked by current validated money-per-second (MPS) production rate.',
      metricLabel: 'Money / Sec',
      formatVal: (e: LeaderboardEntry) => `${formatMoney(e.moneyPerSecond || 0)}/s`,
    },
    rebirthCount: {
      title: 'Most Rebirths',
      description: 'Top 100 players ranked by total validated rebirths completed.',
      metricLabel: 'Rebirths',
      formatVal: (e: LeaderboardEntry) => String(e.rebirthCount || 0),
    },
  };

  const activeMeta = categoryTitles[category];

  return (
    <div className="mx-auto max-w-6xl space-y-5 px-3 pb-24 pt-5 sm:space-y-6 sm:px-6 md:pb-12 md:pt-7">
      {/* Header & Refresh action */}
      <div className="flex flex-col gap-3.5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
            Global Leaderboard
          </h1>
          <p className="mt-1 text-sm font-medium text-[#B8C4E8] sm:text-base">
            {activeMeta.description}
            <span className="mx-2 text-[#5B6FA8]" aria-hidden="true">·</span>
            <span className="font-semibold text-white">
              {totalPlayers} ranked {totalPlayers === 1 ? 'player' : 'players'}
            </span>
          </p>
        </div>

        <div className="flex flex-col sm:items-end gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex w-full shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-[#2D3B73] bg-[#0D1433]/92 px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:border-amber-400/60 hover:bg-[#141D46] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400 disabled:opacity-60 sm:w-auto"
          >
            <RefreshCw className={`h-4 w-4 text-amber-300 ${loading ? 'animate-spin' : ''}`} />
            {loading ? 'Refreshing...' : 'Refresh'}
          </button>
          <div className="flex items-center gap-1.5 text-xs text-[#B8C4E8]">
            <span className="inline-block h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
            <span className="font-medium">Auto-updates every 30s</span>
            {lastUpdatedMs && (
              <>
                <span className="text-[#5B6FA8]">·</span>
                <span>
                  Updated {timeAgo || 'just now'} ({new Date(lastUpdatedMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })})
                </span>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Selectable Category Tabs */}
      <div className="flex flex-wrap gap-2.5 rounded-2xl border border-[#2D3B73] bg-[#0A102B]/90 p-1.5">
        <button
          type="button"
          onClick={() => {
            onCategoryChange('maxLifetimeEarnings');
            setPage(1);
          }}
          className={`flex-1 min-w-[140px] rounded-xl px-4 py-3 text-sm font-extrabold transition flex items-center justify-center gap-2 ${
            category === 'maxLifetimeEarnings'
              ? 'bg-gradient-to-r from-amber-400 to-yellow-300 text-[#070B1E] shadow-sm'
              : 'bg-[#121A40] text-[#CBD5F5] hover:bg-[#1A2658] hover:text-white'
          }`}
        >
          <Coins className="h-4 w-4" />
          Most Money
        </button>
        <button
          type="button"
          onClick={() => {
            onCategoryChange('moneyPerSecond');
            setPage(1);
          }}
          className={`flex-1 min-w-[140px] rounded-xl px-4 py-3 text-sm font-extrabold transition flex items-center justify-center gap-2 ${
            category === 'moneyPerSecond'
              ? 'bg-gradient-to-r from-amber-400 to-yellow-300 text-[#070B1E] shadow-sm'
              : 'bg-[#121A40] text-[#CBD5F5] hover:bg-[#1A2658] hover:text-white'
          }`}
        >
          <Zap className="h-4 w-4" />
          Money Per Second
        </button>
        <button
          type="button"
          onClick={() => {
            onCategoryChange('rebirthCount');
            setPage(1);
          }}
          className={`flex-1 min-w-[140px] rounded-xl px-4 py-3 text-sm font-extrabold transition flex items-center justify-center gap-2 ${
            category === 'rebirthCount'
              ? 'bg-gradient-to-r from-amber-400 to-yellow-300 text-[#070B1E] shadow-sm'
              : 'bg-[#121A40] text-[#CBD5F5] hover:bg-[#1A2658] hover:text-white'
          }`}
        >
          <Trophy className="h-4 w-4" />
          Most Rebirths
        </button>
      </div>

      {/* Player global position summary card */}
      <section className="rounded-3xl border border-amber-400/35 bg-gradient-to-r from-[#131C46]/95 via-[#181B4A]/95 to-[#12193E]/95 p-5 shadow-lg sm:p-6">
        {playerEntry ? (
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div className="flex min-w-0 items-center gap-4">
              <div
                className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl font-mono text-xl font-extrabold tabular-nums sm:h-16 sm:w-16 sm:text-2xl ${
                  playerRank !== null ? getRankBadgeClass(playerRank) : 'bg-[#17224E] text-[#CBD5F5]'
                }`}
              >
                #{playerRank ?? '—'}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold uppercase tracking-wider text-amber-300">
                  Your Global Position ({activeMeta.title})
                </p>
                <p className="font-display mt-0.5 flex flex-wrap items-center gap-1.5 text-xl font-extrabold text-white sm:text-2xl">
                  <span className="break-words">{playerEntry.username}</span>
                  {playerEntry.isVerifiedOwner && <VerifiedBadge size="md" />}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-6 border-t border-[#2A3770] pt-4 md:flex md:items-center md:gap-10 md:border-t-0 md:pt-0">
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-[#9FB0DC]">
                  Rebirths
                </p>
                <p className="font-mono mt-0.5 text-xl font-extrabold tabular-nums text-white sm:text-2xl">
                  {playerEntry.rebirthCount}
                </p>
              </div>
              <div className="text-right">
                <p className="text-xs font-bold uppercase tracking-wide text-[#9FB0DC]">
                  {activeMeta.metricLabel}
                </p>
                <p className="font-mono mt-0.5 text-xl font-extrabold tabular-nums text-amber-300 sm:text-2xl">
                  {activeMeta.formatVal(playerEntry)}
                </p>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-display text-lg font-bold text-white">
                Your score is syncing to the rankings
              </p>
              <p className="mt-1 text-sm font-medium text-[#B8C4E8]">
                Keep clicking or press Refresh to view your global position.
              </p>
            </div>
          </div>
        )}
      </section>

      {/* Rankings Table */}
      <section className="rounded-3xl border border-[#2D3B73] bg-[#0D1433]/92 shadow-lg">
        {error && entries.length === 0 ? (
          <div className="px-6 py-10 text-center">
            <p className="text-base font-bold text-white">
              Could not load leaderboard
            </p>
            <p className="mt-1.5 text-sm font-medium text-[#B8C4E8]">{error}</p>
            <button
              type="button"
              onClick={onRefresh}
              className="mt-4 rounded-xl bg-amber-400 px-5 py-2.5 text-sm font-bold text-[#070B1E] transition hover:bg-amber-300"
            >
              Try Again
            </button>
          </div>
        ) : loading && entries.length === 0 ? (
          <div className="px-6 py-12 text-center text-base font-medium text-[#B8C4E8]">
            Loading global rankings...
          </div>
        ) : entries.length === 0 ? (
          <div className="px-6 py-10 text-center">
            <Trophy className="mx-auto h-11 w-11 text-amber-400" />
            <h2 className="font-display mt-3 text-xl font-extrabold text-white">
              No ranked players yet
            </h2>
            <p className="mt-1.5 text-sm font-medium text-[#B8C4E8]">
              Registered player accounts appear here once their progress is synced.
            </p>
          </div>
        ) : (
          <div>
            {error && entries.length > 0 && (
              <div className="flex items-center justify-between border-b border-rose-400/35 bg-rose-950/45 px-5 py-2.5 text-xs text-rose-200 sm:text-sm">
                <span className="font-medium">
                  Update indicator: Automatic refresh encountered a temporary issue ({error}). Previous rankings preserved.
                </span>
                <button
                  type="button"
                  onClick={onRefresh}
                  className="rounded-lg bg-rose-500 px-3 py-1 text-xs font-bold text-white hover:bg-rose-400"
                >
                  Retry
                </button>
              </div>
            )}
            {/* Mobile compact table */}
            <div className="md:hidden">
              <div className="grid grid-cols-[minmax(0,1.65fr)_auto_minmax(0,0.95fr)] items-center gap-3 rounded-t-3xl border-b border-[#233063] bg-[#0A102B] px-4 py-3.5 text-xs font-bold uppercase tracking-wider text-[#9FB0DC]">
                <div>Name</div>
                <div className="min-w-[4.25rem] text-center">Rebirths</div>
                <div className="text-right">{activeMeta.metricLabel}</div>
              </div>
              <div className="divide-y divide-[#1D2854]">
                {visibleEntries.map((entry, idx) => {
                  const rank = startIndex + idx + 1;
                  const isTop = rank === 1;
                  const isSelf = currentUid !== null && entry.userId === currentUid;
                  const isLast = idx === visibleEntries.length - 1 && totalPages === 1;

                  return (
                    <div
                      key={entry.userId}
                      className={`grid grid-cols-[minmax(0,1.65fr)_auto_minmax(0,0.95fr)] items-center gap-3 px-4 py-4 transition ${
                        isTop
                          ? 'border-l-4 border-l-amber-400 bg-amber-400/10'
                          : isSelf
                            ? 'border-l-4 border-l-sky-400 bg-sky-500/10'
                            : 'bg-transparent'
                      } ${isLast ? 'rounded-b-3xl' : ''}`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`shrink-0 rounded-md px-1.5 py-0.5 font-mono text-[11px] font-extrabold tabular-nums ${getRankBadgeClass(
                              rank
                            )}`}
                          >
                            #{rank}
                          </span>
                          {isSelf && (
                            <span className="shrink-0 text-[11px] font-bold text-sky-300">
                              You
                            </span>
                          )}
                        </div>
                        <div className="mt-1 flex min-w-0 items-center gap-1.5">
                          <span className="font-display truncate text-sm font-extrabold text-white sm:text-base">
                            {entry.username}
                          </span>
                          {entry.isVerifiedOwner && <VerifiedBadge size="sm" />}
                        </div>
                      </div>

                      <div className="min-w-[4.25rem] text-center font-mono text-base font-extrabold tabular-nums text-[#E2E8F8]">
                        {entry.rebirthCount}
                      </div>

                      <div
                        className={`break-words text-right font-mono text-sm font-extrabold tabular-nums sm:text-base ${
                          isTop ? 'text-amber-300' : 'text-white'
                        }`}
                      >
                        {activeMeta.formatVal(entry)}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Tablet & desktop evenly spaced table */}
            <div className="hidden md:block">
              <table className="w-full table-fixed border-collapse text-left">
                <thead>
                  <tr className="border-b border-[#233063] bg-[#0A102B] text-xs font-bold uppercase tracking-widest text-[#9FB0DC] sm:text-sm">
                    <th className="w-[50%] rounded-tl-3xl px-7 py-4">Name</th>
                    <th className="w-[22%] px-5 py-4 text-center">Rebirths</th>
                    <th className="w-[28%] rounded-tr-3xl px-7 py-4 text-right">{activeMeta.metricLabel}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1D2854]">
                  {visibleEntries.map((entry, idx) => {
                    const rank = startIndex + idx + 1;
                    const isTop = rank === 1;
                    const isSelf = currentUid !== null && entry.userId === currentUid;
                    const isLast = idx === visibleEntries.length - 1 && totalPages === 1;

                    return (
                      <tr
                        key={entry.userId}
                        className={`transition ${
                          isTop
                            ? 'bg-gradient-to-r from-amber-400/15 via-amber-400/8 to-transparent hover:from-amber-400/20'
                            : isSelf
                              ? 'bg-sky-500/12 hover:bg-sky-500/18'
                              : 'hover:bg-white/[0.04]'
                        }`}
                      >
                        <td
                          className={`px-7 py-4 ${
                            isTop
                              ? 'border-l-4 border-l-amber-400'
                              : isSelf
                                ? 'border-l-4 border-l-sky-400'
                                : ''
                          } ${isLast ? 'rounded-bl-3xl' : ''}`}
                        >
                          <div className="flex min-w-0 items-center gap-4">
                            <span
                              className={`inline-flex h-10 min-w-[3.25rem] shrink-0 items-center justify-center rounded-xl px-2.5 font-mono text-sm font-extrabold tabular-nums ${getRankBadgeClass(
                                rank
                              )}`}
                            >
                              #{rank}
                            </span>
                            <div className="flex min-w-0 items-center gap-2">
                              <span
                                className={`font-display truncate font-extrabold text-white ${
                                  isTop ? 'text-lg lg:text-xl' : 'text-base lg:text-lg'
                                }`}
                              >
                                {entry.username}
                              </span>
                              {entry.isVerifiedOwner && <VerifiedBadge size="md" />}
                              {isSelf && (
                                <span className="shrink-0 text-xs font-bold text-sky-300">
                                  (You)
                                </span>
                              )}
                            </div>
                          </div>
                        </td>

                        <td className="px-5 py-4 text-center font-mono text-lg font-extrabold tabular-nums text-[#E2E8F8] lg:text-xl">
                          {entry.rebirthCount}
                        </td>

                        <td
                          className={`px-7 py-4 text-right font-mono font-extrabold tabular-nums ${
                            isTop
                              ? 'text-xl text-amber-300 lg:text-2xl'
                              : 'text-lg text-white lg:text-xl'
                          } ${isLast ? 'rounded-br-3xl' : ''}`}
                        >
                          <span className="break-words">{activeMeta.formatVal(entry)}</span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Pagination controls */}
            {totalPages > 1 && (
              <div className="flex flex-col items-center justify-between gap-3 rounded-b-3xl border-t border-[#233063] bg-[#0A102B] px-5 py-4 sm:flex-row sm:px-7">
                <p className="text-xs font-semibold text-[#B8C4E8] tabular-nums sm:text-sm">
                  Showing #{startIndex + 1}–#{Math.min(startIndex + PAGE_SIZE, entries.length)} of{' '}
                  {entries.length}
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    disabled={page <= 1}
                    className="inline-flex items-center gap-1 rounded-xl border border-[#2D3B73] bg-[#141D46] px-3.5 py-2 text-xs font-bold text-white transition hover:border-amber-400/50 disabled:cursor-not-allowed disabled:opacity-50 sm:text-sm"
                  >
                    <ChevronLeft className="h-4 w-4" />
                    Prev
                  </button>
                  <span className="px-2 font-mono text-xs font-bold tabular-nums text-[#E2E8F8] sm:text-sm">
                    {page} / {totalPages}
                  </span>
                  <button
                    type="button"
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    disabled={page >= totalPages}
                    className="inline-flex items-center gap-1 rounded-xl border border-[#2D3B73] bg-[#141D46] px-3.5 py-2 text-xs font-bold text-white transition hover:border-amber-400/50 disabled:cursor-not-allowed disabled:opacity-50 sm:text-sm"
                  >
                    Next
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
