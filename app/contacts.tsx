/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import React, { useMemo, useState } from 'react';
import {
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Contacts from 'expo-contacts';
import { Redirect, useRouter } from 'expo-router';
import { MessageSquare, Phone, ShieldCheck, UserPlus, Video } from 'lucide-react-native';
import type { UserPublicProfile } from '@aevra/shared';
import {
  AvatarBadge,
  GlassBackground,
  GlassCard,
  GlassInput,
  PrimaryButton,
  ScreenHeader,
  SecondaryButton,
} from '../src/components/GlassPrimitives';
import { ContactLookupSkeleton } from '../src/components/SkeletonPrimitives';
import { api, ApiError } from '../src/services/api';
import { useAuthStore } from '../src/store/useAuthStore';
import { useCallStore } from '../src/store/useCallStore';
import { useChatStore } from '../src/store/useChatStore';
import { useThemeStore } from '../src/store/useThemeStore';
import { useResponsiveLayout } from '../src/theme/responsive';
import {
  COUNTRY_CODES,
  getDefaultCountryCodeFromPhone,
  resolvePhoneInput,
  sanitizeNationalDigits,
} from '../src/utils/phone';
import { RADII, SPACING } from '../src/theme/tokens';

export default function ContactsScreen() {
  const router = useRouter();
  const isHydrated = useAuthStore((s) => s.isHydrated);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const me = useAuthStore((s) => s.user);
  const palette = useThemeStore((s) => s.palette);
  const layout = useResponsiveLayout();
  const openOrCreateConversation = useChatStore((s) => s.openOrCreateConversation);
  const initiateCall = useCallStore((s) => s.initiateCall);

  const [mode, setMode] = useState<'username' | 'phone'>('username');
  const [usernameInput, setUsernameInput] = useState('');
  const [countryCode, setCountryCode] = useState(() =>
    getDefaultCountryCodeFromPhone(me?.phoneNumber),
  );
  const [phoneInput, setPhoneInput] = useState('');
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [foundContact, setFoundContact] = useState<UserPublicProfile | null>(null);
  const [localContacts, setLocalContacts] = useState<Array<{ id: string; name: string; phone: string }>>([]);
  const [localFilter, setLocalFilter] = useState('');
  const [actionBusy, setActionBusy] = useState<'message' | 'audio' | 'video' | null>(null);
  const [browsingContacts, setBrowsingContacts] = useState(false);

  const filteredLocalContacts = useMemo(() => {
    const q = localFilter.trim().toLowerCase();
    if (!q) return localContacts;
    return localContacts.filter(
      (c) => c.name.toLowerCase().includes(q) || c.phone.toLowerCase().includes(q),
    );
  }, [localContacts, localFilter]);

  if (!isHydrated) return null;
  if (!isAuthenticated) return <Redirect href="/(auth)/welcome" />;

  const handleLookup = async (overrideUsername?: string, overridePhone?: string) => {
    if (searching) return;
    setError(null);
    setFoundContact(null);

    if (mode === 'username' && !overridePhone) {
      const cleanedUser = (overrideUsername ?? usernameInput).trim().replace(/^@+/, '');
      if (cleanedUser.length < 3) {
        setError('Enter an exact username (at least 3 characters).');
        return;
      }
    } else {
      const candidatePhone = overridePhone ?? phoneInput;
      const digits = sanitizeNationalDigits(candidatePhone);
      if (digits.length < 7) {
        setError('Enter a valid mobile number (at least 7 digits).');
        return;
      }
    }

    setSearching(true);
    try {
      let payload: { username: string } | { countryCode: string; phoneNumber: string };
      if (mode === 'username' && !overridePhone) {
        payload = { username: (overrideUsername ?? usernameInput).trim().replace(/^@+/, '') };
      } else {
        const resolved = resolvePhoneInput(countryCode, overridePhone ?? phoneInput);
        payload = {
          countryCode: resolved.countryCode,
          phoneNumber: resolved.nationalDigits,
        };
      }
      const res = await api.post<{ contact: UserPublicProfile }>('/contacts/lookup', payload);
      setFoundContact(res.contact);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No matching HEYVO user found.');
    } finally {
      setSearching(false);
    }
  };

  const handleMessagePeer = async (peer: UserPublicProfile) => {
    if (actionBusy) return;
    setActionBusy('message');
    try {
      const conv = await openOrCreateConversation(peer.id);
      router.push(`/chat/${conv.id}`);
    } catch (err) {
      Alert.alert(
        'Unable to Open Chat',
        err instanceof Error ? err.message : 'Could not open encrypted conversation.',
      );
    } finally {
      setActionBusy(null);
    }
  };

  const handleCallPeer = async (peer: UserPublicProfile, callType: 'audio' | 'video') => {
    if (actionBusy) return;
    setActionBusy(callType);
    try {
      const conv = await openOrCreateConversation(peer.id);
      const callId = await initiateCall({ conversationId: conv.id, peer, callType });
      if (callId) {
        router.push(`/call/${callType}/${callId}`);
      } else {
        const err = useCallStore.getState().callError;
        if (err) {
          Alert.alert('Unable to Start Call', err);
          useCallStore.getState().clearError();
        }
      }
    } catch (err) {
      Alert.alert(
        'Call Unavailable',
        err instanceof Error ? err.message : 'Could not initiate encrypted call.',
      );
    } finally {
      setActionBusy(null);
    }
  };

  const handleOptInDeviceContacts = async () => {
    if (browsingContacts) return;
    setBrowsingContacts(true);
    try {
      const { status } = await Contacts.requestPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert(
          'Permission Declined',
          'HEYVO only accesses local device contacts when you explicitly choose to pick one.',
        );
        return;
      }
      const collected: Array<{ id: string; name: string; phone: string }> = [];
      const seenPhones = new Set<string>();
      const MAX_CONTACTS = 2000;
      let pageOffset = 0;
      let hasNextPage = true;

      while (hasNextPage && collected.length < MAX_CONTACTS) {
        const res = await Contacts.getContactsAsync({
          fields: [Contacts.Fields.PhoneNumbers, Contacts.Fields.Name],
          pageSize: 250,
          pageOffset,
        });
        for (const c of res.data) {
          if (!c.phoneNumbers || c.phoneNumbers.length === 0) continue;
          const raw = (c.phoneNumbers[0].number || '').trim();
          const resolved = resolvePhoneInput(countryCode, raw);
          const phone = raw.startsWith('+')
            ? `${resolved.countryCode}${resolved.nationalDigits}`
            : sanitizeNationalDigits(raw);
          if (phone.length < 7 || seenPhones.has(phone)) continue;
          seenPhones.add(phone);
          collected.push({
            id: c.id || `${phone}-${collected.length}`,
            name: c.name || 'Contact',
            phone,
          });
          if (collected.length >= MAX_CONTACTS) break;
        }
        hasNextPage = Boolean(res.hasNextPage) && res.data.length > 0;
        pageOffset += res.data.length;
      }

      collected.sort((a, b) => a.name.localeCompare(b.name));
      setLocalContacts(collected);
      if (collected.length === 0) {
        Alert.alert('No Contacts Found', 'No contacts with phone numbers were found on this device.');
      }
    } catch (err) {
      Alert.alert(
        'Contacts Unavailable',
        err instanceof Error ? err.message : 'Unable to read device contacts.',
      );
    } finally {
      setBrowsingContacts(false);
    }
  };

  return (
    <GlassBackground>
      <SafeAreaView style={{ flex: 1 }} edges={['top', 'bottom']}>
        <ScreenHeader
          title="Find People"
          subtitle="Start an encrypted chat"
          onBack={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/chats'))}
        />
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[
            styles.scroll,
            { paddingHorizontal: layout.horizontalPadding, alignItems: 'center' },
          ]}
        >
          <View style={[styles.container, { maxWidth: 640 }]}>
            <Text style={[styles.subtitle, { color: palette.textSecondary }]}>
              Look up exact usernames or mobile numbers cleanly without bulk directory scraping.
            </Text>

            <GlassCard style={styles.card} accentBorder>
              <View style={[styles.segmentWrap, { backgroundColor: palette.bgSecondary }]}>
                {(['username', 'phone'] as const).map((tab) => {
                  const active = mode === tab;
                  return (
                    <Pressable
                      key={tab}
                      onPress={() => {
                        setMode(tab);
                        setError(null);
                      }}
                      style={[
                        styles.segmentBtn,
                        active ? { backgroundColor: palette.primary } : null,
                      ]}
                    >
                      <Text
                        style={{
                          fontSize: 13.5,
                          fontWeight: '700',
                          color: active ? '#FFFFFF' : palette.textSecondary,
                        }}
                      >
                        {tab === 'username' ? 'Username' : 'Mobile Number'}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {mode === 'username' ? (
                <GlassInput
                  label="Username"
                  value={usernameInput}
                  onChangeText={setUsernameInput}
                  placeholder="@friend_username"
                  autoCapitalize="none"
                  autoCorrect={false}
                  returnKeyType="search"
                  onSubmitEditing={() => void handleLookup()}
                />
              ) : (
                <View style={{ gap: 8 }}>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                    {COUNTRY_CODES.map((c) => {
                      const selected = countryCode === c.code;
                      return (
                        <Pressable
                          key={c.code}
                          onPress={() => setCountryCode(c.code)}
                          style={[
                            styles.codePill,
                            {
                              backgroundColor: selected ? palette.primary : palette.bgSecondary,
                              borderColor: selected ? palette.primary : palette.borderSubtle,
                            },
                          ]}
                        >
                          <Text
                            style={{
                              fontSize: 12.5,
                              fontWeight: '600',
                              color: selected ? '#FFFFFF' : palette.textPrimary,
                            }}
                          >
                            {c.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                  <GlassInput
                    label="Mobile Number"
                    value={phoneInput}
                    onChangeText={(t) => {
                      const resolved = resolvePhoneInput(countryCode, t);
                      if (resolved.countryCode !== countryCode) {
                        setCountryCode(resolved.countryCode);
                      }
                      setPhoneInput(resolved.nationalDigits);
                    }}
                    keyboardType="phone-pad"
                    placeholder="6204938005"
                    returnKeyType="search"
                    onSubmitEditing={() => void handleLookup()}
                  />
                </View>
              )}

              {error ? (
                <View style={[styles.errBox, { backgroundColor: palette.errorSoft, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }]}>
                  <Text style={{ flex: 1, color: palette.error, fontSize: 13, fontWeight: '600' }}>{error}</Text>
                  <Pressable onPress={() => void handleLookup()} hitSlop={8}>
                    <Text style={{ color: palette.primary, fontSize: 12.5, fontWeight: '700' }}>Retry</Text>
                  </Pressable>
                </View>
              ) : null}

              <PrimaryButton
                title="Search Contact"
                onPress={() => void handleLookup()}
                loading={searching}
                icon={<UserPlus size={18} color="#FFFFFF" />}
              />
            </GlassCard>

            {searching ? (
              <ContactLookupSkeleton />
            ) : foundContact ? (
              <GlassCard style={styles.resultCard} accentBorder>
                <View style={styles.resultTop}>
                  <AvatarBadge
                    username={foundContact.username}
                    displayName={foundContact.displayName}
                    avatarUrl={foundContact.avatarUrl}
                    size={54}
                    isOnline={foundContact.isOnline}
                    verified={foundContact.identityVerified}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.resultName, { color: palette.textPrimary }]}>
                      {foundContact.displayName?.trim() || `@${foundContact.username}`}
                    </Text>
                    {foundContact.displayName?.trim() ? (
                      <Text style={{ fontSize: 12.5, color: palette.textMuted }}>
                        @{foundContact.username}
                      </Text>
                    ) : null}
                    <Text style={{ fontSize: 13, color: palette.textSecondary, marginTop: 2 }}>
                      {foundContact.phoneNumberMasked || 'Username contact'}
                    </Text>
                    <View style={styles.encRow}>
                      <ShieldCheck size={14} color={palette.primary} />
                      <Text style={{ fontSize: 12, color: palette.primary, fontWeight: '600' }}>
                        Ready for X3DH Encrypted Session
                      </Text>
                    </View>
                  </View>
                </View>

                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <PrimaryButton
                    title="Message"
                    onPress={() => void handleMessagePeer(foundContact)}
                    loading={actionBusy === 'message'}
                    disabled={actionBusy !== null}
                    style={{ flex: 2 }}
                    icon={<MessageSquare size={16} color="#FFFFFF" />}
                  />
                  <SecondaryButton
                    title="Call"
                    onPress={() => void handleCallPeer(foundContact, 'audio')}
                    loading={actionBusy === 'audio'}
                    disabled={actionBusy !== null}
                    style={{ flex: 1 }}
                    icon={<Phone size={15} color={palette.primary} />}
                  />
                  <SecondaryButton
                    title="Video"
                    onPress={() => void handleCallPeer(foundContact, 'video')}
                    loading={actionBusy === 'video'}
                    disabled={actionBusy !== null}
                    style={{ flex: 1 }}
                    icon={<Video size={15} color={palette.primary} />}
                  />
                </View>
              </GlassCard>
            ) : null}

            <GlassCard style={styles.card}>
              <Text style={[styles.optTitle, { color: palette.textPrimary }]}>
                Pick from Device Address Book (Optional)
              </Text>
              <Text style={{ fontSize: 12.5, color: palette.textSecondary, lineHeight: 18 }}>
                HEYVO never uploads your contacts automatically. Tap below to pick a single number
                locally and check whether that contact uses HEYVO.
              </Text>
              <SecondaryButton
                title="Browse Local Contacts"
                onPress={handleOptInDeviceContacts}
                loading={browsingContacts}
              />

              {localContacts.length > 0 ? (
                <>
                  {localContacts.length > 12 ? (
                    <GlassInput
                      label={`Filter ${localContacts.length} Contacts`}
                      value={localFilter}
                      onChangeText={setLocalFilter}
                      placeholder="Type name or phone…"
                      autoCapitalize="none"
                      autoCorrect={false}
                    />
                  ) : null}
                  <FlatList
                    data={filteredLocalContacts}
                    scrollEnabled={false}
                    keyExtractor={(c) => c.id}
                    initialNumToRender={25}
                    maxToRenderPerBatch={25}
                    renderItem={({ item }) => (
                      <Pressable
                        onPress={() => {
                          setMode('phone');
                          setPhoneInput(item.phone);
                          void handleLookup(undefined, item.phone);
                        }}
                        style={[styles.localRow, { borderColor: palette.borderSubtle }]}
                      >
                        <Text style={{ fontWeight: '600', color: palette.textPrimary, flex: 1 }}>
                          {item.name}
                        </Text>
                        <Text style={{ fontSize: 12.5, color: palette.primary }}>{item.phone}</Text>
                      </Pressable>
                    )}
                  />
                </>
              ) : null}
            </GlassCard>
          </View>
        </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </GlassBackground>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 1, paddingVertical: SPACING.md },
  container: { width: '100%', gap: SPACING.md, paddingBottom: 32 },
  subtitle: { fontSize: 13.5, lineHeight: 19 },
  card: { padding: SPACING.lg, gap: SPACING.md },
  segmentWrap: { flexDirection: 'row', borderRadius: RADII.lg, padding: 4, gap: 4 },
  segmentBtn: { flex: 1, paddingVertical: 10, borderRadius: RADII.md, alignItems: 'center' },
  codePill: { borderWidth: 1, borderRadius: RADII.pill, paddingHorizontal: 10, paddingVertical: 6 },
  errBox: { padding: SPACING.md, borderRadius: RADII.md },
  resultCard: { padding: SPACING.lg, gap: SPACING.md },
  resultTop: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  resultName: { fontSize: 18, fontWeight: '800' },
  encRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 4 },
  optTitle: { fontSize: 15, fontWeight: '700' },
  localRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
});
