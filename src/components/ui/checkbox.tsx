"use client"

import * as React from "react"
import * as CheckboxPrimitive from "@radix-ui/react-checkbox"
import { cn } from "@/lib/utils"

const Checkbox = React.forwardRef<
    React.ElementRef<typeof CheckboxPrimitive.Root>,
    React.ComponentPropsWithoutRef<typeof CheckboxPrimitive.Root>
>(({ className, ...props }, ref) => (
    <CheckboxPrimitive.Root
        ref={ref}
        className={cn(
            "peer group relative h-5 w-5 md:h-4 md:w-4 shrink-0 cursor-pointer rounded-[4px] border-2 border-input after:absolute after:-inset-[14px] after:content-[''] md:after:hidden ring-offset-background transition-transform duration-150 ease-camp-enter enabled:hover:border-tonal-primary motion-safe:enabled:active:scale-[0.94] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 dark:disabled:opacity-60 aria-[invalid=true]:ring-2 aria-[invalid=true]:ring-tonal-alert data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground data-[state=checked]:border-primary data-[state=indeterminate]:bg-primary data-[state=indeterminate]:text-primary-foreground data-[state=indeterminate]:border-primary",
            className
        )}
        {...props}
    >
        <CheckboxPrimitive.Indicator
            className={cn("flex items-center justify-center text-current")}
        >
            <svg
                className="h-4 w-4"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
            >
                <path
                    className="group-data-[state=indeterminate]:hidden"
                    d="M20 6 9 17l-5-5"
                />
                <path
                    className="hidden group-data-[state=indeterminate]:block"
                    d="M5 12h14"
                />
            </svg>
        </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
))
Checkbox.displayName = CheckboxPrimitive.Root.displayName

export { Checkbox }
