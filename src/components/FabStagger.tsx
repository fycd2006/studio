"use client";

import React, { useState } from "react";
import { m, AnimatePresence, useReducedMotion } from "framer-motion";
import { ArrowDownRight } from "lucide-react";

const containerVariants = {
  hidden: {},
  visible: {
    transition: {
      staggerChildren: 0.04,
      staggerDirection: -1, // bottom-up: last child first
    },
  },
  exit: {
    transition: {
      staggerChildren: 0.025,
      staggerDirection: 1, // top-down on exit: top child first
    },
  },
};

const itemVariants = {
  hidden: {
    opacity: 0,
    y: 12,
    x: 4,
    scale: 0.92,
  },
  visible: {
    opacity: 1,
    y: 0,
    x: 0,
    scale: 1,
    transition: {
      type: "spring" as const,
      stiffness: 500,
      damping: 34,
      opacity: { duration: 0.14 },
    },
  },
  exit: {
    opacity: 0,
    y: 8,
    x: 4,
    scale: 0.94,
    transition: {
      duration: 0.12,
      ease: "easeIn" as const,
    },
  },
};

interface FabStaggerProps {
  children: React.ReactNode;
  className?: string;
}

export function FabStagger({ children, className }: FabStaggerProps) {
  const [isExpanded, setIsExpanded] = useState(true);
  const prefersReducedMotion = useReducedMotion();

  return (
    <div className={className}>
      <AnimatePresence>
        {isExpanded && (
          <m.div
            variants={prefersReducedMotion ? undefined : containerVariants}
            initial={prefersReducedMotion ? false : "hidden"}
            animate={prefersReducedMotion ? { opacity: 1 } : "visible"}
            exit={prefersReducedMotion ? { opacity: 0 } : "exit"}
            transition={prefersReducedMotion ? { duration: 0 } : undefined}
            className="flex flex-col items-end gap-3 pointer-events-none"
          >
            {React.Children.map(children, (child) => (
              <m.div
                variants={prefersReducedMotion ? undefined : itemVariants}
                className="pointer-events-auto"
              >
                {child}
              </m.div>
            ))}
          </m.div>
        )}
      </AnimatePresence>
      <div className="pointer-events-auto">
        <button
          type="button"
          onClick={() => setIsExpanded(!isExpanded)}
          aria-label={isExpanded ? "收合快捷選單" : "展開快捷選單"}
          aria-expanded={isExpanded}
          className="w-[50px] h-[50px] sm:w-[56px] sm:h-[56px] rounded-lg bg-white/80 dark:bg-white/10 backdrop-blur-md shadow-lg border border-stone-200/80 dark:border-white/10 flex items-center justify-center text-fg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          <m.div
            animate={{ rotate: isExpanded ? 0 : 180 }}
            transition={prefersReducedMotion ? { duration: 0 } : { type: "spring", stiffness: 300, damping: 20 }}
          >
            <ArrowDownRight className="w-5 h-5 sm:w-6 sm:h-6 stroke-[2.5]" aria-hidden="true" />
          </m.div>
        </button>
      </div>
    </div>
  );
}
