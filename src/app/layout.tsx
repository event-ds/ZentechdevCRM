import type { Metadata, Viewport } from "next";
import { NextIntlClientProvider } from 'next-intl';
import { getLocale, getMessages, getTranslations } from 'next-intl/server';
import { Inter, Manrope } from "next/font/google";
import { brand } from "@/lib/brand.config";
import Script from "next/script";
import "./globals.css";
import { ThemeProvider } from "@/hooks/use-theme";
import { ThemedToaster } from "@/components/themed-toaster";
import { AppSplash } from "@/components/pwa/app-splash";
import { InstallPrompt } from "@/components/pwa/install-prompt";
import { PortraitLock } from "@/components/pwa/portrait-lock";
import { ServiceWorkerRegistration } from "@/components/pwa/service-worker-registration";
import {
  DEFAULT_MODE,
  DEFAULT_THEME,
  MODE_STORAGE_KEY,
  MODES,
  STORAGE_KEY,
  THEME_IDS,
} from "@/lib/themes";

const inter = Inter({
  variable: "--font-sans",
  subsets: ["latin"],
});

const manrope = Manrope({
  variable: "--font-heading",
  subsets: ["latin"],
  display: "swap",
  preload: false,
});

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Metadata");
  return {
    ...metadata,
    description: t("description"),
  };
}

const metadata: Metadata = {
  title: {
    default: brand.name,
    template: `%s — ${brand.name}`,
  },
  manifest: "/manifest.webmanifest",
  applicationName: brand.name,
  // Installed-PWA behaviour on iOS: standalone launch, home-screen
  // title, black status bar (matches the Obsidian theme colour; the
  // translucent variant would overlay content under the notch), and
  // branded startup images so launch isn't a blank white screen.
  // Splash PNGs live in public/brand/splash (Obsidian + logo mark).
  appleWebApp: {
    capable: true,
    title: brand.shortName,
    statusBarStyle: "black",
    startupImage: [
      {
        url: "/brand/splash/apple-splash-1290x2796.png?v=3",
        media:
          "(device-width: 430px) and (device-height: 932px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)",
      },
      {
        url: "/brand/splash/apple-splash-1179x2556.png?v=3",
        media:
          "(device-width: 393px) and (device-height: 852px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)",
      },
      {
        url: "/brand/splash/apple-splash-1170x2532.png?v=3",
        media:
          "(device-width: 390px) and (device-height: 844px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)",
      },
      {
        url: "/brand/splash/apple-splash-1284x2778.png?v=3",
        media:
          "(device-width: 428px) and (device-height: 926px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)",
      },
      {
        url: "/brand/splash/apple-splash-1242x2688.png?v=3",
        media:
          "(device-width: 414px) and (device-height: 896px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)",
      },
      {
        url: "/brand/splash/apple-splash-828x1792.png?v=3",
        media:
          "(device-width: 414px) and (device-height: 896px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)",
      },
      {
        url: "/brand/splash/apple-splash-750x1334.png?v=3",
        media:
          "(device-width: 375px) and (device-height: 667px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)",
      },
      {
        url: "/brand/splash/apple-splash-2048x2732.png?v=3",
        media:
          "(device-width: 1024px) and (device-height: 1366px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)",
      },
      {
        url: "/brand/splash/apple-splash-1668x2388.png?v=3",
        media:
          "(device-width: 834px) and (device-height: 1194px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)",
      },
      {
        url: "/brand/splash/apple-splash-1536x2048.png?v=3",
        media:
          "(device-width: 768px) and (device-height: 1024px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)",
      },
    ],
  },
  other: {
    // Next emits the modern `mobile-web-app-capable`; older iOS
    // Safari only honours the apple-prefixed name for standalone.
    "apple-mobile-web-app-capable": "yes",
  },
  robots: {
    index: false,
    follow: false,
  },
  icons: {
    icon: [{ url: "/brand/icon-192.png?v=3" }],
    apple: [{ url: "/brand/apple-touch-icon.png?v=3" }],
  },
  formatDetection: {
    email: false,
    address: false,
    telephone: false,
  },
};

export const viewport: Viewport = {
  themeColor: brand.colors.oliveBlack,
  colorScheme: "dark",
  // Edge-to-edge in standalone mode; components that sit against the
  // screen edge pad with env(safe-area-inset-*) themselves.
  viewportFit: "cover",
};

// Inline boot script — runs before React hydrates so the user's
// chosen accent (data-theme) AND mode (data-mode) are on the <html>
// element before first paint. Without this every page load flashes
// the server-rendered defaults for a frame before the React tree
// mounts and applies the picked values.
//
// Kept dependency-free (no imports, no JSX) — must be a string the
// browser can run as a single <script>. Knowledge of valid ids is
// sourced from the THEME_IDS / MODES constants so adding one doesn't
// silently break the boot path.
const THEME_BOOT_SCRIPT = `
(function(){
  var d = document.documentElement;
  try {
    var THEME_KEY = ${JSON.stringify(STORAGE_KEY)};
    var THEME_DEFAULT = ${JSON.stringify(DEFAULT_THEME)};
    var THEMES = ${JSON.stringify(THEME_IDS)};
    var savedTheme = localStorage.getItem(THEME_KEY);
    d.dataset.theme = THEMES.indexOf(savedTheme) !== -1 ? savedTheme : THEME_DEFAULT;

    var MODE_KEY = ${JSON.stringify(MODE_STORAGE_KEY)};
    var MODE_DEFAULT = ${JSON.stringify(DEFAULT_MODE)};
    var MODES = ${JSON.stringify(MODES)};
    var savedMode = localStorage.getItem(MODE_KEY);
    d.dataset.mode = MODES.indexOf(savedMode) !== -1 ? savedMode : MODE_DEFAULT;
  } catch (_e) {
    d.dataset.theme = ${JSON.stringify(DEFAULT_THEME)};
    d.dataset.mode = ${JSON.stringify(DEFAULT_MODE)};
  }
})();
`;

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const locale = await getLocale();
  const allMessages = await getMessages();
  // Server-only namespaces never reach the browser: Api/Validation/
  // LibErrors/Starter* are used by API routes & seeders only (verified
  // no useTranslations() call sites). Dropping them cuts ~28KB from
  // every page's inline RSC payload.
  const {
    Api: _api,
    Validation: _validation,
    LibErrors: _libErrors,
    StarterFlows: _starterFlows,
    StarterAutomations: _starterAutomations,
    Metadata: _metadata,
    ...messages
  } = allMessages as Record<string, unknown>;

  return (
    <html
      lang={locale}
      data-theme={DEFAULT_THEME}
      data-mode={DEFAULT_MODE}
      className={`${inter.variable} ${manrope.variable} h-full antialiased`}
      // The `theme-boot` script below rewrites `data-theme` and
      // `data-mode` on <html> from localStorage before React hydrates,
      // so for any non-default choice the client DOM intentionally
      // differs from the server-rendered defaults. suppressHydration-
      // Warning silences the expected mismatch — it only applies to
      // this element's own attributes, so genuine mismatches in
      // children still surface.
      suppressHydrationWarning
    >
      <head>
        {/* Critical first-paint background: Obsidian before any CSS
            loads, so installed-app launch never flashes white behind
            the black logo square. Matches manifest background_color
            and the AppSplash screen for a seamless handover. */}
        <style
          id="ztd-critical-bg"
          dangerouslySetInnerHTML={{
            __html:
              "html,body{background:#0B0F0D;color-scheme:dark}",
          }}
        />
        <Script
          id="theme-boot"
          strategy="beforeInteractive"
          dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }}
        />
      </head>
      <body className="min-h-full bg-background text-foreground font-sans">
        <NextIntlClientProvider messages={messages} locale={locale}>
          <ThemeProvider>
            <AppSplash />
            <PortraitLock />
            {children}
            <InstallPrompt />
            <ServiceWorkerRegistration />
            <ThemedToaster />
          </ThemeProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
