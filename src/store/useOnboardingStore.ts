/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import type { OnboardingStatus, UserSelfProfile } from '@aevra/shared';
import { create } from 'zustand';
import { getMeta, setMeta } from '../crypto/keystore';
import { api } from '../services/api';
import { registerMobileSessionCleanup } from '../services/sessionCleanup';
import { useAuthStore } from './useAuthStore';

export interface MobileTourStep {
  id: string;
  category: string;
  title: string;
  description: string;
  highlights: string[];
  route: string;
}

export const MOBILE_PRODUCT_TOUR_STEPS: MobileTourStep[] = [
  {
    id: 'home-navigation',
    category: 'Home & Navigation',
    title: 'Your HEYVO Navigation',
    description:
      'Switch cleanly between Encrypted Chats, Call Logs, Profile, and Settings from the bottom glass bar.',
    highlights: [
      'Chats badge shows real-time unread message counts across conversations.',
      'Calls tracks all incoming, outgoing, missed, and completed calls.',
      'Active audio/video calls stay live when navigating between tabs.',
    ],
    route: '/(tabs)/chats',
  },
  {
    id: 'contacts-search',
    category: 'Contacts & Discovery',
    title: 'Find Contacts & Filter Chats',
    description:
      'Search existing chats or type any @username or phone number to start an encrypted session.',
    highlights: [
      'Switch between All and Unread conversation filters with one tap.',
      'Use Find People to look up HEYVO users or optionally search local address book contacts.',
      'Draft messages are preserved automatically per conversation.',
    ],
    route: '/(tabs)/chats',
  },
  {
    id: 'messaging-features',
    category: 'Chat & Messaging',
    title: 'End-to-End Encrypted Chats',
    description:
      'Every text, voice note, and attachment encrypts locally with X3DH + Double Ratchet before leaving your phone.',
    highlights: [
      'Grey ticks indicate Sent/Delivered; sky-blue ticks confirm Seen.',
      'Long-press any message to Reply, Forward, Edit (within 5 min), Copy, Delete, or inspect Info.',
      'Offline messages queue safely in SQLite and sync automatically when reconnected.',
    ],
    route: '/(tabs)/chats',
  },
  {
    id: 'audio-video-calling',
    category: 'Audio & Video Calling',
    title: 'Cross-Platform Calling & Floating PiP',
    description:
      'Call Android, iOS, and Web users seamlessly with DTLS-SRTP media, Bluetooth routing, screen share, and PiP.',
    highlights: [
      'Tap the small video tile anytime to swap between caller and recipient views.',
      'Minimize calls into floating dual-video PiP while continuing to text.',
      'Temporary Wi-Fi to mobile-data drops recover within the 15s reconnect window.',
    ],
    route: '/(tabs)/calls',
  },
  {
    id: 'privacy-security',
    category: 'Privacy & Security',
    title: 'App Lock, Safety Numbers & Privacy',
    description:
      'Protect your vault with Face ID, Fingerprint, Device Passcode, or custom PIN and verify contact keys.',
    highlights: [
      'Control Online, Last Seen, and Read Receipts privacy independently.',
      'Enable Disappearing Messages timers per chat or block unwanted contacts.',
    ],
    route: '/(tabs)/settings',
  },
];

function storageKey(userId: string): string {
  return `heyvo_mobile_onboarding_v1_${userId}`;
}

async function readLocalOnboarding(
  userId: string,
): Promise<{ status: OnboardingStatus; step: number } | null> {
  try {
    const raw = await getMeta(storageKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { status?: OnboardingStatus; step?: number };
    if (
      parsed.status &&
      ['not_started', 'in_progress', 'completed', 'skipped'].includes(parsed.status)
    ) {
      return {
        status: parsed.status,
        step: typeof parsed.step === 'number' ? parsed.step : 0,
      };
    }
  } catch {
    // Ignore local storage errors
  }
  return null;
}

async function persistOnboardingState(status: OnboardingStatus, step: number): Promise<void> {
  const userId = useAuthStore.getState().user?.id;
  if (userId) {
    try {
      await setMeta(storageKey(userId), JSON.stringify({ status, step }));
    } catch {
      // Ignore local storage errors
    }
  }
  try {
    await api.patch('/users/me/onboarding', { status, step });
  } catch {
    // Offline/local fallback remains persisted
  }
}

interface OnboardingState {
  status: OnboardingStatus;
  currentStepIndex: number;
  tourOpen: boolean;
  hydratedUserId: string | null;

  syncFromUser: (user: UserSelfProfile | null) => Promise<void>;
  startTour: (stepIndex?: number) => void;
  nextStep: () => void;
  prevStep: () => void;
  goToStep: (stepIndex: number) => void;
  skipTour: () => void;
  finishTour: () => void;
  applyRemoteSync: (status: OnboardingStatus, step: number) => void;
  reset: () => void;
}

export const useOnboardingStore = create<OnboardingState>((set, get) => ({
  status: 'not_started',
  currentStepIndex: 0,
  tourOpen: false,
  hydratedUserId: null,

  syncFromUser: async (user) => {
    if (!user) {
      get().reset();
      return;
    }
    if (get().hydratedUserId === user.id) return;

    const local = await readLocalOnboarding(user.id);
    const serverStatus = user.onboardingStatus;
    const serverStep = user.onboardingStep ?? 0;

    const effectiveStatus: OnboardingStatus = serverStatus ?? local?.status ?? 'not_started';
    const effectiveStep = Math.max(
      0,
      Math.min(
        MOBILE_PRODUCT_TOUR_STEPS.length - 1,
        serverStatus ? serverStep : (local?.step ?? 0),
      ),
    );

    set({
      hydratedUserId: user.id,
      status: effectiveStatus,
      currentStepIndex: effectiveStep,
      tourOpen: effectiveStatus === 'not_started',
    });
  },

  startTour: (stepIndex = 0) => {
    const safeIdx = Math.max(0, Math.min(MOBILE_PRODUCT_TOUR_STEPS.length - 1, stepIndex));
    set({
      tourOpen: true,
      status: 'in_progress',
      currentStepIndex: safeIdx,
    });
    void persistOnboardingState('in_progress', safeIdx);
  },

  nextStep: () => {
    const nextIdx = get().currentStepIndex + 1;
    if (nextIdx >= MOBILE_PRODUCT_TOUR_STEPS.length) {
      get().finishTour();
      return;
    }
    set({ currentStepIndex: nextIdx, status: 'in_progress' });
    void persistOnboardingState('in_progress', nextIdx);
  },

  prevStep: () => {
    const prevIdx = Math.max(0, get().currentStepIndex - 1);
    set({ currentStepIndex: prevIdx, status: 'in_progress' });
    void persistOnboardingState('in_progress', prevIdx);
  },

  goToStep: (stepIndex) => {
    const safeIdx = Math.max(0, Math.min(MOBILE_PRODUCT_TOUR_STEPS.length - 1, stepIndex));
    set({ tourOpen: true, status: 'in_progress', currentStepIndex: safeIdx });
    void persistOnboardingState('in_progress', safeIdx);
  },

  skipTour: () => {
    const step = get().currentStepIndex;
    set({ tourOpen: false, status: 'skipped' });
    void persistOnboardingState('skipped', step);
  },

  finishTour: () => {
    const lastIdx = MOBILE_PRODUCT_TOUR_STEPS.length - 1;
    set({ tourOpen: false, status: 'completed', currentStepIndex: lastIdx });
    void persistOnboardingState('completed', lastIdx);
  },

  applyRemoteSync: (status, step) => {
    const safeStep = Math.max(0, Math.min(MOBILE_PRODUCT_TOUR_STEPS.length - 1, step));
    set((s) => ({
      status,
      currentStepIndex: safeStep,
      tourOpen: status === 'completed' || status === 'skipped' ? false : s.tourOpen,
    }));
    const userId = useAuthStore.getState().user?.id;
    if (userId) {
      void Promise.resolve(setMeta(storageKey(userId), JSON.stringify({ status, step: safeStep }))).catch(() => undefined);
    }
  },

  reset: () => {
    set({
      status: 'not_started',
      currentStepIndex: 0,
      tourOpen: false,
      hydratedUserId: null,
    });
  },
}));

registerMobileSessionCleanup(() => {
  useOnboardingStore.getState().reset();
});
