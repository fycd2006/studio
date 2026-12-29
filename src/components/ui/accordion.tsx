"use client"

import * as React from "react"
import * as AccordionPrimitive from "@radix-ui/react-accordion"
import { ChevronDown } from "lucide-react"

import { cn } from "@/lib/utils"

const Accordion = AccordionPrimitive.Root

const AccordionItem = React.forwardRef<
 React.ElementRef<typeof AccordionPrimitive.Item>,
 React.ComponentPropsWithoutRef<typeof AccordionPrimitive.Item>
>(({ className, ...props }, ref) => (
 <AccordionPrimitive.Item
 ref={ref}
 className={cn("", className)}
 {...props}
 />
))
AccordionItem.displayName = "AccordionItem"

const AccordionTrigger = React.forwardRef<
 React.ElementRef<typeof AccordionPrimitive.Trigger>,
 React.ComponentPropsWithoutRef<typeof AccordionPrimitive.Trigger>
>(({ className, children, ...props }, ref) => (
 <AccordionPrimitive.Header className="flex">
 <AccordionPrimitive.Trigger
 ref={ref}
 className={cn(
 "flex min-h-11 flex-1 items-center justify-between gap-3 rounded-lg py-4 text-left font-medium hover:underline enabled:active:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary disabled:cursor-not-allowed disabled:opacity-50 dark:disabled:opacity-60 [&[data-state=open]>svg]:rotate-180",
 className
 )}
 {...props}
 >
 {children}
 <ChevronDown className="h-4 w-4 shrink-0 transition-transform duration-200 ease-camp-enter motion-reduce:transition-none" aria-hidden="true" />
 </AccordionPrimitive.Trigger>
 </AccordionPrimitive.Header>
))
AccordionTrigger.displayName = AccordionPrimitive.Trigger.displayName

const AccordionContent = React.forwardRef<
 React.ElementRef<typeof AccordionPrimitive.Content>,
 React.ComponentPropsWithoutRef<typeof AccordionPrimitive.Content>
>(({ className, children, ...props }, ref) => (
 <AccordionPrimitive.Content
 ref={ref}
 className="camp-disclosure overflow-hidden text-sm"
 {...props}
 >
 <div className={cn("pb-4 pt-0", className)}>{children}</div>
 </AccordionPrimitive.Content>
))

AccordionContent.displayName = AccordionPrimitive.Content.displayName

export { Accordion, AccordionItem, AccordionTrigger, AccordionContent }
