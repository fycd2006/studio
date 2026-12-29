"use client"

import * as React from "react"
import * as ToastPrimitives from "@radix-ui/react-toast"
import { cva, type VariantProps } from "class-variance-authority"
import { X } from "lucide-react"

import { cn } from "@/lib/utils"

const ToastProvider = ToastPrimitives.Provider

const ToastViewport = React.forwardRef<
 React.ElementRef<typeof ToastPrimitives.Viewport>,
 React.ComponentPropsWithoutRef<typeof ToastPrimitives.Viewport>
>(({ className, ...props }, ref) => (
 <ToastPrimitives.Viewport
 ref={ref}
 data-testid="toast-viewport"
 className={cn(
 "fixed top-0 z-[100] flex max-h-[100dvh] w-full flex-col-reverse gap-2 p-4 pt-[calc(1rem+env(safe-area-inset-top))] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary sm:bottom-0 sm:right-0 sm:top-auto sm:flex-col sm:pt-4 sm:pb-[calc(1rem+env(safe-area-inset-bottom))] md:max-w-[420px]",
 className
 )}
 {...props}
 />
))
ToastViewport.displayName = ToastPrimitives.Viewport.displayName

const toastVariants = cva(
 "camp-toast group pointer-events-auto relative flex w-full min-w-0 items-center justify-between space-x-4 overflow-hidden rounded-2xl border-none p-5 pr-14 sm:p-6 sm:pr-12 shadow-xl sm:[--camp-toast-offset:12px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary data-[swipe=cancel]:translate-x-0 data-[swipe=end]:translate-x-[var(--radix-toast-swipe-end-x)] data-[swipe=move]:translate-x-[var(--radix-toast-swipe-move-x)] data-[swipe=move]:transition-none motion-reduce:transition-none motion-reduce:animate-none",
 {
 variants: {
 variant: {
 default: "border-none bg-background text-foreground",
 destructive:
 "destructive group  bg-destructive text-destructive-foreground",
 },
 },
 defaultVariants: {
 variant: "default",
 },
 }
)

const Toast = React.forwardRef<
 React.ElementRef<typeof ToastPrimitives.Root>,
 React.ComponentPropsWithoutRef<typeof ToastPrimitives.Root> &
 VariantProps<typeof toastVariants>
>(({ className, variant, ...props }, ref) => {
 return (
 <ToastPrimitives.Root
 ref={ref}
 className={cn(toastVariants({ variant }), className)}
 {...props}
 />
 )
})
Toast.displayName = ToastPrimitives.Root.displayName

const ToastAction = React.forwardRef<
 React.ElementRef<typeof ToastPrimitives.Action>,
 React.ComponentPropsWithoutRef<typeof ToastPrimitives.Action>
>(({ className, ...props }, ref) => (
 <ToastPrimitives.Action
 ref={ref}
 className={cn(
 "inline-flex h-11 sm:h-8 shrink-0 items-center justify-center rounded-lg border-none bg-transparent px-3 text-sm font-medium ring-offset-background transition-[transform,opacity] duration-150 ease-camp-enter hover:bg-secondary motion-safe:active:scale-[0.97] active:opacity-80 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 dark:disabled:opacity-60 group-[.destructive]:hover:bg-white/15 group-[.destructive]:hover:text-destructive-foreground group-[.destructive]:focus-visible:ring-destructive-foreground group-[.destructive]:focus-visible:ring-offset-destructive",
 className
 )}
 {...props}
 />
))
ToastAction.displayName = ToastPrimitives.Action.displayName

const ToastClose = React.forwardRef<
 React.ElementRef<typeof ToastPrimitives.Close>,
 React.ComponentPropsWithoutRef<typeof ToastPrimitives.Close>
>(({ className, ...props }, ref) => (
 <ToastPrimitives.Close
 ref={ref}
 aria-label="關閉通知"
 className={cn(
 "absolute right-1 top-1 flex h-11 w-11 items-center justify-center rounded-md text-foreground/75 opacity-100 transition-[transform,opacity] duration-150 ease-camp-enter hover:text-foreground motion-safe:active:scale-[0.96] active:opacity-80 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background sm:right-2 sm:top-2 sm:h-9 sm:w-9 group-[.destructive]:text-destructive-foreground group-[.destructive]:hover:text-destructive-foreground group-[.destructive]:hover:bg-white/15 group-[.destructive]:focus-visible:ring-destructive-foreground group-[.destructive]:focus-visible:ring-offset-destructive",
 className
 )}
 toast-close=""
 {...props}
 >
 <X className="h-4 w-4" aria-hidden="true" />
 </ToastPrimitives.Close>
))
ToastClose.displayName = ToastPrimitives.Close.displayName

const ToastTitle = React.forwardRef<
 React.ElementRef<typeof ToastPrimitives.Title>,
 React.ComponentPropsWithoutRef<typeof ToastPrimitives.Title>
>(({ className, ...props }, ref) => (
 <ToastPrimitives.Title
 ref={ref}
 className={cn("text-sm font-semibold", className)}
 {...props}
 />
))
ToastTitle.displayName = ToastPrimitives.Title.displayName

const ToastDescription = React.forwardRef<
 React.ElementRef<typeof ToastPrimitives.Description>,
 React.ComponentPropsWithoutRef<typeof ToastPrimitives.Description>
>(({ className, ...props }, ref) => (
 <ToastPrimitives.Description
 ref={ref}
 className={cn("text-sm opacity-90", className)}
 {...props}
 />
))
ToastDescription.displayName = ToastPrimitives.Description.displayName

type ToastProps = React.ComponentPropsWithoutRef<typeof Toast>

type ToastActionElement = React.ReactElement<typeof ToastAction>

export {
 type ToastProps,
 type ToastActionElement,
 ToastProvider,
 ToastViewport,
 Toast,
 ToastTitle,
 ToastDescription,
 ToastClose,
 ToastAction,
}
