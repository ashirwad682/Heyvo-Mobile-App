/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import { create } from 'zustand';
import {
  cancelOngoingUpdateDownload,
  startAppUpdateInstall,
  type InstallStep,
} from '../services/appUpdateInstaller';
import {
  checkForAppUpdate,
  dismissOptionalUpdateVersion,
  getInstalledAppVersion,
  type AvailableAppUpdate,
  type InstalledVersionInfo,
} from '../services/appUpdateService';

interface AppUpdateState {
  installed: InstalledVersionInfo;
  availableUpdate: AvailableAppUpdate | null;
  modalVisible: boolean;
  checking: boolean;
  lastCheckedAt: number | null;
  installStep: InstallStep;
  installProgress: number;
  installMessage: string | null;
  errorMessage: string | null;

  checkUpdates: (options?: { force?: boolean; openIfAvailable?: boolean }) => Promise<boolean>;
  openUpdateModal: () => void;
  dismissLater: () => Promise<void>;
  startInstall: () => Promise<void>;
  cancelInstall: () => Promise<void>;
}

export const useAppUpdateStore = create<AppUpdateState>((set, get) => ({
  installed: getInstalledAppVersion(),
  availableUpdate: null,
  modalVisible: false,
  checking: false,
  lastCheckedAt: null,
  installStep: 'idle',
  installProgress: 0,
  installMessage: null,
  errorMessage: null,

  checkUpdates: async (options) => {
    if (get().checking) return Boolean(get().availableUpdate);
    set({ checking: true, errorMessage: null });
    try {
      const res = await checkForAppUpdate({ force: options?.force });
      const shouldShowModal =
        res.updateAvailable &&
        Boolean(res.update) &&
        (Boolean(options?.openIfAvailable) || res.update!.isMandatory || !res.dismissed);

      set({
        installed: res.installed,
        availableUpdate: res.update,
        lastCheckedAt: Date.now(),
        modalVisible: shouldShowModal ? true : get().modalVisible,
      });
      return res.updateAvailable;
    } catch (err) {
      if (options?.force) {
        set({
          errorMessage: err instanceof Error ? err.message : 'Unable to check for updates.',
        });
      }
      return false;
    } finally {
      set({ checking: false });
    }
  },

  openUpdateModal: () => {
    if (get().availableUpdate) {
      set({ modalVisible: true, errorMessage: null });
    }
  },

  dismissLater: async () => {
    const update = get().availableUpdate;
    if (update?.isMandatory) return;
    await cancelOngoingUpdateDownload();
    if (update) {
      await dismissOptionalUpdateVersion(update.latestVersion);
    }
    set({
      modalVisible: false,
      installStep: 'idle',
      installProgress: 0,
      installMessage: null,
      errorMessage: null,
    });
  },

  startInstall: async () => {
    const update = get().availableUpdate;
    if (!update) return;
    set({ errorMessage: null });
    try {
      await startAppUpdateInstall(update, (p) => {
        set({
          installStep: p.step,
          installProgress: p.progress,
          installMessage: p.message,
        });
      });
    } catch (err) {
      set({
        installStep: 'error',
        errorMessage: err instanceof Error ? err.message : 'Failed to install update.',
      });
    }
  },

  cancelInstall: async () => {
    await cancelOngoingUpdateDownload();
    set({
      installStep: 'idle',
      installProgress: 0,
      installMessage: null,
    });
  },
}));
