import { apiFetch } from '@/lib/api/client';

/** Fetches a CSV from the API (with the session) and saves it under `filename`. */
export async function downloadCsv(path: string, filename: string): Promise<void> {
  const text = await apiFetch<string>(path, { headers: { Accept: 'text/csv' } });
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
