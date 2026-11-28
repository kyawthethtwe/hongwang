import { SiteHeader } from '@/components/layout/site-header';

/** Inbox (design B3): header, then the inbox filling the rest of the screen. No footer. */
export default function InboxLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-dvh flex-col bg-surface">
      <SiteHeader />
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
    </div>
  );
}
