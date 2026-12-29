"use client"

import React, { useState, useEffect } from "react";
import { m, AnimatePresence, useReducedMotion } from "framer-motion";
import { AccountLogin } from "@/components/AccountLogin";
import { LogoMark } from "@/components/LogoMark";
import { Facebook, Instagram } from "lucide-react";

const FALLBACK_IMAGES = [
 "https://images.unsplash.com/photo-1504280395970-822064719f78?auto=format&fit=crop&w=1200&q=80",
 "https://images.unsplash.com/photo-1523987355523-c7b5b0dd90a7?auto=format&fit=crop&w=1200&q=80",
 "https://images.unsplash.com/photo-1478131143081-80f7f84ca84d?auto=format&fit=crop&w=1200&q=80",
 "https://images.unsplash.com/photo-1448375240586-882707db888b?auto=format&fit=crop&w=1200&q=80",
 "https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?auto=format&fit=crop&w=1200&q=80",
 "https://images.unsplash.com/photo-1496081045225-5315fd8e6332?auto=format&fit=crop&w=1200&q=80",
 "https://images.unsplash.com/photo-1465146344425-f00d5f5c8f07?auto=format&fit=crop&w=1200&q=80",
 "https://images.unsplash.com/photo-1533240332313-0db49b459ad6?auto=format&fit=crop&w=1200&q=80",
 "https://images.unsplash.com/photo-1517824806704-9040b037703b?auto=format&fit=crop&w=1200&q=80",
 "https://images.unsplash.com/photo-1508873696983-2dfd5898f08b?auto=format&fit=crop&w=1200&q=80",
 "https://images.unsplash.com/photo-1455448972184-de647495d428?auto=format&fit=crop&w=1200&q=80",
 "https://images.unsplash.com/photo-1510312305653-8ed496efae75?auto=format&fit=crop&w=1200&q=80",
];

const TILE_COUNT = 12;

function pickRandom(pool: string[], current?: string) {
 if (pool.length === 0) return "";
 let next = pool[Math.floor(Math.random() * pool.length)];
 let retry = 0;
 while (pool.length > 1 && next === current && retry < 8) {
 next = pool[Math.floor(Math.random() * pool.length)];
 retry += 1;
 }
 return next;
}

const GhibliFilter = () => (
 <svg className="hidden" aria-hidden="true">
 <defs>
 <filter id="ghibli" colorInterpolationFilters="sRGB">
 <feColorMatrix
 type="matrix"
 values="
 1.35 0.08 0.00 0 0.05
 0.03 1.35 0.12 0 0.05
 0.00 0.06 1.45 0 0.12
 0.00 0.00 0.00 1 0.00"
 result="graded"
 />
 <feGaussianBlur in="graded" stdDeviation="1.8" result="soft" />
 <feBlend mode="screen" in="soft" in2="graded" result="bloom" />
 <feComponentTransfer in="bloom" result="tone">
 <feFuncR type="linear" slope="0.88" intercept="0.02" />
 <feFuncG type="linear" slope="0.90" intercept="0.02" />
 <feFuncB type="linear" slope="0.86" intercept="0.03" />
 </feComponentTransfer>
 <feColorMatrix in="tone" type="saturate" values="1.22" />
 </filter>
 </defs>
 </svg>
);

export default function LoginPage() {
 const prefersReducedMotion = useReducedMotion();
 const [isDesktop, setIsDesktop] = useState(false);
 const [imagePool, setImagePool] = useState<string[]>(FALLBACK_IMAGES);
 const [tiles, setTiles] = useState<string[]>(() => Array.from({ length: TILE_COUNT }, (_, i) => FALLBACK_IMAGES[i % FALLBACK_IMAGES.length]));

 useEffect(() => {
  const mq = window.matchMedia("(min-width: 768px)");
  const update = () => setIsDesktop(mq.matches);
  update();
  mq.addEventListener("change", update);
  return () => mq.removeEventListener("change", update);
 }, []);


 useEffect(() => {
 let mounted = true;

 const fetchWallImages = async () => {
 try {
 const res = await fetch("/api/hero-images");
 if (!res.ok) throw new Error("Failed to load hero images");

 const data = await res.json();
 const apiImages = Array.isArray(data?.images)
 ? data.images.filter((v: unknown) => typeof v === "string" && v.length > 0)
 : [];
 const sourcePool = apiImages.length > 0 ? apiImages : FALLBACK_IMAGES;

 if (!mounted) return;
 setImagePool(sourcePool);
 setTiles(Array.from({ length: TILE_COUNT }, (_, i) => sourcePool[i % sourcePool.length]));
 } catch {
 if (!mounted) return;
 setImagePool(FALLBACK_IMAGES);
 setTiles(Array.from({ length: TILE_COUNT }, (_, i) => FALLBACK_IMAGES[i % FALLBACK_IMAGES.length]));
 }
 };

 fetchWallImages();

 return () => {
 mounted = false;
 };
 }, []);

 useEffect(() => {
 if (prefersReducedMotion) return;
 const timer = setInterval(() => {
 setTiles((prev) => {
 const next = [...prev];
 const slot = Math.floor(Math.random() * TILE_COUNT);
 next[slot] = pickRandom(imagePool, prev[slot]);
 return next;
 });
 }, isDesktop ? 2400 : 5000);

 return () => clearInterval(timer);
 }, [imagePool, isDesktop, prefersReducedMotion]);

 return (
 <div className="relative min-h-screen w-full overflow-hidden bg-slate-900 font-sans">
 {isDesktop && <GhibliFilter />}

 <div className="absolute inset-0 grid grid-cols-2 grid-rows-6 sm:grid-cols-3 sm:grid-rows-4 md:grid-cols-4 md:grid-rows-3">
 {tiles.map((src, index) => (
 <button
 key={index}
 type="button"
 tabIndex={-1}
 onClick={() => {
 setTiles((prev) => {
 const next = [...prev];
 next[index] = pickRandom(imagePool, prev[index]);
 return next;
 });
 }}
 className="group relative h-full w-full overflow-hidden bg-[#87CEEB]"
 aria-label={`更換第 ${index + 1} 張背景照片`}
 >
 <AnimatePresence mode="sync" initial={false}>
 <m.div
 key={src}
 initial={prefersReducedMotion ? false : { opacity: 0 }}
 animate={{ opacity: 1 }}
 exit={prefersReducedMotion ? undefined : { opacity: 0 }}
 transition={{ duration: prefersReducedMotion ? 0 : isDesktop ? 1.1 : 0.4, ease: "easeInOut" }}
 className="absolute inset-0 bg-cover bg-center transition-transform duration-700 motion-safe:group-hover:scale-105 motion-reduce:transition-none"
 style={{
 backgroundImage: `url(${src})`,
 filter: isDesktop
  ? "url(#ghibli) contrast(1.14) saturate(1.30) brightness(1.05) hue-rotate(-4deg)"
  : "contrast(1.08) saturate(1.18) brightness(1.02)",
 }}
 />
 </AnimatePresence>
 <div className="absolute inset-0 bg-slate-900/20" />
 </button>
 ))}
 </div>

 <div className="absolute inset-0 bg-gradient-to-tr from-[#f7d87a]/20 via-transparent to-[#86d0ff]/[0.18] mix-blend-soft-light pointer-events-none" />
 <div className="absolute inset-0 bg-gradient-to-br from-[#fff5d4]/[0.14] to-transparent mix-blend-overlay pointer-events-none" />
 <div className="absolute inset-0 bg-slate-900/50 md:backdrop-blur-[2px] pointer-events-none" />

      <m.div 
        initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: prefersReducedMotion ? 0 : 0.26, ease: [0.22, 1, 0.36, 1] }}
        data-testid="login-card"
        className="relative z-10 mx-auto flex min-h-[100svh] w-full max-w-md flex-col items-center justify-center px-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-[calc(1.25rem+env(safe-area-inset-top))]"
      >
        <div className="mb-4 flex flex-col items-center">
          <div data-splash-target className="mb-2 h-14 w-14">
            <LogoMark id="login-logo" />
          </div>
          <h1 className="text-center text-2xl font-normal tracking-tight text-white">
            NTUT CHONG DE
          </h1>
          <p className="mt-0.5 text-center text-xs tracking-wide text-white/75">
            Camp Management Platform
          </p>
        </div>

        <div className="w-full rounded-[28px] border border-foreground/[0.08] dark:border-white/10 bg-[#FAF8F5]/[0.98] dark:bg-[#161B1E]/[0.96] backdrop-blur-xl px-5 pb-4 pt-5 text-card-foreground shadow-2xl sm:px-6 sm:pb-5 sm:pt-6">
          <AccountLogin />
        </div>

        <div className="mt-4 grid w-full grid-cols-2 gap-2">
          <a
            href="https://lihi2.cc/3yxOC"
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-black/35 hover:bg-black/45 backdrop-blur-md border border-white/25 px-3 py-2 text-xs font-medium text-white transition-transform duration-150 ease-camp-enter motion-safe:active:scale-[0.97] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900 sm:min-h-9"
          >
            <Facebook className="h-4 w-4 shrink-0" strokeWidth={1.5} />
            <span className="truncate">Facebook</span>
          </a>
          <a
            href="https://www.instagram.com/taipeitech_cd?utm_source=ig_web_button_share_sheet&igsh=ZDNlZDc0MzIxNw=="
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-black/35 hover:bg-black/45 backdrop-blur-md border border-white/25 px-3 py-2 text-xs font-medium text-white transition-transform duration-150 ease-camp-enter motion-safe:active:scale-[0.97] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900 sm:min-h-9"
          >
            <Instagram className="h-4 w-4 shrink-0" strokeWidth={1.5} />
            <span className="truncate">Instagram</span>
          </a>
        </div>
      </m.div>
 </div>
 );
}
