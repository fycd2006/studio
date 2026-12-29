"use client"

import * as React from "react"
import * as SheetPrimitive from "@radix-ui/react-dialog"
import { cva, type VariantProps } from "class-variance-authority"
import { X } from "lucide-react"

import { cn } from "@/lib/utils"
import { useOverlayScrim } from "@/lib/theme-color"
import { useDialogFocusReturn } from "@/components/ui/dialog"

const Sheet = SheetPrimitive.Root

const SheetTrigger = SheetPrimitive.Trigger

const SheetClose = SheetPrimitive.Close

const SheetPortal = SheetPrimitive.Portal

const SheetOverlay = React.forwardRef<
 React.ElementRef<typeof SheetPrimitive.Overlay>,
 React.ComponentPropsWithoutRef<typeof SheetPrimitive.Overlay> & { surfaceRef?: React.RefObject<HTMLElement | null> }
>(({ className, surfaceRef, ...props }, ref) => {
 useOverlayScrim(true, 0.8, surfaceRef)
 return (
 <SheetPrimitive.Overlay
 className={cn(
 "camp-scrim fixed inset-0 z-[100]",
 className
 )}
 {...props}
 ref={ref}
 />
 )
})
SheetOverlay.displayName = SheetPrimitive.Overlay.displayName

const sheetVariants = cva(
 "fixed z-[100] gap-4 bg-card text-card-foreground p-6 shadow-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:duration-200 data-[state=closed]:duration-[160ms] data-[state=open]:ease-camp-enter data-[state=closed]:ease-in motion-reduce:!animate-none motion-reduce:transition-none",
 {
 variants: {
 side: {
 top: "inset-x-0 top-0 max-h-[92dvh] overflow-y-auto overscroll-contain pt-[max(1.5rem,env(safe-area-inset-top))] data-[state=closed]:slide-out-to-top data-[state=open]:slide-in-from-top",
 bottom:
 "inset-x-0 bottom-0 max-h-[92dvh] overflow-y-auto overscroll-contain rounded-t-[30px] pb-[max(1.5rem,env(safe-area-inset-bottom))] data-[state=closed]:slide-out-to-bottom data-[state=open]:slide-in-from-bottom",
 left: "inset-y-0 left-0 h-full w-3/4 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))] data-[state=closed]:slide-out-to-left data-[state=open]:slide-in-from-left sm:max-w-sm",
 right:
 "inset-y-0 right-0 h-full w-3/4 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))] data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right sm:max-w-sm",
 },
 },
 defaultVariants: {
 side: "right",
 },
 }
)

interface SheetContentProps
 extends React.ComponentPropsWithoutRef<typeof SheetPrimitive.Content>,
 VariantProps<typeof sheetVariants> {}

const SheetContent = React.forwardRef<
 React.ElementRef<typeof SheetPrimitive.Content>,
 SheetContentProps
>(({ side = "right", className, children, ...props }, ref) => {
 const contentRef = React.useRef<HTMLDivElement>(null)
 const focusReturn = useDialogFocusReturn(props)
 return (
 <SheetPortal>
 <SheetOverlay surfaceRef={side === "bottom" ? contentRef : undefined} />
 <SheetPrimitive.Content
 ref={(node) => {
 contentRef.current = node
 if (typeof ref === "function") ref(node)
 else if (ref) ref.current = node
 }}
 className={cn(sheetVariants({ side }), className)}
 {...props}
 {...focusReturn}
 >
 {children}
 <SheetPrimitive.Close className="absolute right-2 top-2 flex h-11 w-11 items-center justify-center rounded-lg opacity-70 transition-[transform,opacity] duration-150 ease-camp-enter hover:opacity-100 motion-safe:active:scale-[0.96] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none data-[state=open]:bg-secondary border-none sm:right-2.5 sm:top-2.5 sm:h-10 sm:w-10">
 <X className="h-4 w-4" aria-hidden="true" />
 <span className="sr-only">關閉</span>
 </SheetPrimitive.Close>
 </SheetPrimitive.Content>
 </SheetPortal>
 )
})
SheetContent.displayName = SheetPrimitive.Content.displayName

const SheetHeader = ({
 className,
 ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
 <div
 className={cn(
 "flex flex-col space-y-2 text-center sm:text-left",
 className
 )}
 {...props}
 />
)
SheetHeader.displayName = "SheetHeader"

const SheetFooter = ({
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
SheetFooter.displayName = "SheetFooter"

const SheetTitle = React.forwardRef<
 React.ElementRef<typeof SheetPrimitive.Title>,
 React.ComponentPropsWithoutRef<typeof SheetPrimitive.Title>
>(({ className, ...props }, ref) => (
 <SheetPrimitive.Title
 ref={ref}
 className={cn("text-lg font-semibold text-foreground", className)}
 {...props}
 />
))
SheetTitle.displayName = SheetPrimitive.Title.displayName

const SheetDescription = React.forwardRef<
 React.ElementRef<typeof SheetPrimitive.Description>,
 React.ComponentPropsWithoutRef<typeof SheetPrimitive.Description>
>(({ className, ...props }, ref) => (
 <SheetPrimitive.Description
 ref={ref}
 className={cn("text-sm text-muted-foreground", className)}
 {...props}
 />
))
SheetDescription.displayName = SheetPrimitive.Description.displayName

export {
 Sheet,
 SheetPortal,
 SheetOverlay,
 SheetTrigger,
 SheetClose,
 SheetContent,
 SheetHeader,
 SheetFooter,
 SheetTitle,
 SheetDescription,
}
