'use client';

import type { StartThreadInput } from '@hongwang/shared';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Button, type ButtonProps } from '@/components/ui/button';
import { errorMessage } from '@/lib/api/client';
import { loginHref } from '@/lib/auth/next-path';
import { useSession } from '@/lib/auth/session';
import { useStartThread } from '@/lib/queries/messages';

/** "Message Ploy": opens (or creates) the thread; signed out, goes to sign-in. */
export function MessageButton({
  target,
  name,
  variant = 'outline',
  size,
  block,
  className,
  hideFor,
}: {
  target: StartThreadInput;
  /** Hidden for this user (a host on their own listing). */
  hideFor?: string;
  name: string;
  variant?: ButtonProps['variant'];
  size?: ButtonProps['size'];
  block?: boolean;
  className?: string;
}) {
  const { user } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const start = useStartThread();
  const label = `Message ${name}`;
  if (hideFor && user?.id === hideFor) return null;

  if (!user) {
    return (
      <Button asChild variant={variant} size={size} block={block} className={className}>
        <Link href={loginHref(pathname)}>{label}</Link>
      </Button>
    );
  }
  return (
    <Button
      variant={variant}
      size={size}
      block={block}
      className={className}
      loading={start.isPending}
      onClick={() =>
        start.mutate(target, {
          onSuccess: (thread) => router.push(`/inbox/${thread.id}`),
          onError: (err) => toast.error(errorMessage(err, 'Couldn’t open the conversation. Please try again.')),
        })
      }
    >
      {label}
    </Button>
  );
}
