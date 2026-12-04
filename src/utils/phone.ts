/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import { parsePhoneNumberFromString } from 'libphonenumber-js';

export const COUNTRY_CODES = [
  { code: '+91', label: 'India (+91)' },
  { code: '+1', label: 'US / CA (+1)' },
  { code: '+44', label: 'UK (+44)' },
  { code: '+61', label: 'Australia (+61)' },
  { code: '+49', label: 'Germany (+49)' },
  { code: '+33', label: 'France (+33)' },
  { code: '+81', label: 'Japan (+81)' },
  { code: '+65', label: 'Singapore (+65)' },
  { code: '+971', label: 'UAE (+971)' },
  { code: '+55', label: 'Brazil (+55)' },
  { code: '+234', label: 'Nigeria (+234)' },
  { code: '+27', label: 'South Africa (+27)' },
] as const;

export function normalizeToE164(countryCode: string, nationalNumber: string): string | null {
  const raw = nationalNumber.trim();
  if (raw.startsWith('+')) {
    const parsedDirect = parsePhoneNumberFromString(raw);
    if (parsedDirect && parsedDirect.isValid()) return parsedDirect.number;
  }
  const dial = countryCode.trim().startsWith('+')
    ? countryCode.trim()
    : `+${countryCode.trim().replace(/\D/g, '')}`;
  const digits = raw.replace(/\D/g, '');
  if (!digits) return null;
  const parsed = parsePhoneNumberFromString(`${dial}${digits}`);
  if (!parsed || !parsed.isValid()) return null;
  return parsed.number;
}

export function sanitizeNationalDigits(value: string): string {
  return value.replace(/\D/g, '').slice(0, 15);
}

export function sanitize10DigitPhone(value: string): string {
  let cleaned = value.trim();
  if (cleaned.startsWith('+')) {
    for (const c of COUNTRY_CODES) {
      if (cleaned.startsWith(c.code)) {
        cleaned = cleaned.slice(c.code.length);
        break;
      }
    }
  }
  const digits = cleaned.replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('0')) {
    return digits.slice(1);
  }
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  return digits.slice(0, 10);
}

export function isValid10DigitPhone(value: string): boolean {
  return /^\d{10}$/.test(value.replace(/\D/g, ''));
}

export function getDefaultCountryCodeFromPhone(phoneNumber?: string | null): string {
  const raw = phoneNumber?.trim();
  if (!raw) return '+91';
  const parsed = parsePhoneNumberFromString(raw.startsWith('+') ? raw : `+${raw}`);
  if (parsed?.countryCallingCode) {
    return `+${parsed.countryCallingCode}`;
  }
  const matched = COUNTRY_CODES.slice()
    .sort((a, b) => b.code.length - a.code.length)
    .find((entry) => raw.startsWith(entry.code));
  return matched?.code ?? '+91';
}

export function resolvePhoneInput(
  currentCountryCode: string,
  rawValue: string,
): { countryCode: string; nationalDigits: string } {
  const trimmed = rawValue.trim();
  if (trimmed.startsWith('+')) {
    const compact = `+${trimmed.slice(1).replace(/\D/g, '')}`;
    const parsed = parsePhoneNumberFromString(compact);
    if (parsed?.countryCallingCode) {
      const callingCode = `+${parsed.countryCallingCode}`;
      return {
        countryCode: callingCode,
        nationalDigits: sanitizeNationalDigits(String(parsed.nationalNumber || '')),
      };
    }
    const matchedDial = COUNTRY_CODES.slice()
      .sort((a, b) => b.code.length - a.code.length)
      .find((entry) => compact.startsWith(entry.code));
    if (matchedDial) {
      return {
        countryCode: matchedDial.code,
        nationalDigits: sanitizeNationalDigits(compact.slice(matchedDial.code.length)),
      };
    }
  }
  return {
    countryCode: currentCountryCode,
    nationalDigits: sanitizeNationalDigits(rawValue),
  };
}
