/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import React from 'react';
import { Redirect } from 'expo-router';
import { AccountProfileView } from '../src/components/AccountProfileView';
import { useAuthStore } from '../src/store/useAuthStore';

export default function AccountScreen() {
  const isHydrated = useAuthStore((s) => s.isHydrated);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);

  if (!isHydrated) return null;
  if (!isAuthenticated) return <Redirect href="/(auth)/welcome" />;

  return <AccountProfileView />;
}
