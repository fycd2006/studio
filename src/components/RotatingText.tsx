"use client"

import React, { useState, useEffect } from "react"
import { m, AnimatePresence, useReducedMotion } from "framer-motion"
import { cn } from "@/lib/utils"

interface RotatingTextProps {
 items: string[];
 intervalMs?: number;
 className?: string;
}

export function RotatingText({ items, intervalMs = 5000, className }: RotatingTextProps) {
 const [currentIndex, setCurrentIndex] = useState(0);
 const prefersReducedMotion = useReducedMotion();

 useEffect(() => {
 if (items.length <= 1 || prefersReducedMotion) return;
 const timer = setInterval(() => {
 setCurrentIndex((prev) => (prev + 1) % items.length);
 }, intervalMs);
 return () => clearInterval(timer);
 }, [items.length, intervalMs, prefersReducedMotion]);

 if (!items || items.length === 0) return null;

 return (
 <div className={cn("relative grid min-h-[3em] w-full", className)}>
 <AnimatePresence mode="wait" initial={false}>
 <m.div
 key={currentIndex}
 initial={prefersReducedMotion ? false : { opacity: 0, y: 5 }}
 animate={{ opacity: 1, y: 0 }}
 exit={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: -5 }}
 transition={
 prefersReducedMotion
 ? { duration: 0 }
 : { duration: 0.13, ease: [0.22, 1, 0.36, 1] }
 }
 className="col-start-1 row-start-1 break-words"
 >
 {items[currentIndex]}
 </m.div>
 </AnimatePresence>
 </div>
 );
}
