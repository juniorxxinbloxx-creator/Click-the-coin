import {
  Award,
  Coins,
  Home,
  Shield,
  Sparkles,
  Trophy,
  User,
} from 'lucide-react';
import type { NavTab } from '../game/types';
import { VerifiedBadge } from './VerifiedBadge';

interface TopNavProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  signedInUser: { uid: string; username: string; isVerifiedOwner: boolean } | null;
  onAuthClick: () => void;
  hasClaimableRewards: boolean;
  isAdminOwner?: boolean;
  syncStatus?: 'idle' | 'saving' | 'saved' | 'error' | 'offline';
}

const BASE_NAV_ITEMS: { id: NavTab; label: string; shortLabel: string; icon: typeof Home }[] = [
  { id: 'home', label: 'Home', shortLabel: 'Home', icon: Home },
  { id: 'coins', label: 'Coins', shortLabel: 'Coins', icon: Coins },
  { id: 'shop', label: 'Shop', shortLabel: 'Shop', icon: Sparkles },
  { id: 'achievements', label: 'Goals', shortLabel: 'Goals', icon: Award },
  { id: 'leaderboard', label: 'Leaderboard', shortLabel: 'Ranks', icon: Trophy },
  { id: 'profile', label: 'Profile', shortLabel: 'Profile', icon: User },
];

export function TopNav({
  activeTab,
  onSelectTab,
  signedInUser,
  onAuthClick,
  hasClaimableRewards,
  isAdminOwner = false,
  syncStatus = 'idle',
}: TopNavProps) {
  const navItems = isAdminOwner
    ? [
        ...BASE_NAV_ITEMS,
        { id: 'admin' as NavTab, label: 'Admin', shortLabel: 'Admin', icon: Shield },
      ]
    : BASE_NAV_ITEMS;

  const syncLabel =
    syncStatus === 'saving'
      ? 'Saving...'
      : syncStatus === 'error'
        ? 'Save failed — retrying...'
        : syncStatus === 'offline'
          ? 'Offline — changes waiting to sync'
          : syncStatus === 'saved'
            ? 'Saved'
            : '';

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-[#2A376E]/80 bg-[#0A0F28]/90 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-2 px-4 sm:px-6 md:h-16 md:gap-5">
          {/* Zone 1: Single text brand wordmark */}
          <button
            type="button"
            onClick={() => onSelectTab('home')}
            className="font-display shrink-0 cursor-pointer whitespace-nowrap text-lg font-extrabold tracking-tight text-amber-200 transition hover:text-amber-300 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-amber-400 sm:text-xl"
          >
            Click the Coin
          </button>

          {/* Zone 2: Clean single-line text nav links (desktop) */}
          <nav
            aria-label="Primary navigation"
            className="hidden items-center gap-4 md:flex lg:gap-5"
          >
            {navItems.map((item) => {
              const active = activeTab === item.id;
              const isAdminItem = item.id === 'admin';
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  className={`relative shrink-0 cursor-pointer whitespace-nowrap py-1 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-amber-400 ${
                    active
                      ? isAdminItem
                        ? 'text-sky-300'
                        : 'text-white'
                      : isAdminItem
                        ? 'text-sky-300/75 hover:text-sky-200'
                        : 'text-[#A8B4DC] hover:text-white'
                  }`}
                >
                  {item.label}
                  {item.id === 'achievements' && hasClaimableRewards && !active && (
                    <span className="ml-1 text-amber-400" aria-label="Rewards ready">
                      *
                    </span>
                  )}
                  <span
                    aria-hidden="true"
                    className={`absolute inset-x-0 -bottom-[21px] h-[2px] rounded-full transition-opacity ${
                      isAdminItem ? 'bg-sky-400' : 'bg-amber-400'
                    } ${active ? 'opacity-100' : 'opacity-0'}`}
                  />
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Subtle Save Status + Primary Account Button */}
          <div className="flex shrink-0 items-center gap-2.5 sm:gap-3">
            {signedInUser && syncLabel && (
              <div
                aria-live="polite"
                className="flex items-center gap-1.5 text-[11px] font-medium whitespace-nowrap"
              >
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                    syncStatus === 'saving'
                      ? 'animate-pulse bg-amber-300'
                      : syncStatus === 'error'
                        ? 'bg-rose-400'
                        : syncStatus === 'offline'
                          ? 'bg-amber-300'
                          : 'bg-emerald-400'
                  }`}
                />
                <span
                  className={
                    syncStatus === 'error'
                      ? 'text-rose-300'
                      : syncStatus === 'saving' || syncStatus === 'offline'
                        ? 'text-amber-200'
                        : 'text-[#A8B4DC]'
                  }
                >
                  {syncLabel}
                </span>
              </div>
            )}

            <button
              type="button"
              onClick={onAuthClick}
              className={`inline-flex max-w-[140px] cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400 sm:max-w-[178px] sm:px-4 sm:text-sm ${
                signedInUser
                  ? 'border border-[#3B4B8C] bg-[#131C42] text-white hover:border-amber-400/60 hover:bg-[#192454]'
                  : 'bg-gradient-to-r from-amber-400 to-yellow-400 text-[#0B1026] hover:brightness-110'
              }`}
            >
              {signedInUser ? (
                <>
                  <span className="truncate">{signedInUser.username}</span>
                  {signedInUser.isVerifiedOwner && <VerifiedBadge size="xs" />}
                </>
              ) : (
                'Sign In'
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Mobile bottom navigation bar */}
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-[#2A376E] bg-[#090E26]/95 backdrop-blur-md md:hidden"
        style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
      >
        <div className="flex overflow-x-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            const isAdminItem = item.id === 'admin';
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`relative flex min-h-[54px] min-w-[54px] flex-1 shrink-0 cursor-pointer flex-col items-center justify-center gap-0.5 px-1 text-[10px] font-semibold transition-colors ${
                  active
                    ? isAdminItem
                      ? 'text-sky-300'
                      : 'text-amber-300'
                    : 'text-[#9AA8D4]'
                }`}
              >
                <Icon className="h-[18px] w-[18px]" strokeWidth={active ? 2.4 : 1.9} />
                <span className="whitespace-nowrap">{item.shortLabel}</span>
                {item.id === 'achievements' && hasClaimableRewards && (
                  <span
                    className="absolute right-2 top-2 text-xs font-bold leading-none text-amber-400"
                    aria-label="Rewards ready"
                  >
                    *
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
}
