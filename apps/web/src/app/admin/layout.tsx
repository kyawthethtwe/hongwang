import { AdminShell } from '@/components/admin/admin-shell';

/** Admin console (design D1). Admins only: the shell's gate here, CASL in the API. */
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <AdminShell>{children}</AdminShell>;
}
