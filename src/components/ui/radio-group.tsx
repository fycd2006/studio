"use client"

import * as React from "react"
import * as RadioGroupPrimitive from "@radix-ui/react-radio-group"
import { Circle } from "lucide-react"

import { cn } from "@/lib/utils"

const RadioGroup = React.forwardRef<
 React.ElementRef<typeof RadioGroupPrimitive.Root>,
 React.ComponentPropsWithoutRef<typeof RadioGroupPrimitive.Root>
>(({ className, ...props }, ref) => {
 return (
 <RadioGroupPrimitive.Root
 className={cn("grid gap-2", className)}
 {...props}
 ref={ref}
 />
 )
})
RadioGroup.displayName = RadioGroupPrimitive.Root.displayName

const RadioGroupItem = React.forwardRef<
 React.ElementRef<typeof RadioGroupPrimitive.Item>,
 React.ComponentPropsWithoutRef<typeof RadioGroupPrimitive.Item>
>(({ className, ...props }, ref) => {
 return (
 <RadioGroupPrimitive.Item
 ref={ref}
 className={cn(
 "relative aspect-square h-4 w-4 shrink-0 cursor-pointer rounded-full border border-primary text-primary ring-offset-background after:absolute after:-inset-[15px] after:content-[''] md:after:hidden transition-transform duration-150 ease-camp-enter enabled:hover:bg-tonal-primary-soft motion-safe:enabled:active:scale-[0.94] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 dark:disabled:opacity-60 aria-[invalid=true]:ring-2 aria-[invalid=true]:ring-tonal-alert data-[state=checked]:border-tonal-primary",
 className
 )}
 {...props}
 >
 <RadioGroupPrimitive.Indicator className="flex items-center justify-center">
 <Circle className="h-2.5 w-2.5 fill-current text-current" />
 </RadioGroupPrimitive.Indicator>
 </RadioGroupPrimitive.Item>
 )
})
RadioGroupItem.displayName = RadioGroupPrimitive.Item.displayName

export { RadioGroup, RadioGroupItem }
