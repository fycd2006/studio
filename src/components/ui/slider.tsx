"use client"

import * as React from "react"
import * as SliderPrimitive from "@radix-ui/react-slider"

import { cn } from "@/lib/utils"

const Slider = React.forwardRef<
 React.ElementRef<typeof SliderPrimitive.Root>,
 React.ComponentPropsWithoutRef<typeof SliderPrimitive.Root>
>(({ className, ...props }, ref) => (
 <SliderPrimitive.Root
 ref={ref}
 className={cn(
 "relative flex min-h-11 md:min-h-5 w-full touch-none select-none items-center data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50 dark:data-[disabled]:opacity-60",
 className
 )}
 {...props}
 >
 <SliderPrimitive.Track className="relative h-2 w-full grow overflow-hidden rounded-sm bg-secondary">
 <SliderPrimitive.Range className="absolute h-full bg-primary" />
 </SliderPrimitive.Track>
 <SliderPrimitive.Thumb
 aria-label={props["aria-label"]}
 aria-labelledby={props["aria-labelledby"]}
 aria-describedby={props["aria-describedby"]}
 aria-invalid={props["aria-invalid"]}
 className="relative block h-5 w-5 cursor-grab rounded-full border-2 border-primary bg-background ring-offset-background after:absolute after:-inset-[14px] after:content-[''] md:after:hidden transition-transform duration-150 ease-camp-enter motion-safe:hover:scale-105 motion-safe:active:scale-110 active:cursor-grabbing motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary focus-visible:ring-offset-2 data-[disabled]:pointer-events-none aria-[invalid=true]:border-tonal-alert"
 />
 </SliderPrimitive.Root>
))
Slider.displayName = SliderPrimitive.Root.displayName

export { Slider }
