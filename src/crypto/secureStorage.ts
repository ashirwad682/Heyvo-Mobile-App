/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */

export interface SecureKeyValueDriver {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

const memoryFallback = new Map<string, string>();
let customSecureDriver: SecureKeyValueDriver | null = null;

export function setSecureDriverForTests(driver: SecureKeyValueDriver | null): void {
  customSecureDriver = driver;
}

async function resolveDriver(): Promise<SecureKeyValueDriver> {
  if (customSecureDriver) return customSecureDriver;
  try {
    const SecureStore = await import('expo-secure-store');
    if (typeof SecureStore.getItemAsync === 'function') {
      return {
        getItemAsync: (k) => SecureStore.getItemAsync(k),
        setItemAsync: (k, v) =>
          SecureStore.setItemAsync(k, v, {
            keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
          }),
        deleteItemAsync: (k) => SecureStore.deleteItemAsync(k),
      };
    }
  } catch {
    // Non-native Vitest environment falls back safely to isolated memory map
  }
  return {
    getItemAsync: async (k) => memoryFallback.get(k) ?? null,
    setItemAsync: async (k, v) => {
      memoryFallback.set(k, v);
    },
    deleteItemAsync: async (k) => {
      memoryFallback.delete(k);
    },
  };
}

function isMissingEntitlementError(err: unknown): boolean {
  const code = err && typeof err === 'object' ? String((err as { code?: unknown }).code ?? '') : '';
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return code === '-34018' || msg.includes('-34018') || msg.includes('entitlement');
}

export const secureStore = {
  async getItem(key: string): Promise<string | null> {
    const driver = await resolveDriver();
    try {
      return await driver.getItemAsync(key);
    } catch (err) {
      if (isMissingEntitlementError(err)) {
        return memoryFallback.get(key) ?? null;
      }
      throw err;
    }
  },
  async setItem(key: string, value: string): Promise<void> {
    const driver = await resolveDriver();
    try {
      await driver.setItemAsync(key, value);
    } catch (err) {
      if (isMissingEntitlementError(err)) {
        memoryFallback.set(key, value);
        return;
      }
      throw err;
    }
  },
  async deleteItem(key: string): Promise<void> {
    const driver = await resolveDriver();
    try {
      await driver.deleteItemAsync(key);
    } catch (err) {
      if (isMissingEntitlementError(err)) {
        memoryFallback.delete(key);
        return;
      }
      throw err;
    }
  },
};
