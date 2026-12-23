import { PageTitle } from '@/components/ui/surfaces';

/** The terms and privacy pages: one readable column. Numbers come from `@hongwang/shared`, so they match what the app does. */
export function LegalPage({ title, updated, intro, children }: { title: string; updated: string; intro: string; children: React.ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-[760px] flex-col gap-8 px-4 pt-8 pb-16 sm:px-6 sm:pt-12">
      <header className="flex flex-col gap-3">
        <PageTitle>{title}</PageTitle>
        <p className="m-0 text-sm text-muted">Last updated {updated}</p>
        <p className="m-0 text-lg text-ink-2">{intro}</p>
      </header>
      {children}
    </main>
  );
}

export function LegalSection({ title, points }: { title: string; points: React.ReactNode[] }) {
  return (
    <section className="border-t border-line pt-6">
      <h2 className="m-0 mb-3 font-display text-xl font-medium">{title}</h2>
      <ul className="m-0 flex max-w-[68ch] list-disc flex-col gap-2 pl-5 marker:text-brand">
        {points.map((p, i) => (
          <li key={i} className="pl-1">
            {p}
          </li>
        ))}
      </ul>
    </section>
  );
}
