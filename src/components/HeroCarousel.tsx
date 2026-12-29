"use client";

import React, { useEffect, useRef, useState } from 'react';
import { m, useReducedMotion } from 'framer-motion';
import { Image as ImageIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

const HERO_CACHE_TTL_MS = 15 * 60 * 1000;
const AUTOPLAY_INTERVAL_MS = 5000;
const SWIPE_THRESHOLD_PX = 40;
let cachedHeroImages: string[] | null = null;
let cachedHeroImagesAt = 0;

export function HeroCarousel() {
  const prefersReducedMotion = useReducedMotion();
  const hasFreshCache = cachedHeroImages !== null && Date.now() - cachedHeroImagesAt < HERO_CACHE_TTL_MS;
  const [images, setImages] = useState<string[]>(() => (hasFreshCache && cachedHeroImages ? cachedHeroImages : []));
  const [activeIndex, setActiveIndex] = useState(0);
  const [isLoading, setIsLoading] = useState(() => !hasFreshCache);
  const [error, setError] = useState(false);
  const [isTabVisible, setIsTabVisible] = useState(true);
  const touchStartX = useRef<number | null>(null);

  useEffect(() => {
    if (cachedHeroImages !== null && Date.now() - cachedHeroImagesAt < HERO_CACHE_TTL_MS) {
      return;
    }
    let cancelled = false;
    async function fetchImages() {
      try {
        const res = await fetch('/api/hero-images');
        if (!res.ok) throw new Error('API request failed');
        const data = await res.json();
        if (cancelled) return;

        if (data.images && data.images.length > 0) {
          cachedHeroImages = data.images;
          cachedHeroImagesAt = Date.now();
          setImages(data.images);
          setActiveIndex(0);
        } else {
          setError(true);
        }
      } catch (err) {
        if (cancelled) return;
        console.error('Failed to load hero images:', err);
        setError(true);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }
    void fetchImages();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const onVisibilityChange = () => {
      setIsTabVisible(document.visibilityState !== 'hidden');
    };
    onVisibilityChange();
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, []);

  useEffect(() => {
    if (images.length <= 1 || !isTabVisible || prefersReducedMotion) return;
    const timer = window.setTimeout(() => {
      setActiveIndex((prev) => (prev + 1) % images.length);
    }, AUTOPLAY_INTERVAL_MS);
    return () => window.clearTimeout(timer);
  }, [images.length, activeIndex, isTabVisible, prefersReducedMotion]);

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    touchStartX.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (touchStartX.current === null || images.length <= 1) return;
    const endX = e.changedTouches[0]?.clientX;
    if (typeof endX === 'number') {
      const delta = endX - touchStartX.current;
      if (Math.abs(delta) >= SWIPE_THRESHOLD_PX) {
        setActiveIndex((prev) =>
          delta < 0 ? (prev + 1) % images.length : (prev - 1 + images.length) % images.length,
        );
      }
    }
    touchStartX.current = null;
  };

  const handleTouchCancel = () => {
    touchStartX.current = null;
  };

  // 不放轉圈：首頁的字已經出來了，照片好了再淡入
  if (isLoading) {
    return <div className="w-full h-full bg-stone-100 dark:bg-slate-800/30" />;
  }

  if (error || images.length === 0) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center space-y-4 bg-stone-100 dark:bg-slate-800/50">
        <ImageIcon className="w-10 h-10 text-stone-300 dark:text-slate-600" />
        <span className="text-xs font-medium text-fg-muted">No Highlights Found</span>
      </div>
    );
  }

  const currentIndex = activeIndex % images.length;

  return (
    <div
      className="w-full h-full relative group overflow-hidden touch-pan-y"
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchCancel}
    >
      {images.map((url, idx) => {
        const isActive = idx === currentIndex;
        return (
          <div
            key={url}
            aria-hidden={!isActive}
            className={cn(
              "w-full h-full absolute inset-0 overflow-hidden bg-stone-200 dark:bg-slate-800 transition-opacity duration-300 ease-in-out motion-reduce:transition-none",
              isActive ? "opacity-100 z-[1]" : "opacity-0 pointer-events-none z-0",
            )}
          >
            <img
              src={url}
              alt={`Camp Highlights ${idx + 1}`}
              loading={idx === 0 ? "eager" : "lazy"}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover select-none transition-transform [transition-duration:10000ms] ease-linear hover:scale-110 motion-reduce:transition-none motion-reduce:hover:scale-100"
            />
          </div>
        );
      })}
      {/* Decorative Overlay for contrast */}
      <div className="absolute inset-0 bg-gradient-to-t from-stone-900/30 via-transparent to-stone-900/10 dark:from-slate-900/50 dark:via-slate-900/10 dark:to-slate-900/30 pointer-events-none z-10" />
      {images.length > 1 && !prefersReducedMotion && isTabVisible && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-[2px] overflow-hidden"
        >
          <m.div
            key={currentIndex}
            className="h-full w-full origin-left bg-tonal-primary"
            initial={{ scaleX: 0 }}
            animate={{ scaleX: 1 }}
            transition={{ duration: AUTOPLAY_INTERVAL_MS / 1000, ease: 'linear' }}
          />
        </div>
      )}
    </div>
  );
}
