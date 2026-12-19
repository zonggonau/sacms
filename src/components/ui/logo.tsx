import React from "react"
import Image from "next/image"
import { cn } from "@/lib/utils"

export const BRAND_CONFIG = {
  name: "SaCMS",
  detail: "Smart CMS",
  slogan: "Build smarter. Manage easier. Scale faster.",
}

interface LogoProps {
  className?: string
  iconSize?: "sm" | "md" | "lg" | "xl"
  variant?: "compact" | "wide"
  wideColor?: "auto" | "black" | "white"
  showText?: boolean
  useOrange?: boolean
  customName?: string
  showDetail?: boolean
  customDetail?: string
  showTagline?: boolean
  customTagline?: string
  priority?: boolean
}

const ICON_PX = { sm: 24, md: 32, lg: 40, xl: 64 }
const WIDE_ASPECT = 1983 / 793

export function Logo({
  className,
  iconSize = "md",
  variant = "compact",
  wideColor = "auto",
  showText = true,
  useOrange = true,
  customName: givenName,
  showDetail: detailWanted,
  customDetail,
  showTagline = false,
  customTagline,
  priority = false,
}: LogoProps) {
  const textSizeClasses = {
    sm: "text-base sm:text-lg",
    md: "text-lg sm:text-xl",
    lg: "text-xl sm:text-2xl",
    xl: "text-2xl sm:text-3xl",
  }

  // A workspace's or reseller's own name replaces ours, without our "Smart CMS".
  const customName = givenName === BRAND_CONFIG.name ? undefined : givenName
  const showDetail = detailWanted ?? !customName
  const detailText = customDetail || BRAND_CONFIG.detail
  const taglineText = customTagline || BRAND_CONFIG.slogan
  const px = ICON_PX[iconSize]
  const wideWidth = Math.round(px * WIDE_ASPECT)
  const useWide = variant === "wide" && !customName
  const imgBase = "shrink-0 w-auto transition-transform group-hover:scale-105 object-contain"

  return (
    <div className={cn("flex items-center gap-2.5 group", className)}>
      {useWide ? (
        <div className="relative shrink-0">
          {wideColor === "auto" ? (
            <>
              <Image
                src="/assets/img/header-footer-black.png"
                alt="SaCMS"
                width={wideWidth}
                height={px}
                priority={priority}
                className={cn(imgBase, "dark:hidden")}
                style={{ height: px }}
              />
              <Image
                src="/assets/img/header-footer-white.png"
                alt="SaCMS"
                width={wideWidth}
                height={px}
                priority={priority}
                className={cn(imgBase, "hidden dark:block")}
                style={{ height: px }}
              />
            </>
          ) : (
            <Image
              src={wideColor === "white" ? "/assets/img/header-footer-white.png" : "/assets/img/header-footer-black.png"}
              alt="SaCMS"
              width={wideWidth}
              height={px}
              priority={priority}
              className={imgBase}
              style={{ height: px }}
            />
          )}
          {/* Sits in the empty strip below the wordmark, which starts at 29% of the image. */}
          {showDetail && (
            <span
              className="absolute left-[29%] top-[74%] whitespace-nowrap font-semibold leading-none text-muted-foreground"
              style={{ fontSize: Math.max(11, Math.round(px * 0.34)) }}
            >
              {detailText}
            </span>
          )}
        </div>
      ) : (
        <>
          <Image
            src="/assets/img/sacms-icon-black.png"
            alt={showText ? "" : "SaCMS"}
            aria-hidden={showText ? true : undefined}
            width={px}
            height={px}
            priority={priority}
            className={cn(imgBase, "dark:hidden")}
            style={{ height: px }}
          />
          <Image
            src="/assets/img/sacms-icon-white.png"
            alt={showText ? "" : "SaCMS"}
            aria-hidden={showText ? true : undefined}
            width={px}
            height={px}
            priority={priority}
            className={cn(imgBase, "hidden dark:block")}
            style={{ height: px }}
          />
        </>
      )}

      {showText && !useWide && (
        <div className="flex flex-col justify-center min-w-0">
          <div className={cn("font-sans tracking-tight leading-none", textSizeClasses[iconSize])}>
            {customName ? (
              <span className="font-extrabold text-foreground">{customName}</span>
            ) : (
              <>
                <span className="font-black text-foreground">Sa</span>
                <span className={cn("font-bold", useOrange ? "text-primary" : "text-foreground")}>CMS</span>
              </>
            )}
          </div>

          {showDetail && (
            <span className="text-[11px] font-semibold text-muted-foreground tracking-tight leading-tight mt-0.5 truncate">
              {detailText}
            </span>
          )}

          {showTagline && (
            <span className="text-[11px] font-medium text-primary/85 tracking-normal leading-tight mt-0.5 italic">
              {taglineText}
            </span>
          )}
        </div>
      )}

      {useWide && showTagline && (
        <span className="text-[11px] font-medium text-primary/85 tracking-normal leading-tight italic">
          {taglineText}
        </span>
      )}
    </div>
  )
}
