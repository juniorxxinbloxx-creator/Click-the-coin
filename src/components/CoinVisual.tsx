import { useState } from 'react';
import type { CoinDefinition } from '../game/types';

interface CoinVisualProps {
  coin: CoinDefinition;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'hero';
  animated?: boolean;
  className?: string;
}

const SIZE_MAP: Record<NonNullable<CoinVisualProps['size']>, string> = {
  xs: 'w-8 h-8',
  sm: 'w-14 h-14',
  md: 'w-24 h-24',
  lg: 'w-36 h-36',
  hero: 'w-56 h-56 sm:w-68 sm:h-68 md:w-76 md:h-76',
};

function BronzeStarterSvg() {
  return (
    <svg viewBox="0 0 200 200" className="w-full h-full" aria-hidden="true">
      <defs>
        <radialGradient id="bronzeBase" cx="35%" cy="28%" r="72%">
          <stop offset="0%" stopColor="#F1BA88" />
          <stop offset="48%" stopColor="#C87A42" />
          <stop offset="86%" stopColor="#8F4C22" />
          <stop offset="100%" stopColor="#6D3616" />
        </radialGradient>
        <radialGradient id="bronzeInner" cx="42%" cy="34%" r="65%">
          <stop offset="0%" stopColor="#E4A269" />
          <stop offset="65%" stopColor="#B46733" />
          <stop offset="100%" stopColor="#84441D" />
        </radialGradient>
      </defs>
      <circle cx="100" cy="100" r="98" fill="url(#bronzeBase)" />
      <circle cx="100" cy="100" r="90" fill="none" stroke="#F8D2AE" strokeOpacity="0.55" strokeWidth="2.5" strokeDasharray="3.5 3.5" />
      <circle cx="100" cy="100" r="80" fill="url(#bronzeInner)" stroke="#6F3816" strokeOpacity="0.45" strokeWidth="3" />
      <circle cx="100" cy="100" r="72" fill="none" stroke="#F5CA9E" strokeOpacity="0.35" strokeWidth="1.5" />
      {/* Minimal embossed star & wheat coin mark */}
      <g transform="translate(100 100)">
        <path
          d="M0 -42 L9 -15 L36 -15 L14 3 L23 30 L0 13 L-23 30 L-14 3 L-36 -15 L-9 -15 Z"
          fill="#6C3515"
          opacity="0.28"
          transform="translate(0 3)"
        />
        <path
          d="M0 -42 L9 -15 L36 -15 L14 3 L23 30 L0 13 L-23 30 L-14 3 L-36 -15 L-9 -15 Z"
          fill="#F4C596"
          stroke="#7A3F1A"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
        <circle cx="0" cy="-2" r="10" fill="#B66936" stroke="#F7D7B4" strokeWidth="2" />
      </g>
    </svg>
  );
}

function BronzeCrestSvg() {
  return (
    <svg viewBox="0 0 200 200" className="w-full h-full" aria-hidden="true">
      <defs>
        <radialGradient id="antiqueBronze" cx="32%" cy="26%" r="74%">
          <stop offset="0%" stopColor="#F5CFA0" />
          <stop offset="45%" stopColor="#C48342" />
          <stop offset="85%" stopColor="#7C471E" />
          <stop offset="100%" stopColor="#583113" />
        </radialGradient>
        <linearGradient id="antiqueRim" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#FCE0B8" />
          <stop offset="50%" stopColor="#A8652B" />
          <stop offset="100%" stopColor="#653816" />
        </linearGradient>
      </defs>
      <circle cx="100" cy="100" r="98" fill="url(#antiqueRim)" />
      <circle cx="100" cy="100" r="88" fill="none" stroke="#FBE2BC" strokeOpacity="0.5" strokeWidth="2" />
      <circle cx="100" cy="100" r="80" fill="url(#antiqueBronze)" stroke="#5C3414" strokeWidth="3" />
      {/* Decorative laurel ticks */}
      {Array.from({ length: 16 }).map((_, idx) => {
        const angle = (idx * 360) / 16;
        return (
          <ellipse
            key={idx}
            cx="100"
            cy="33"
            rx="3.2"
            ry="6.8"
            fill="#F8D8AE"
            fillOpacity="0.55"
            transform={`rotate(${angle} 100 100)`}
          />
        );
      })}
      <g transform="translate(100 100)">
        <polygon
          points="0,-36 28,0 0,36 -28,0"
          fill="#593112"
          opacity="0.28"
          transform="translate(0 3)"
        />
        <polygon
          points="0,-36 28,0 0,36 -28,0"
          fill="#F5CEA0"
          stroke="#724019"
          strokeWidth="2.5"
          strokeLinejoin="round"
        />
        <polygon
          points="0,-20 15,0 0,20 -15,0"
          fill="#B67335"
          stroke="#FCE6C5"
          strokeWidth="1.8"
        />
      </g>
    </svg>
  );
}

function ImperialGoldSvg() {
  return (
    <svg viewBox="0 0 200 200" className="w-full h-full" aria-hidden="true">
      <defs>
        <radialGradient id="impGoldFace" cx="35%" cy="28%" r="72%">
          <stop offset="0%" stopColor="#FFF4BE" />
          <stop offset="38%" stopColor="#F5BD2C" />
          <stop offset="78%" stopColor="#C9820B" />
          <stop offset="100%" stopColor="#8F5504" />
        </radialGradient>
        <linearGradient id="impRim" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#FEF08A" />
          <stop offset="50%" stopColor="#D97706" />
          <stop offset="100%" stopColor="#92400E" />
        </linearGradient>
      </defs>
      <circle cx="100" cy="100" r="98" fill="url(#impRim)" />
      {Array.from({ length: 24 }).map((_, idx) => {
        const angle = (idx * 360) / 24;
        return (
          <line
            key={idx}
            x1="100"
            y1="5"
            x2="100"
            y2="14"
            stroke="#FFF7D6"
            strokeOpacity="0.65"
            strokeWidth="2.2"
            transform={`rotate(${angle} 100 100)`}
          />
        );
      })}
      <circle cx="100" cy="100" r="82" fill="url(#impGoldFace)" stroke="#8F5504" strokeWidth="3" />
      <circle cx="100" cy="100" r="68" fill="none" stroke="#FFFBEB" strokeOpacity="0.55" strokeWidth="2" />
      <g transform="translate(100 100)">
        <path
          d="M0 -46 L11 -16 L43 -18 L18 3 L29 36 L0 17 L-29 36 L-18 3 L-43 -18 L-11 -16 Z"
          fill="#8A5203"
          opacity="0.25"
          transform="translate(0 3)"
        />
        <path
          d="M0 -46 L11 -16 L43 -18 L18 3 L29 36 L0 17 L-29 36 L-18 3 L-43 -18 L-11 -16 Z"
          fill="#FFFBEB"
          stroke="#B45309"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
        <circle cx="0" cy="0" r="14" fill="#FBBF24" stroke="#92400E" strokeWidth="2" />
        <circle cx="0" cy="0" r="7" fill="#FFFBEB" />
      </g>
    </svg>
  );
}

function SparklerCoinSvg() {
  return (
    <svg viewBox="0 0 200 200" className="w-full h-full" aria-hidden="true">
      <defs>
        <radialGradient id="sparklerBg" cx="50%" cy="45%" r="65%">
          <stop offset="0%" stopColor="#FEF08A" />
          <stop offset="35%" stopColor="#F59E0B" />
          <stop offset="78%" stopColor="#312E81" />
          <stop offset="100%" stopColor="#0F172A" />
        </radialGradient>
      </defs>
      <circle cx="100" cy="100" r="98" fill="url(#sparklerBg)" />
      <circle cx="100" cy="100" r="88" fill="none" stroke="#FDE68A" strokeOpacity="0.55" strokeWidth="2.5" strokeDasharray="6 4" />
      {Array.from({ length: 16 }).map((_, idx) => {
        const angle = (idx * 360) / 16;
        const inner = idx % 2 === 0 ? 18 : 26;
        const outer = idx % 2 === 0 ? 74 : 56;
        return (
          <line
            key={idx}
            x1="100"
            y1={100 - inner}
            x2="100"
            y2={100 - outer}
            stroke={idx % 2 === 0 ? '#FFFBEB' : '#FBBF24'}
            strokeWidth={idx % 2 === 0 ? '4' : '2.6'}
            strokeLinecap="round"
            transform={`rotate(${angle} 100 100)`}
          />
        );
      })}
      <circle cx="100" cy="100" r="18" fill="#FFFBEB" stroke="#F59E0B" strokeWidth="3" />
      <circle cx="100" cy="100" r="7" fill="#FDE047" />
    </svg>
  );
}

function FirecrackerCoinSvg() {
  return (
    <svg viewBox="0 0 200 200" className="w-full h-full" aria-hidden="true">
      <defs>
        <radialGradient id="fcBg" cx="35%" cy="30%" r="72%">
          <stop offset="0%" stopColor="#F97316" />
          <stop offset="45%" stopColor="#B91C1C" />
          <stop offset="85%" stopColor="#450A0A" />
          <stop offset="100%" stopColor="#1C0505" />
        </radialGradient>
        <linearGradient id="fcGold" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#FEF08A" />
          <stop offset="100%" stopColor="#D97706" />
        </linearGradient>
      </defs>
      <circle cx="100" cy="100" r="98" fill="url(#fcBg)" />
      <circle cx="100" cy="100" r="88" fill="none" stroke="#FBBF24" strokeWidth="3" strokeOpacity="0.65" />
      {/* Burst rays */}
      {Array.from({ length: 12 }).map((_, idx) => {
        const angle = (idx * 360) / 12;
        return (
          <line
            key={idx}
            x1="100"
            y1="26"
            x2="100"
            y2="46"
            stroke="#FDE68A"
            strokeWidth="3"
            strokeLinecap="round"
            opacity="0.7"
            transform={`rotate(${angle} 100 100)`}
          />
        );
      })}
      {/* Crossed stylized firecrackers */}
      <g transform="translate(100 104)">
        <rect x="-20" y="-36" width="40" height="72" rx="10" fill="#DC2626" stroke="url(#fcGold)" strokeWidth="4" />
        <rect x="-20" y="-12" width="40" height="10" fill="url(#fcGold)" />
        <rect x="-20" y="14" width="40" height="10" fill="url(#fcGold)" />
        <path d="M0 -36 Q6 -56 20 -58" fill="none" stroke="#FDE68A" strokeWidth="4" strokeLinecap="round" />
        <circle cx="22" cy="-59" r="9" fill="#FFFBEB" />
        <circle cx="22" cy="-59" r="5" fill="#FBBF24" />
      </g>
    </svg>
  );
}

function CometCoinSvg() {
  return (
    <svg viewBox="0 0 200 200" className="w-full h-full" aria-hidden="true">
      <defs>
        <radialGradient id="cometBg" cx="35%" cy="30%" r="74%">
          <stop offset="0%" stopColor="#312E81" />
          <stop offset="55%" stopColor="#1E1B4B" />
          <stop offset="100%" stopColor="#090D24" />
        </radialGradient>
        <linearGradient id="cometTail" x1="0%" y1="100%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#A78BFA" stopOpacity="0" />
          <stop offset="55%" stopColor="#60A5FA" stopOpacity="0.8" />
          <stop offset="100%" stopColor="#F8FAFC" stopOpacity="0.98" />
        </linearGradient>
      </defs>
      <circle cx="100" cy="100" r="98" fill="url(#cometBg)" />
      <circle cx="100" cy="100" r="88" fill="none" stroke="#818CF8" strokeOpacity="0.55" strokeWidth="2.5" />
      {/* Twinkling stars */}
      <circle cx="52" cy="58" r="3" fill="#FFFBEB" />
      <circle cx="148" cy="140" r="2.8" fill="#93C5FD" />
      <circle cx="66" cy="142" r="2.2" fill="#C4B5FD" />
      <circle cx="136" cy="52" r="2.2" fill="#FDE68A" />
      {/* Sweeping comet tail */}
      <path d="M36 146 Q88 128 134 66 L146 78 Q94 140 36 146 Z" fill="url(#cometTail)" />
      <path d="M52 158 Q96 132 138 72 L128 62 Q82 118 52 158 Z" fill="#C084FC" opacity="0.55" />
      {/* Luminous comet head */}
      <circle cx="134" cy="68" r="20" fill="#60A5FA" opacity="0.45" />
      <circle cx="134" cy="68" r="13" fill="#E0F2FE" />
      <circle cx="134" cy="68" r="7" fill="#FFFFFF" />
    </svg>
  );
}

function Coin2027Svg() {
  return (
    <svg viewBox="0 0 200 200" className="w-full h-full" aria-hidden="true">
      <defs>
        <radialGradient id="c2027Bg" cx="35%" cy="28%" r="74%">
          <stop offset="0%" stopColor="#FEF08A" />
          <stop offset="45%" stopColor="#D97706" />
          <stop offset="85%" stopColor="#4C1D95" />
          <stop offset="100%" stopColor="#0F172A" />
        </radialGradient>
      </defs>
      <circle cx="100" cy="100" r="98" fill="url(#c2027Bg)" />
      <circle cx="100" cy="100" r="88" fill="none" stroke="#FDE047" strokeOpacity="0.7" strokeWidth="3" />
      <text
        x="100"
        y="108"
        fill="#FFFBEB"
        fontSize="38"
        fontWeight="900"
        textAnchor="middle"
        letterSpacing="2"
      >
        2027
      </text>
    </svg>
  );
}

function Coin2027MoviesSvg() {
  return (
    <svg viewBox="0 0 200 200" className="w-full h-full" aria-hidden="true">
      <defs>
        <radialGradient id="c2027MoviesBg" cx="35%" cy="28%" r="74%">
          <stop offset="0%" stopColor="#60A5FA" />
          <stop offset="45%" stopColor="#312E81" />
          <stop offset="100%" stopColor="#0B1026" />
        </radialGradient>
      </defs>
      <circle cx="100" cy="100" r="98" fill="url(#c2027MoviesBg)" />
      <circle cx="100" cy="100" r="88" fill="none" stroke="#93C5FD" strokeOpacity="0.65" strokeWidth="2.5" />
      <rect x="54" y="72" width="92" height="58" rx="8" fill="#1E1B4B" stroke="#FACC15" strokeWidth="4" />
      <path d="M54 88 L146 88" stroke="#FACC15" strokeWidth="3" />
      <text x="100" y="114" fill="#FEF08A" fontSize="22" fontWeight="800" textAnchor="middle">
        2027
      </text>
    </svg>
  );
}

export function CoinVisual({
  coin,
  size = 'md',
  animated = false,
  className = '',
}: CoinVisualProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const useImage = Boolean(coin.imageUrl) && !imgFailed;
  const isHero = size === 'hero';
  const showHalo = animated && (isHero || size === 'lg');

  return (
    <div
      className={`relative inline-flex items-center justify-center select-none ${SIZE_MAP[size]} ${className}`}
    >
      {/* Ambient soft aura for hero/preview coins */}
      {showHalo && (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute -inset-4 rounded-full blur-2xl ${
            coin.animationStyle === 'legendary' ||
            coin.animationStyle === 'pulse' ||
            coin.animationStyle === 'admin' ||
            coin.animationStyle === 'owner' ||
            coin.animationStyle === 'firework' ||
            coin.animationStyle === 'galaxy' ||
            coin.animationStyle === 'coin_2027' ||
            coin.animationStyle === 'coin_2027_movies'
              ? 'animate-shimmer-pulse'
              : 'opacity-70'
          }`}
          style={{ background: coin.glowColor }}
        />
      )}

      {/* Subtle orbiting ring on high-tier animated preview/hero coins */}
      {showHalo &&
        (coin.category === 'Legendary' ||
          coin.category === 'Diamond' ||
          coin.category === 'Emerald' ||
          coin.category === 'Premium' ||
          coin.category === 'Event') && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -inset-2.5 rounded-full animate-ring-spin border border-dashed"
            style={{
              borderColor:
                coin.animationStyle === 'coin_2027'
                  ? 'rgba(250, 204, 21, 0.85)'
                  : coin.animationStyle === 'coin_2027_movies'
                    ? 'rgba(96, 165, 250, 0.85)'
                    : coin.animationStyle === 'galaxy'
                      ? 'rgba(167, 139, 250, 0.78)'
                      : coin.animationStyle === 'firework'
                        ? 'rgba(251, 191, 36, 0.75)'
                        : coin.animationStyle === 'owner'
                          ? 'rgba(217, 155, 30, 0.72)'
                          : coin.animationStyle === 'admin'
                            ? 'rgba(37, 99, 235, 0.65)'
                            : coin.category === 'Legendary'
                              ? 'rgba(217, 155, 30, 0.55)'
                              : coin.category === 'Diamond'
                                ? 'rgba(14, 165, 233, 0.45)'
                                : 'rgba(16, 185, 129, 0.45)',
            }}
          />
        )}

      {/* Secondary counter-orbiting ring reserved for Owner, Galaxy Blast, and Part 2 2027 coins */}
      {showHalo &&
        (coin.animationStyle === 'owner' ||
          coin.animationStyle === 'galaxy' ||
          coin.animationStyle === 'coin_2027' ||
          coin.animationStyle === 'coin_2027_movies') && (
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute -inset-5 rounded-full border border-dotted ${
              coin.animationStyle === 'coin_2027'
                ? 'border-amber-300/65'
                : 'border-[#60A5FA]/55'
            }`}
            style={{ animation: 'ring-slow-spin 18s linear infinite reverse' }}
          />
        )}

      {/* Outer metallic bezel */}
      <div
        className="relative h-full w-full rounded-full p-[3px] shadow-[0_14px_30px_-10px_rgba(2,6,23,0.65),0_4px_12px_-2px_rgba(0,0,0,0.4)]"
        style={{ background: coin.rimGradient }}
      >
        <div className="relative h-full w-full overflow-hidden rounded-full bg-[#0E1535]">
          {useImage ? (
            <img
              src={coin.imageUrl}
              alt={`${coin.name} coin`}
              referrerPolicy="no-referrer"
              draggable={false}
              onError={() => setImgFailed(true)}
              className="h-full w-full rounded-full object-cover"
              style={{
                transform: `scale(${coin.imageScale ?? 1.18})`,
              }}
            />
          ) : coin.id === 'coin_2027' ? (
            <Coin2027Svg />
          ) : coin.id === 'coin_2027_movies' ? (
            <Coin2027MoviesSvg />
          ) : coin.id === 'sparkler_coin' ? (
            <SparklerCoinSvg />
          ) : coin.id === 'firecracker_coin' ? (
            <FirecrackerCoinSvg />
          ) : coin.id === 'comet_coin' ? (
            <CometCoinSvg />
          ) : coin.id === 'bronze_crest' ? (
            <BronzeCrestSvg />
          ) : coin.id === 'gold_imperial' ? (
            <ImperialGoldSvg />
          ) : (
            <BronzeStarterSvg />
          )}

          {/* Moving specular sheen across coin surface */}
          {animated && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 overflow-hidden rounded-full"
            >
              <div
                className="animate-coin-sheen absolute -top-1/2 left-0 h-[200%] w-[36%]"
                style={{
                  background:
                    'linear-gradient(90deg, rgba(255,255,255,0) 0%, rgba(255,255,255,0.62) 50%, rgba(255,255,255,0) 100%)',
                }}
              />
            </div>
          )}

          {/* Subtle top-left bevel catchlight */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-full ring-1 ring-inset ring-white/45"
          />
        </div>
      </div>
    </div>
  );
}
