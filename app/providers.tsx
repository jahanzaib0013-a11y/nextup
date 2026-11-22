'use client'
import {SessionProvider} from "next-auth/react"
import { MotionConfig } from "framer-motion"
import { ToastProvider } from "@/src/components/ui"

export default function Providers({children}: {children: React.ReactNode}) {
    return (
        <SessionProvider>
            {/* reducedMotion="user" makes every Framer Motion animation in the
                app respect the OS-level prefers-reduced-motion setting, without
                touching each animated component individually. */}
            <MotionConfig reducedMotion="user">
                <ToastProvider>
                    {children}
                </ToastProvider>
            </MotionConfig>
        </SessionProvider>
    )
}
