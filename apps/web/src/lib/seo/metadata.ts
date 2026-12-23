import type { Metadata } from 'next';
import sharePicture from '@/app/share.png';

export const SITE_NAME = 'Hongwang';

const defaultPicture = { url: sharePicture.src, width: sharePicture.width, height: sharePicture.height, alt: 'A blue enamel sign that says ห้องว่าง, room free' };

/**
 * For every page that search engines may list: its title and description, its main address (so links
 * with dates or filters count as the same page) and its link preview.
 */
export function pageMetadata({
  title,
  description,
  path,
  picture,
  listed = true,
}: {
  title: string;
  description: string;
  path: string;
  picture?: { url: string; alt: string } | null;
  listed?: boolean;
}): Metadata {
  return {
    title,
    description,
    ...(listed ? { alternates: { canonical: path } } : { robots: { index: false, follow: true } }),
    openGraph: { type: 'website', siteName: SITE_NAME, url: path, title, description, images: [picture ?? defaultPicture] },
    twitter: { card: 'summary_large_image' },
  };
}
