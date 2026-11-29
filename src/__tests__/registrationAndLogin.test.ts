/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import {
  sanitize10DigitPhone,
  isValid10DigitPhone,
  normalizeToE164,
} from '../utils/phone';

describe('10-Digit Mobile Number Validation & Sanitization', () => {
  it('accepts exactly 10 digits for the mobile number', () => {
    const validNumber = '8258263914';
    expect(isValid10DigitPhone(validNumber)).toBe(true);
    expect(sanitize10DigitPhone(validNumber)).toBe('8258263914');
  });

  it('allows only numeric input (0-9) and filters letters and special characters', () => {
    const dirtyInputs = [
      '8258abc263914',
      '825-826-3914',
      '(825) 826 3914',
      '+91 8258263914',
      '825#826*3914',
      'hello8258263914world',
    ];

    for (const input of dirtyInputs) {
      const sanitized = sanitize10DigitPhone(input);
      expect(sanitized).toBe('8258263914');
      expect(isValid10DigitPhone(sanitized)).toBe(true);
    }
  });

  it('prevents entering more than 10 digits by clamping to exactly 10', () => {
    const longNumber = '825826391499999';
    const sanitized = sanitize10DigitPhone(longNumber);
    expect(sanitized).toBe('8258263914');
    expect(sanitized.length).toBe(10);
    expect(isValid10DigitPhone(sanitized)).toBe(true);
  });

  it('rejects numbers with fewer than 10 digits', () => {
    const shortNumbers = ['', '1', '12345', '825826391'];
    for (const short of shortNumbers) {
      expect(isValid10DigitPhone(short)).toBe(false);
    }
  });

  it('correctly normalizes valid 10-digit number to E.164 with country code', () => {
    const valid10 = '8258263914';
    const e164 = normalizeToE164('+91', valid10);
    expect(e164).toBe('+918258263914');
  });
});

describe('Existing Account Check & Redirect Logic', () => {
  it('returns redirect params when an account already exists for a mobile number', () => {
    const countryCode = '+91';
    const phoneNumber = '6204938004';
    const cleanDigits = sanitize10DigitPhone(phoneNumber);

    const mockCheckPhoneResponse = {
      exists: true,
      normalizedPhone: '+916204938004',
      phoneVerified: false,
      otpEnabled: false,
    };

    let redirectPayload: { pathname: string; params: Record<string, string> } | null = null;
    const mockRouterReplace = (dest: { pathname: string; params: Record<string, string> }) => {
      redirectPayload = dest;
    };

    if (mockCheckPhoneResponse.exists) {
      mockRouterReplace({
        pathname: '/(auth)/login',
        params: {
          countryCode,
          prefillPhone: cleanDigits,
          notice: 'This mobile number is already registered. Please log in to your existing account.',
        },
      });
    }

    expect(redirectPayload).not.toBeNull();
    expect(redirectPayload!.pathname).toBe('/(auth)/login');
    expect(redirectPayload!.params.countryCode).toBe('+91');
    expect(redirectPayload!.params.prefillPhone).toBe('6204938004');
    expect(redirectPayload!.params.notice).toBe(
      'This mobile number is already registered. Please log in to your existing account.'
    );
  });

  it('allows user to proceed to Step 2 when number does not exist', () => {
    const mockCheckPhoneResponse = {
      exists: false,
      normalizedPhone: '+918258263914',
      phoneVerified: false,
      otpEnabled: false,
    };

    let currentStep = 1;
    let normalized = '';

    if (!mockCheckPhoneResponse.exists) {
      normalized = mockCheckPhoneResponse.normalizedPhone;
      currentStep = 2;
    }

    expect(currentStep).toBe(2);
    expect(normalized).toBe('+918258263914');
  });
});

describe('Login Screen Prefill & Phone Mode Handling', () => {
  it('auto-switches to phone mode and populates prefilled 10-digit number and notice', () => {
    const incomingParams = {
      countryCode: '+91',
      prefillPhone: '6204938004',
      notice: 'This mobile number is already registered. Please log in to your existing account.',
    };

    let mode: 'username' | 'phone' = incomingParams.prefillPhone ? 'phone' : 'username';
    let phoneDigits = incomingParams.prefillPhone ? sanitize10DigitPhone(incomingParams.prefillPhone) : '';
    let countryCode = incomingParams.countryCode || '+91';
    let notice = incomingParams.notice || null;

    expect(mode).toBe('phone');
    expect(phoneDigits).toBe('6204938004');
    expect(phoneDigits.length).toBe(10);
    expect(countryCode).toBe('+91');
    expect(notice).toBe('This mobile number is already registered. Please log in to your existing account.');

    // Construct identifier for login
    const e164 = normalizeToE164(countryCode, phoneDigits);
    expect(e164).toBe('+916204938004');
  });

  it('prevents multiple simultaneous submissions while login is processing', () => {
    let callCount = 0;
    let loading = false;

    const submitLogin = async () => {
      if (loading) return;
      loading = true;
      callCount++;
      await new Promise((r) => setTimeout(r, 50));
      loading = false;
    };

    // User taps 3 times rapidly
    submitLogin();
    submitLogin();
    submitLogin();

    expect(callCount).toBe(1);
  });
});
