"use client"

import * as React from "react"
import * as DialogPrimitive from "@radix-ui/react-dialog"
import { X } from "lucide-react"

import { cn } from "@/lib/utils"
import { useOverlayScrim } from "@/lib/theme-color"

const Dialog = DialogPrimitive.Root

const DialogTrigger = DialogPrimitive.Trigger

const DialogPortal = DialogPrimitive.Portal

const DialogClose = DialogPrimitive.Close

function useDialogFocusReturn(
 props: Pick<
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content>,
  "onOpenAutoFocus" | "onCloseAutoFocus"
 >
) {
 const openerRef = React.useRef<HTMLElement | null>(null)

 return {
  onOpenAutoFocus: (event: Event) => {
   const active = document.activeElement
   openerRef.current =
    active instanceof HTMLElement && active !== document.body
     ? active
     : null
   props.onOpenAutoFocus?.(event)
  },
  onCloseAutoFocus: (event: Event) => {
   props.onCloseAutoFocus?.(event)
   const opener = openerRef.current
   openerRef.current = null

   if (event.defaultPrevented || !opener) return

   queueMicrotask(() => {
    if (
     opener.isConnected &&
     !opener.matches(":disabled") &&
     !opener.closest('[inert], [aria-hidden="true"]') &&
     opener.getClientRects().length > 0 &&
     document.activeElement === document.body
    ) {
     opener.focus({ preventScroll: true })
    }
   })
  },
 }
}

const DialogOverlay = React.forwardRef<
 React.ElementRef<typeof DialogPrimitive.Overlay>,
 React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => {
 useOverlayScrim(true, 0.8)
 return (
 <DialogPrimitive.Overlay
 ref={ref}
 className={cn(
 "camp-scrim fixed inset-0 z-[100]",
 className
 )}
 {...props}
 />
 )
})
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName

const DialogContent = React.forwardRef<
 React.ElementRef<typeof DialogPrimitive.Content>,
 React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content>
>(({ className, children, ...props }, ref) => {
 const focusReturn = useDialogFocusReturn(props)
 return (
 <DialogPortal>
 <DialogOverlay />
 <DialogPrimitive.Content
 ref={ref}
 className={cn(
 "camp-dialog-surface fixed left-[50%] top-[50%] z-[100] grid w-[calc(100%-2rem)] max-w-lg max-h-[calc(100dvh-2rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] translate-x-[-50%] translate-y-[-50%] gap-4 overflow-y-auto overscroll-contain p-6 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary",
 className
 )}
 {...props}
 {...focusReturn}
 >
 {children}
 <DialogPrimitive.Close className="absolute right-2 top-2 flex h-11 w-11 items-center justify-center rounded-lg opacity-70 transition-[transform,opacity] duration-150 ease-camp-enter hover:opacity-100 motion-safe:active:scale-[0.96] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none data-[state=open]:bg-accent data-[state=open]:text-muted-foreground border-none sm:right-2.5 sm:top-2.5 sm:h-10 sm:w-10">
 <X className="h-4 w-4" aria-hidden="true" />
 <span className="sr-only">關閉</span>
 </DialogPrimitive.Close>
 </DialogPrimitive.Content>
 </DialogPortal>
 )
})
DialogContent.displayName = DialogPrimitive.Content.displayName

const DialogHeader = ({
 className,
 ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
 <div
 className={cn(
 "flex flex-col space-y-1.5 text-center sm:text-left",
 className
 )}
 {...props}
 />
)
DialogHeader.displayName = "DialogHeader"

const DialogFooter = ({
 className,
 ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
 <div
 className={cn(
 "flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2",
 className
 )}
 {...props}
 />
)
DialogFooter.displayName = "DialogFooter"

const DialogTitle = React.forwardRef<
 React.ElementRef<typeof DialogPrimitive.Title>,
 React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
 <DialogPrimitive.Title
 ref={ref}
 className={cn(
 "text-lg font-semibold leading-none tracking-tight",
 className
 )}
 {...props}
 />
))
DialogTitle.displayName = DialogPrimitive.Title.displayName

const DialogDescription = React.forwardRef<
 React.ElementRef<typeof DialogPrimitive.Description>,
 React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
 <DialogPrimitive.Description
 ref={ref}
 className={cn("text-sm text-muted-foreground", className)}
 {...props}
 />
))
DialogDescription.displayName = DialogPrimitive.Description.displayName

export {
 useDialogFocusReturn,
 Dialog,
 DialogPortal,
 DialogOverlay,
 DialogClose,
 DialogTrigger,
 DialogContent,
 DialogHeader,
 DialogFooter,
 DialogTitle,
 DialogDescription,
}
