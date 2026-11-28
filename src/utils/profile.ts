/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */

export interface DisplayProfileLike {
  username?: string | null;
  displayName?: string | null;
}

export function getPrimaryDisplayName(
  profile?: DisplayProfileLike | null,
  fallback = 'HEYVO User',
): string {
  const custom = profile?.displayName?.trim();
  if (custom) return custom;
  const handle = profile?.username?.trim();
  if (handle) return handle;
  return fallback;
}

export function getAtHandle(profile?: DisplayProfileLike | null): string {
  const handle = profile?.username?.trim().replace(/^@+/, '');
  return handle ? `@${handle}` : '';
}

export function getAvatarInitials(profile?: DisplayProfileLike | null): string {
  const custom = profile?.displayName?.trim();
  if (custom) {
    const words = custom.split(/\s+/).filter(Boolean);
    if (words.length >= 2) {
      return `${words[0][0]}${words[1][0]}`.toUpperCase();
    }
    return custom.slice(0, 2).toUpperCase();
  }
  const handle = profile?.username?.trim().replace(/^@+/, '') ?? '';
  if (!handle) return 'HV';
  return handle.slice(0, 2).toUpperCase();
}
