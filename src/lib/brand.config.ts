/**
 * ZenTechDev white-label brand configuration.
 *
 * One place to rebrand the whole CRM per client. Every value can be
 * overridden at deploy time with NEXT_PUBLIC_BRAND_* env vars, so a
 * client instance (event planner, clinic, salon, real estate,
 * restaurant…) needs no code change — set env vars in Vercel and
 * redeploy. Colours also drive the `zentechdev` accent theme in
 * src/app/globals.css; if you change colours here, mirror them there.
 */
export const brand = {
  /** Product name shown in titles, sidebar, auth pages. */
  name: process.env.NEXT_PUBLIC_BRAND_NAME ?? "ZenTechDev CRM",
  /** Short name for tight spaces (sidebar, PWA short_name). */
  shortName: process.env.NEXT_PUBLIC_BRAND_SHORT_NAME ?? "ZenTechDev",
  /** Spoken name used in copy where needed. */
  spokenName: "ZenTech Development",
  tagline:
    process.env.NEXT_PUBLIC_BRAND_TAGLINE ??
    "WhatsApp AI booking CRM — enquiries answered 24x7, bookings in one pipeline.",
  description:
    process.env.NEXT_PUBLIC_BRAND_DESCRIPTION ??
    "ZenTechDev CRM — WhatsApp AI booking and CRM automation by ZenTech Development.",
  logo: {
    /** Square mark on olive-black (sidebar, auth, favicon source). */
    mark: process.env.NEXT_PUBLIC_BRAND_LOGO_MARK ?? "/brand/logo-mark.png",
    /** Transparent light mark for dark surfaces. */
    markTransparent: "/brand/logo-mark-transparent.png",
    /** Transparent olive mark for floral-white surfaces. */
    markOlive: "/brand/logo-mark-olive.png",
    /** Full lockup with wordmark. */
    full: process.env.NEXT_PUBLIC_BRAND_LOGO_FULL ?? "/brand/logo-full.png",
  },
  colors: {
    floralWhite: process.env.NEXT_PUBLIC_BRAND_COLOR_BG ?? "#FFFAF0",
    oliveBlack: process.env.NEXT_PUBLIC_BRAND_COLOR_INK ?? "#0B0F0D",
    olive: "#3B3C36",
    forest: "#1F2A1F",
    pine: process.env.NEXT_PUBLIC_BRAND_COLOR_PRIMARY ?? "#3E5A3F",
    sage: "#8CA98C",
    warmSand: "#D9C7A3",
    bronze: process.env.NEXT_PUBLIC_BRAND_COLOR_ACCENT ?? "#B08D57",
  },
  supportEmail:
    process.env.NEXT_PUBLIC_BRAND_SUPPORT_EMAIL ?? "zentechdevdesign@gmail.com",
  /** Niche this instance serves — informational, used in README/onboarding. */
  niche: process.env.NEXT_PUBLIC_BRAND_NICHE ?? "event-planners",
} as const;

export type Brand = typeof brand;
