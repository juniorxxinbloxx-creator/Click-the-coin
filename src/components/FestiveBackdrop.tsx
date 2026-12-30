import React, { useEffect, useMemo, useRef } from 'react';

interface FestiveBackdropProps {
  enabled?: boolean;
  part2Released?: boolean;
}

interface FireworkParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  alpha: number;
  decay: number;
  size: number;
  color: string;
}

const BURST_COLORS = ['#FBBF24', '#FDE68A', '#60A5FA', '#A78BFA', '#F8FAFC'];

export const FestiveBackdrop: React.FC<FestiveBackdropProps> = ({
  enabled = true,
  part2Released = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const stars = useMemo(
    () =>
      Array.from({ length: 34 }, (_, idx) => {
        const seed = (idx * 9301 + 49297) % 233280;
        const seed2 = ((idx + 17) * 9301 + 49297) % 233280;
        const left = ((seed / 233280) * 100).toFixed(2);
        const top = ((seed2 / 233280) * 88).toFixed(2);
        const size = idx % 5 === 0 ? 3 : idx % 3 === 0 ? 2 : 1.5;
        const delay = ((idx * 0.43) % 4).toFixed(2);
        const duration = (2.8 + (idx % 4) * 0.9).toFixed(2);
        return { id: idx, left, top, size, delay, duration };
      }),
    []
  );

  const confetti = useMemo(
    () =>
      Array.from({ length: 14 }, (_, idx) => {
        const left = ((idx * 7.3 + 4) % 94).toFixed(1);
        const delay = ((idx * 1.15) % 10).toFixed(2);
        const duration = (11 + (idx % 5) * 2.2).toFixed(1);
        const color = BURST_COLORS[idx % BURST_COLORS.length];
        const size = idx % 2 === 0 ? 5 : 4;
        return { id: idx, left, delay, duration, color, size };
      }),
    []
  );

  useEffect(() => {
    if (!enabled) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (motionQuery.matches) return;

    let rafId = 0;
    let lastBurstAt = 0;
    let isHidden = document.hidden;
    let particles: FireworkParticle[] = [];

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const width = window.innerWidth;
      const height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const spawnBurst = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const cx = w * (0.12 + Math.random() * 0.76);
      const cy = h * (0.1 + Math.random() * 0.36);
      const color = BURST_COLORS[Math.floor(Math.random() * BURST_COLORS.length)];
      const secondary = BURST_COLORS[Math.floor(Math.random() * BURST_COLORS.length)];
      const isMobile = w < 640;
      const count = isMobile ? 16 : 24;

      // Hard cap total active particles for smooth mobile rendering
      if (particles.length > 90) return;

      for (let i = 0; i < count; i += 1) {
        const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.2;
        const speed = 0.7 + Math.random() * 1.9;
        particles.push({
          x: cx,
          y: cy,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          alpha: 0.78,
          decay: 0.0085 + Math.random() * 0.007,
          size: 1.4 + Math.random() * 1.6,
          color: i % 3 === 0 ? secondary : color,
        });
      }
    };

    const onVisibility = () => {
      isHidden = document.hidden;
    };

    resize();
    window.addEventListener('resize', resize, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);

    // Subtle initial burst shortly after load
    lastBurstAt = performance.now() - 2800;

    const tick = (now: number) => {
      rafId = window.requestAnimationFrame(tick);
      if (isHidden) return;

      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

      if (now - lastBurstAt > 3600 + Math.random() * 2400) {
        spawnBurst();
        lastBurstAt = now;
      }

      const next: FireworkParticle[] = [];
      for (const p of particles) {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.018; // soft gravity arc
        p.vx *= 0.992;
        p.alpha -= p.decay;
        if (p.alpha > 0.02) {
          ctx.globalAlpha = p.alpha;
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
          next.push(p);
        }
      }
      ctx.globalAlpha = 1;
      particles = next;
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [enabled]);

  return (
    <div
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
      aria-hidden="true"
    >
      {/* Midnight sky gradients */}
      <div
        className="absolute inset-0"
        style={{
          background: part2Released
            ? 'radial-gradient(ellipse 85% 55% at 50% -10%, rgba(59, 130, 246, 0.28) 0%, rgba(49, 46, 129, 0.45) 45%, rgba(8, 12, 31, 0) 75%), radial-gradient(circle at 86% 18%, rgba(250, 204, 21, 0.16) 0%, transparent 42%), radial-gradient(circle at 14% 72%, rgba(147, 51, 234, 0.18) 0%, transparent 46%), linear-gradient(180deg, #06091B 0%, #0C1335 48%, #121032 100%)'
            : 'radial-gradient(ellipse 85% 55% at 50% -10%, rgba(99, 102, 241, 0.24) 0%, rgba(30, 27, 75, 0.42) 45%, rgba(8, 12, 31, 0) 75%), radial-gradient(circle at 88% 18%, rgba(168, 85, 247, 0.16) 0%, transparent 42%), radial-gradient(circle at 12% 72%, rgba(59, 130, 246, 0.14) 0%, transparent 45%), linear-gradient(180deg, #070B1E 0%, #0C1230 48%, #10122D 100%)',
        }}
      />

      {/* Twinkling starfield */}
      <div className="absolute inset-0">
        {stars.map((star) => (
          <span
            key={star.id}
            className="animate-twinkle absolute rounded-full bg-white"
            style={{
              left: `${star.left}%`,
              top: `${star.top}%`,
              width: `${star.size}px`,
              height: `${star.size}px`,
              opacity: star.size > 2 ? 0.8 : 0.45,
              boxShadow: star.size > 2 ? '0 0 8px rgba(253, 230, 138, 0.75)' : undefined,
              animationDelay: `${star.delay}s`,
              animationDuration: `${star.duration}s`,
            }}
          />
        ))}
      </div>

      {/* Gentle falling festive confetti */}
      {enabled && (
        <div className="absolute inset-0 hidden sm:block">
          {confetti.map((piece) => (
            <span
              key={piece.id}
              className="animate-confetti-fall absolute -top-3 rounded-[1px]"
              style={{
                left: `${piece.left}%`,
                width: `${piece.size}px`,
                height: `${piece.size * 1.9}px`,
                backgroundColor: piece.color,
                opacity: 0.42,
                animationDelay: `${piece.delay}s`,
                animationDuration: `${piece.duration}s`,
              }}
            />
          ))}
        </div>
      )}

      {/* Lightweight occasional firework bursts */}
      <canvas ref={canvasRef} className="absolute inset-0 opacity-85" />
    </div>
  );
};
