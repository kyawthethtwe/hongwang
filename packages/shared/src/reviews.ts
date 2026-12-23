import { addDays, type IsoDate } from './dates';

/** Double-blind reviews (design B4): rules shared by the API and the web app. */

export const REVIEW_WINDOW_DAYS = 14;
/** The last reminder goes out this many days before the window closes. */
export const REVIEW_REMINDER_DAYS_BEFORE = 3;

export const REVIEW_ROLES = ['guest', 'host'] as const;
export type ReviewRole = (typeof REVIEW_ROLES)[number];

/** Guests rate the stay (design B4); hosts rate the guest. */
export const GUEST_REVIEW_CATEGORIES = ['cleanliness', 'accuracy', 'location', 'communication', 'value'] as const;
export const HOST_REVIEW_CATEGORIES = ['cleanliness', 'communication', 'house_rules'] as const;
export const REVIEW_CATEGORIES = ['cleanliness', 'accuracy', 'location', 'communication', 'value', 'house_rules'] as const;
export type ReviewCategory = (typeof REVIEW_CATEGORIES)[number];

export const REVIEW_CATEGORY_LABELS: Record<ReviewCategory, string> = {
  cleanliness: 'Cleanliness',
  accuracy: 'Accuracy of the listing',
  location: 'Location',
  communication: 'Communication',
  value: 'Value',
  house_rules: 'Respect for house rules',
};

export const reviewCategoriesFor = (role: ReviewRole): readonly ReviewCategory[] =>
  role === 'guest' ? GUEST_REVIEW_CATEGORIES : HOST_REVIEW_CATEGORIES;

/** The last day reviews can be written: check-out + 14 days. */
export const reviewLastDay = (checkOut: IsoDate): IsoDate => addDays(checkOut, REVIEW_WINDOW_DAYS);

/** When the window closes: midnight after the last day, Bangkok time. */
export const reviewClosesAt = (checkOut: IsoDate): Date => new Date(`${addDays(checkOut, REVIEW_WINDOW_DAYS + 1)}T00:00:00+07:00`);
