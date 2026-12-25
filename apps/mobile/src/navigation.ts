import type { ToggleableSectionId } from '@life-manager/shared';

// Mobile's own screen set, not desktop's ScreenId: File Manager has no phone equivalent.
export type MobileSectionId = Exclude<ToggleableSectionId, 'fileManager'>;
export type MobileScreenId = 'dashboard' | 'more' | 'settings' | MobileSectionId;

export const MOBILE_SECTIONS: MobileSectionId[] = [
  'goals',
  'calendar',
  'timeTable',
  'inbox',
  'habits',
  'review',
  'money',
  'earningWays',
  'jobs',
  'library',
  'notes',
  'mindMaps',
  'news',
  'health',
  'people',
  'entertainment',
];

export const isMobileSection = (id: string): id is MobileSectionId => (MOBILE_SECTIONS as string[]).includes(id);
