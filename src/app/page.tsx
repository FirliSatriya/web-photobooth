import Link from "next/link";
import { Apple, ArrowUpRight, Camera, Gauge, Layers, QrCode, Sparkles, Users, Wifi } from "lucide-react";
import { Button, Logo, Pill } from "@/components/ui";
import { HomeHero } from "@/components/home/HomeHero";
import { FrameGallery } from "@/components/home/FrameGallery";
import { getTranslator } from "@/lib/i18n/server";
import type { MessageKey } from "@/lib/i18n/messages";

const features: Array<{ icon: typeof Camera; title: MessageKey; body: MessageKey }> = [
  { icon: Camera, title: "home.features.1.title", body: "home.features.1.body" },
  { icon: Gauge, title: "home.features.2.title", body: "home.features.2.body" },
  { icon: Layers, title: "home.features.3.title", body: "home.features.3.body" },
  { icon: Wifi, title: "home.features.4.title", body: "home.features.4.body" },
];

const steps: Array<{ n: string; title: MessageKey; body: MessageKey }> = [
  { n: "01", title: "home.steps.1.title", body: "home.steps.1.body" },
  { n: "02", title: "home.steps.2.title", body: "home.steps.2.body" },
  { n: "03", title: "home.steps.3.title", body: "home.steps.3.body" },
  { n: "04", title: "home.steps.4.title", body: "home.steps.4.body" },
];

const freePlan: MessageKey[] = [
  "home.pricing.free.item1",
  "home.pricing.free.item2",
  "home.pricing.free.item3",
  "home.pricing.free.item4",
  "home.pricing.free.item5",
];

const passPlan: MessageKey[] = [
  "home.pricing.pass.item1",
  "home.pricing.pass.item2",
  "home.pricing.pass.item3",
  "home.pricing.pass.item4",
  "home.pricing.pass.item5",
  "home.pricing.pass.item6",
];

const navItems: Array<[string, MessageKey]> = [
  ["#cara-kerja", "home.nav.how"],
  ["#frame", "home.nav.frames"],
  ["#harga", "home.nav.pricing"],
];

export default async function HomePage() {
  const { t } = await getTranslator();

  return (
    <main className="relative isolate overflow-x-clip">
      <a
        href="#cara-kerja"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-xl focus:bg-card focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:shadow-lg"
      >
        {t("home.skipToContent")}
      </a>

      <header className="relative z-10 mx-auto flex w-full max-w-7xl items-center justify-between gap-3 px-5 py-6 sm:px-8">
        <Logo />
        <nav aria-label={t("home.nav.aria")} className="hidden items-center gap-1 text-sm text-muted-foreground md:flex">
          {navItems.map(([href, label]) => (
            <a
              key={href}
              href={href}
              className="rounded-lg px-3 py-2 font-medium transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none"
            >
              {t(label)}
            </a>
          ))}
        </nav>
        <div className="flex items-center gap-2">
          <Link href="/join" className="hidden sm:block">
            <Button variant="ghost" size="sm">
              {t("home.nav.join")}
            </Button>
          </Link>
          <Link href="/create">
            <Button size="sm">
              {t("home.nav.start")}
              <ArrowUpRight className="size-4" aria-hidden />
            </Button>
          </Link>
        </div>
      </header>

      <HomeHero />

      <section id="cara-kerja" className="relative z-10 mx-auto w-full max-w-7xl scroll-mt-8 px-5 py-20 sm:px-8">
        <div className="mb-10 flex flex-wrap items-end justify-between gap-6">
          <div>
            <Pill tone="live">
              <Sparkles aria-hidden /> {t("home.how.pill")}
            </Pill>
            <h2 className="mt-4 max-w-xl text-balance text-3xl font-extrabold tracking-tight sm:text-4xl">
              {t("home.how.title")}
            </h2>
          </div>
          <p className="max-w-sm text-sm leading-relaxed text-muted-foreground">{t("home.how.body")}</p>
        </div>

        <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map((step) => (
            <li
              key={step.n}
              className="surface group relative overflow-hidden rounded-3xl p-6 transition-colors hover:border-primary/40"
            >
              <span className="font-mono text-[11px] font-bold tracking-[0.2em] text-primary">{step.n}</span>
              <h3 className="mt-3 text-lg font-bold tracking-tight">{t(step.title)}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{t(step.body)}</p>
              <div className="mt-6 h-px w-full bg-gradient-to-r from-border to-transparent" />
            </li>
          ))}
        </ol>
      </section>

      <section
        aria-label={t("home.features.aria")}
        className="relative z-10 mx-auto w-full max-w-7xl px-5 py-10 sm:px-8"
      >
        <ul className="grid gap-4 md:grid-cols-2">
          {features.map((feature) => (
            <li key={feature.title} className="surface rounded-3xl p-6 sm:p-7">
              <span className="grid size-10 place-items-center rounded-xl bg-primary/10 text-primary">
                <feature.icon className="size-5" aria-hidden />
              </span>
              <h3 className="mt-4 text-lg font-bold tracking-tight">{t(feature.title)}</h3>
              <p className="mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">{t(feature.body)}</p>
            </li>
          ))}
        </ul>
      </section>

      <FrameGallery />

      <section id="harga" className="relative z-10 mx-auto w-full max-w-7xl scroll-mt-8 px-5 py-20 sm:px-8">
        <div className="mb-10 max-w-xl">
          <Pill>{t("home.pricing.pill")}</Pill>
          <h2 className="mt-4 text-balance text-3xl font-extrabold tracking-tight sm:text-4xl">
            {t("home.pricing.title")}
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{t("home.pricing.body")}</p>
        </div>

        <div className="grid items-start gap-4 lg:grid-cols-2">
          <div className="surface rounded-3xl p-7">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-lg font-bold">{t("home.pricing.free.title")}</h3>
              <Pill>{t("home.pricing.free.price")}</Pill>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">{t("home.pricing.free.tagline")}</p>
            <ul className="mt-6 space-y-3 text-sm text-foreground/85">
              {freePlan.map((item) => (
                <li key={item} className="flex gap-2.5">
                  <span className="mt-[7px] size-1.5 shrink-0 rounded-full bg-input/60" aria-hidden />
                  {t(item)}
                </li>
              ))}
            </ul>
            <Link href="/create" className="mt-7 block">
              <Button className="w-full" size="lg" variant="secondary">
                {t("home.pricing.free.cta")}
              </Button>
            </Link>
          </div>

          <div className="surface relative overflow-hidden rounded-3xl border-primary/45 bg-gradient-to-br from-secondary via-card to-accent p-7 shadow-[0_34px_70px_-40px_var(--primary)]">
            <div className="sparkle pointer-events-none absolute inset-0 opacity-25" aria-hidden />
            <div className="shine pointer-events-none absolute inset-0 opacity-25" aria-hidden />
            <div className="relative">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-lg font-bold">{t("home.pricing.pass.title")}</h3>
                <Pill tone="pro">{t("home.pricing.pass.price")}</Pill>
              </div>
              <p className="mt-1 text-sm text-muted-foreground">{t("home.pricing.pass.tagline")}</p>
              <ul className="mt-6 space-y-3 text-sm text-foreground/90">
                {passPlan.map((item) => (
                  <li key={item} className="flex gap-2.5">
                    <span className="mt-[7px] size-1.5 shrink-0 rounded-full bg-primary" aria-hidden />
                    {t(item)}
                  </li>
                ))}
              </ul>
              <Link href="/create" className="mt-7 block">
                <Button className="w-full" size="lg">
                  {t("home.pricing.pass.cta")}
                  <ArrowUpRight className="size-4" aria-hidden />
                </Button>
              </Link>
              <p className="mt-3 text-center text-xs text-muted-foreground">{t("home.pricing.pass.note")}</p>
            </div>
          </div>
        </div>
      </section>

      <footer className="relative z-10 border-t border-border/40 px-5 py-10 sm:px-8">
        <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-2">
            <Logo />
            <p className="max-w-md text-xs leading-relaxed text-muted-foreground">{t("home.footer.note")}</p>
          </div>
          <ul className="flex flex-wrap items-center gap-5 text-xs text-muted-foreground">
            <li className="inline-flex items-center gap-1.5">
              <QrCode className="size-3.5" aria-hidden /> {t("home.footer.qr")}
            </li>
            <li className="inline-flex items-center gap-1.5">
              <Users className="size-3.5" aria-hidden /> {t("home.footer.people")}
            </li>
            <li className="inline-flex items-center gap-1.5">
              <Apple className="size-3.5" aria-hidden /> {t("home.footer.platforms")}
            </li>
          </ul>
        </div>
      </footer>
    </main>
  );
}
