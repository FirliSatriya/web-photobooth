import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import { ThemeProvider } from "@/components/theme-provider";
import { QueryProvider } from "@/components/providers/query-provider";
import { I18nProvider } from "@/lib/i18n/provider";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { Toaster } from "@/components/ui/sonner";
import { HTML_LANG, LOCALE_COOKIE, createTranslator, normalizeLocale } from "@/lib/i18n/config";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const store = await cookies();
  const locale = normalizeLocale(store.get(LOCALE_COOKIE)?.value);
  const t = createTranslator(locale);
  return {
    metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"),
    title: t("meta.title"),
    description: t("meta.description"),
    applicationName: "FirTwoAll Photobooth",
    keywords: ["photobooth", "webrtc", "photo strip", "firtwoall", "boomerang"],
    openGraph: {
      title: "FirTwoAll Photobooth",
      description: t("meta.ogDescription"),
      type: "website",
    },
  };
}

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fffafd" },
    { media: "(prefers-color-scheme: dark)", color: "#241426" },
  ],
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const store = await cookies();
  const locale = normalizeLocale(store.get(LOCALE_COOKIE)?.value);

  return (
    <html lang={HTML_LANG[locale]} suppressHydrationWarning>
      <body className="min-h-dvh antialiased">
        <QueryProvider>
          <I18nProvider initialLocale={locale}>
            <ThemeProvider>
              {children}
              <LocaleSwitcher />
              <Toaster position="top-center" closeButton className="font-sans" />
            </ThemeProvider>
          </I18nProvider>
        </QueryProvider>
      </body>
    </html>
  );
}
