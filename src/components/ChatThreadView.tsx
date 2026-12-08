/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  BackHandler,
  FlatList,
  Keyboard,
  LayoutAnimation,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type KeyboardEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BlurView } from 'expo-blur';
import {
  AudioModule,
  RecordingPresets,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import * as Clipboard from 'expo-clipboard';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import {
  ArrowLeft,
  Ban,
  Camera,
  Check,
  ChevronDown,
  Copy,
  FileUp,
  Forward,
  Image as ImageIcon,
  Info,
  Lock,
  Mic,
  MoreVertical,
  Paperclip,
  Pencil,
  Phone,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  Plus,
  Reply,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  Square,
  Timer,
  Trash2,
  Video,
  WifiOff,
  X,
} from 'lucide-react-native';
import {
  formatCallLogDuration,
  formatDisappearingDuration,
  type CallLogEntry,
  type DecryptedMessageContent,
  type DisappearingSystemEvent,
  type EncryptedMediaAttachment,
} from '@aevra/shared';
import { getMeta, setMeta } from '../crypto/keystore';
import { encryptMediaBytes } from '../crypto/mediaCrypto';
import { api } from '../services/api';
import { getSocket } from '../services/socket';
import { useAuthStore } from '../store/useAuthStore';
import { useCallLogStore } from '../store/useCallLogStore';
import { useCallStore } from '../store/useCallStore';
import { useChatStore, type ChatMessageItem } from '../store/useChatStore';
import { useThemeStore } from '../store/useThemeStore';
import { useResponsiveLayout } from '../theme/responsive';
import {
  canEditMessage,
  formatDayDivider,
  formatHumanTalkDuration,
  formatRemainingCountdown,
  formatTimeShort,
  getRemainingEditMs,
  resolveCallDurationSeconds,
} from '../utils/time';
import { RADII, SPACING } from '../theme/tokens';
import { useNetworkStore } from '../store/useNetworkStore';
import { getAtHandle, getPrimaryDisplayName } from '../utils/profile';
import { ContactProfileModal } from './ContactProfileModal';
import { DisappearingSettingsModal } from './DisappearingSettingsModal';
import { EncryptedAttachmentView } from './EncryptedAttachmentView';
import {
  AvatarBadge,
  ChatDoodleBackground,
  DeliveryTickIcon,
  GlassBackground,
  GlassCard,
  TypingDots,
} from './GlassPrimitives';
import { useThermalStore } from '../store/useThermalStore';
import { MessageInfoModal } from './MessageInfoModal';
import { PhotoSendingPreviewModal, type PendingMediaItem } from './PhotoSendingPreviewModal';
import {
  ChatMessagesSkeleton,
  ChatThreadSkeleton,
  SkeletonErrorState,
} from './SkeletonPrimitives';
import { SafetyVerificationModal } from './SafetyVerificationModal';

interface StagedAttachment {
  attachment: EncryptedMediaAttachment;
}

import { findFirstUnreadMessageId } from '../utils/chatUnread';
export { findFirstUnreadMessageId };

type TimelineRow =
  | { kind: 'day'; id: string; label: string }
  | { kind: 'unread'; id: string; count: number }
  | { kind: 'system'; id: string; text: string }
  | { kind: 'call'; id: string; call: CallLogEntry }
  | { kind: 'msg'; id: string; item: ChatMessageItem };

const EMPTY_MESSAGES: ChatMessageItem[] = [];
const EMPTY_EVENTS: DisappearingSystemEvent[] = [];

const keyExtractorTimeline = (item: TimelineRow) => item.id;

export const ChatThreadView: React.FC<{
  conversationId: string;
  embedded?: boolean;
}> = ({ conversationId, embedded = false }) => {
  const router = useRouter();
  const palette = useThemeStore((s) => s.palette);
  const insets = useSafeAreaInsets();
  const layout = useResponsiveLayout();
  const myUserId = useAuthStore((s) => s.user?.id);
  const isOffline = useNetworkStore((s) => s.isOffline);

  const conversation = useChatStore(
    useCallback(
      (s) => s.conversations.find((c) => c.id === conversationId) ?? null,
      [conversationId],
    ),
  );
  const peerIdForPresence = conversation?.peer.id;
  const messages = useChatStore(
    useCallback(
      (s) => s.messagesByConversation[conversationId] ?? EMPTY_MESSAGES,
      [conversationId],
    ),
  );
  const systemEvents = useChatStore(
    useCallback(
      (s) => s.systemEventsByConversation[conversationId] ?? EMPTY_EVENTS,
      [conversationId],
    ),
  );
  const isPeerTyping = useChatStore(
    useCallback((s) => Boolean(s.typingByConversation[conversationId]), [conversationId]),
  );
  const peerPresence = useChatStore(
    useCallback(
      (s) => (peerIdForPresence ? s.presenceByUser[peerIdForPresence] : undefined),
      [peerIdForPresence],
    ),
  );
  const hasMore = useChatStore(
    useCallback((s) => Boolean(s.hasMoreByConversation[conversationId]), [conversationId]),
  );
  const loadingMsgs = useChatStore(
    useCallback((s) => Boolean(s.loadingMessagesByConversation[conversationId]), [conversationId]),
  );
  const messagesError = useChatStore(
    useCallback((s) => s.messagesErrorByConversation[conversationId] ?? null, [conversationId]),
  );

  const openConversationMessages = useChatStore((s) => s.openConversationMessages);
  const fetchConversationById = useChatStore((s) => s.fetchConversationById);
  const loadOlderMessages = useChatStore((s) => s.loadOlderMessages);
  const sendMessage = useChatStore((s) => s.sendMessage);
  const editMessage = useChatStore((s) => s.editMessage);
  const deleteMessageForMe = useChatStore((s) => s.deleteMessageForMe);
  const deleteMessageForEveryone = useChatStore((s) => s.deleteMessageForEveryone);
  const updateDisappearingSettings = useChatStore((s) => s.updateDisappearingSettings);
  const deleteConversation = useChatStore((s) => s.deleteConversation);
  const retryOfflineMessage = useChatStore((s) => s.retryOfflineMessage);
  const purgeExpiredLocally = useChatStore((s) => s.purgeExpiredLocally);
  const setActiveConversation = useChatStore((s) => s.setActiveConversation);
  const forwardMessage = useChatStore((s) => s.forwardMessage);
  const allConversations = useChatStore((s) => s.conversations);
  const initiateCall = useCallStore((s) => s.initiateCall);
  const globalCallLogs = useCallLogStore((s) => s.logs);

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [replyTarget, setReplyTarget] = useState<DecryptedMessageContent['replyTo'] | null>(null);
  const [editTarget, setEditTarget] = useState<ChatMessageItem | null>(null);
  const preEditReplyRef = useRef<DecryptedMessageContent['replyTo'] | null>(null);
  const [startingCall, setStartingCall] = useState(false);
  const [blockBusy, setBlockBusy] = useState(false);
  const [convCallLogs, setConvCallLogs] = useState<CallLogEntry[]>([]);

  const [menuOpen, setMenuOpen] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [safetyModalOpen, setSafetyModalOpen] = useState(false);
  const [disappearingOpen, setDisappearingOpen] = useState(false);
  const [contextItem, setContextItem] = useState<ChatMessageItem | null>(null);
  const [forwardTargetItem, setForwardTargetItem] = useState<ChatMessageItem | null>(null);
  const [forwardSearch, setForwardSearch] = useState('');
  const [forwardingBusyId, setForwardingBusyId] = useState<string | null>(null);
  const [deleteConfirmItem, setDeleteConfirmItem] = useState<ChatMessageItem | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [copyToast, setCopyToast] = useState<{ text: string; isError?: boolean } | null>(null);
  const copyToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [infoMessageId, setInfoMessageId] = useState<string | null>(null);
  const [attachSheetOpen, setAttachSheetOpen] = useState(false);
  const [loadingConvFallback, setLoadingConvFallback] = useState(false);
  const [convLoadFailed, setConvLoadFailed] = useState(false);
  const [latchedUnreadHint, setLatchedUnreadHint] = useState(0);
  const [isScrolledUp, setIsScrolledUp] = useState(false);
  const [newIncomingWhileUp, setNewIncomingWhileUp] = useState(0);
  const [keyboardOverlap, setKeyboardOverlap] = useState(0);

  const rootViewRef = useRef<React.ComponentRef<typeof View>>(null);
  const flatListRef = useRef<FlatList<TimelineRow>>(null);
  const isNearBottomRef = useRef(true);
  const hasInitialScrolledRef = useRef(false);
  const prevLastMsgIdRef = useRef<string | null>(null);

  useEffect(() => {
    const animateKeyboardStep = (duration: number) => {
      if (Platform.OS === 'ios') {
        LayoutAnimation.configureNext({
          duration: duration > 0 ? duration : 240,
          update: { type: LayoutAnimation.Types.keyboard },
        });
      }
    };

    const handleKeyboardShowOrResize = (e: KeyboardEvent) => {
      const keyboardScreenY = e.endCoordinates?.screenY ?? 0;
      const rawHeight = e.endCoordinates?.height ?? 0;
      const applyHeight = (nextOverlap: number) => {
        animateKeyboardStep(e.duration);
        setKeyboardOverlap(nextOverlap);
        if (nextOverlap > 0 && isNearBottomRef.current) {
          requestAnimationFrame(() => {
            flatListRef.current?.scrollToEnd({ animated: true });
          });
        }
      };

      if (rootViewRef.current && typeof rootViewRef.current.measureInWindow === 'function') {
        rootViewRef.current.measureInWindow((_x: number, y: number, _w: number, h: number) => {
          if (h > 0 && keyboardScreenY > 0) {
            applyHeight(Math.max(0, Math.round(y + h - keyboardScreenY)));
            return;
          }
          if (Platform.OS === 'ios' && rawHeight > 0) {
            applyHeight(rawHeight);
          }
        });
      } else if (Platform.OS === 'ios' && rawHeight > 0) {
        applyHeight(rawHeight);
      }
    };

    const handleKeyboardHide = (e: KeyboardEvent) => {
      animateKeyboardStep(e.duration);
      setKeyboardOverlap(0);
    };

    const subs =
      Platform.OS === 'ios'
        ? [
            Keyboard.addListener('keyboardWillShow', handleKeyboardShowOrResize),
            Keyboard.addListener('keyboardWillChangeFrame', handleKeyboardShowOrResize),
            Keyboard.addListener('keyboardWillHide', handleKeyboardHide),
          ]
        : [
            Keyboard.addListener('keyboardDidShow', handleKeyboardShowOrResize),
            Keyboard.addListener('keyboardDidHide', handleKeyboardHide),
          ];

    return () => {
      for (const sub of subs) sub.remove();
    };
  }, []);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (deleteConfirmItem && !deleteBusy) {
        setDeleteConfirmItem(null);
        setDeleteError(null);
        return true;
      }
      if (infoMessageId) {
        setInfoMessageId(null);
        return true;
      }
      if (forwardTargetItem && !forwardingBusyId) {
        setForwardTargetItem(null);
        setForwardSearch('');
        return true;
      }
      if (contextItem) {
        setContextItem(null);
        return true;
      }
      if (attachSheetOpen) {
        setAttachSheetOpen(false);
        return true;
      }
      if (menuOpen) {
        setMenuOpen(false);
        return true;
      }
      if (profileModalOpen) {
        setProfileModalOpen(false);
        return true;
      }
      if (safetyModalOpen) {
        setSafetyModalOpen(false);
        return true;
      }
      if (disappearingOpen) {
        setDisappearingOpen(false);
        return true;
      }
      if (searchOpen) {
        setSearchOpen(false);
        setSearchQuery('');
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [
    deleteConfirmItem,
    deleteBusy,
    infoMessageId,
    forwardTargetItem,
    forwardingBusyId,
    contextItem,
    attachSheetOpen,
    menuOpen,
    profileModalOpen,
    safetyModalOpen,
    disappearingOpen,
    searchOpen,
  ]);

  useEffect(() => {
    if (!conversationId || conversation) {
      setConvLoadFailed(false);
      return;
    }
    let cancelled = false;
    setLoadingConvFallback(true);
    setConvLoadFailed(false);
    void fetchConversationById(conversationId).then((fetched) => {
      if (!cancelled) {
        setLoadingConvFallback(false);
        if (!fetched) setConvLoadFailed(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [conversationId, conversation, fetchConversationById]);

  useEffect(() => {
    hasInitialScrolledRef.current = false;
    prevLastMsgIdRef.current = null;
    isNearBottomRef.current = true;
    setIsScrolledUp(false);
    setNewIncomingWhileUp(0);
    setEditTarget(null);
    setReplyTarget(null);
    setForwardTargetItem(null);
    setForwardSearch('');
    preEditReplyRef.current = null;
    const convAtOpen = useChatStore
      .getState()
      .conversations.find((c) => c.id === conversationId);
    setLatchedUnreadHint(convAtOpen?.unreadCount ?? 0);
  }, [conversationId]);

  useEffect(() => {
    if (!conversationId) return;
    let cancelled = false;
    void openConversationMessages(conversationId);

    const loadConversationCalls = async () => {
      try {
        const collected: CallLogEntry[] = [];
        let offset = 0;
        for (let page = 0; page < 2; page += 1) {
          const res = await api.get<{ callLogs: CallLogEntry[]; hasMore?: boolean }>(
            `/call-logs?conversationId=${conversationId}&limit=50&offset=${offset}`,
          );
          if (cancelled || !Array.isArray(res.callLogs)) return;
          collected.push(...res.callLogs);
          if (!res.hasMore || res.callLogs.length === 0) break;
          offset += res.callLogs.length;
        }
        if (!cancelled) {
          setConvCallLogs(collected);
        }
      } catch {
        // Non-fatal: chat history continues cleanly
      }
    };
    void loadConversationCalls();

    // Fallback catch-up sync only while online AND Socket.IO is temporarily disconnected in an active chat
    const fallbackTimer = setInterval(() => {
      if (
        AppState.currentState === 'active' &&
        useNetworkStore.getState().isConnected &&
        !getSocket()?.connected
      ) {
        void openConversationMessages(conversationId);
      }
    }, 20_000);

    return () => {
      cancelled = true;
      clearInterval(fallbackTimer);
      if (useChatStore.getState().activeConversationId === conversationId) {
        setActiveConversation(null);
      }
    };
  }, [conversationId, openConversationMessages, setActiveConversation]);

  // Refresh live peer presence when chat opens or socket connects
  useEffect(() => {
    if (!peerIdForPresence) return;
    const sock = getSocket();
    if (!sock?.connected) return;
    sock.emit(
      'user:presence',
      { userIds: [peerIdForPresence] },
      (res: { statuses?: Array<{ userId: string; isOnline: boolean; lastSeenAt?: string | null }> }) => {
        const match = res?.statuses?.find((s) => s.userId === peerIdForPresence);
        if (match) {
          useChatStore.getState().handleUserPresence(match.userId, match.isOnline, match.lastSeenAt ?? null);
        }
      },
    );
  }, [peerIdForPresence]);

  const mergedConvCallLogs = useMemo(() => {
    const map = new Map<string, CallLogEntry>();
    for (const c of convCallLogs) map.set(c.id, c);
    for (const c of globalCallLogs) {
      if (c.conversationId === conversationId) map.set(c.id, c);
    }
    return Array.from(map.values());
  }, [convCallLogs, globalCallLogs, conversationId]);

  const isPowerThrottled = useThermalStore((s) => s.shouldThrottleVisuals());
  const hasDisappearing = Boolean(
    conversation?.disappearingSettings?.disappearingEnabled ||
    messages.some((m) => Boolean(m.record.expiresAt))
  );

  // Purge expired messages cleanly in background without re-rendering list every tick
  useEffect(() => {
    if (!hasDisappearing) return;
    const id = setInterval(() => {
      if (AppState.currentState === 'active') {
        purgeExpiredLocally();
      }
    }, 5000);
    return () => clearInterval(id);
  }, [hasDisappearing, purgeExpiredLocally]);

  useEffect(() => {
    return () => {
      if (copyToastTimerRef.current) clearTimeout(copyToastTimerRef.current);
    };
  }, []);

  const showCopyFeedback = useCallback((text: string, isError = false) => {
    setCopyToast({ text, isError });
    if (copyToastTimerRef.current) clearTimeout(copyToastTimerRef.current);
    copyToastTimerRef.current = setTimeout(() => {
      setCopyToast(null);
    }, 2200);
  }, []);

  const filteredMessages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return messages;
    return messages.filter((m) => (m.decrypted?.text ?? '').toLowerCase().includes(q));
  }, [messages, searchQuery]);

  const timelineRows = useMemo<TimelineRow[]>(() => {
    const combined: Array<{ sortTs: number; item: TimelineRow; msgDate?: string }> = [];
    for (const m of filteredMessages) {
      combined.push({
        sortTs: new Date(m.record.sentAt).getTime(),
        msgDate: formatDayDivider(m.record.sentAt),
        item: { kind: 'msg', id: m.record.id, item: m },
      });
    }
    if (!searchQuery.trim()) {
      for (const ev of systemEvents) {
        const desc = ev.enabled
          ? `Disappearing timer set to ${formatDisappearingDuration(ev.mode, ev.durationHours)} by @${ev.actorUsername}`
          : `Disappearing messages turned off by @${ev.actorUsername}`;
        combined.push({
          sortTs: new Date(ev.createdAt).getTime(),
          item: { kind: 'system', id: `sys-${ev.id}`, text: desc },
        });
      }
      for (const call of mergedConvCallLogs) {
        combined.push({
          sortTs: new Date(call.startedAt).getTime(),
          msgDate: formatDayDivider(call.startedAt),
          item: { kind: 'call', id: `call-${call.id}`, call },
        });
      }
    }
    combined.sort((a, b) => a.sortTs - b.sortTs);

    const unreadAnchor = !searchQuery.trim()
      ? findFirstUnreadMessageId(filteredMessages, myUserId, latchedUnreadHint)
      : { firstUnreadId: null, displayCount: 0 };

    const out: TimelineRow[] = [];
    let lastDay = '';
    for (const entry of combined) {
      if (entry.msgDate && entry.msgDate !== lastDay) {
        lastDay = entry.msgDate;
        out.push({ kind: 'day', id: `day-${entry.msgDate}-${entry.item.id}`, label: entry.msgDate });
      }
      if (
        unreadAnchor.firstUnreadId &&
        entry.item.kind === 'msg' &&
        entry.item.id === unreadAnchor.firstUnreadId
      ) {
        out.push({
          kind: 'unread',
          id: `unread-${unreadAnchor.firstUnreadId}`,
          count: unreadAnchor.displayCount,
        });
      }
      out.push(entry.item);
    }
    return out;
  }, [filteredMessages, systemEvents, mergedConvCallLogs, searchQuery, myUserId, latchedUnreadHint]);

  // Smart scroll: scroll to newest message on initial load and when new messages arrive near bottom,
  // while preserving scroll position when loadOlderMessages prepends older items.
  const latestMsgRecord = messages[messages.length - 1]?.record;
  useEffect(() => {
    if (!latestMsgRecord) return;
    const prevLast = prevLastMsgIdRef.current;
    prevLastMsgIdRef.current = latestMsgRecord.id;
    if (prevLast && prevLast !== latestMsgRecord.id && !searchQuery) {
      const sentByMe = latestMsgRecord.senderId === myUserId;
      if (isNearBottomRef.current || sentByMe) {
        requestAnimationFrame(() => flatListRef.current?.scrollToEnd({ animated: true }));
      } else {
        setNewIncomingWhileUp((c) => c + 1);
      }
    }
  }, [latestMsgRecord, myUserId, searchQuery]);

  const handleListContentSizeChange = useCallback(() => {
    if (!hasInitialScrolledRef.current && timelineRows.length > 0 && !searchQuery) {
      hasInitialScrolledRef.current = true;
      requestAnimationFrame(() => flatListRef.current?.scrollToEnd({ animated: false }));
    }
  }, [timelineRows.length, searchQuery]);

  const handleListScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
    const dist = contentSize.height - layoutMeasurement.height - contentOffset.y;
    const nearBottom = dist < 140;
    isNearBottomRef.current = nearBottom;
    setIsScrolledUp(!nearBottom);
    if (nearBottom) {
      setNewIncomingWhileUp(0);
    }
  }, []);

  const handleJumpToLatest = useCallback(() => {
    setIsScrolledUp(false);
    setNewIncomingWhileUp(0);
    flatListRef.current?.scrollToEnd({ animated: true });
  }, []);

  const handleLongPressMessage = useCallback((msg: ChatMessageItem) => {
    void Haptics.selectionAsync().catch(() => undefined);
    setContextItem(msg);
  }, []);

  const handleRetryOffline = useCallback(
    (clientMessageId: string) => {
      void retryOfflineMessage(clientMessageId).catch((err) => {
        Alert.alert(
          'Queued for Network',
          err instanceof Error
            ? err.message
            : 'Your message is safely stored in the outbox and will automatically send once internet connectivity resumes.',
        );
      });
    },
    [retryOfflineMessage],
  );

  const handleSaveEditComplete = useCallback(
    async (messageId: string, newText: string) => {
      if (!conversation) return;
      await editMessage({
        conversationId,
        peerUserId: conversation.peer.id,
        messageId,
        newText,
      });
      setEditTarget(null);
      if (preEditReplyRef.current) {
        setReplyTarget(preEditReplyRef.current);
        preEditReplyRef.current = null;
      }
    },
    [conversation, conversationId, editMessage],
  );

  const handleCancelEdit = useCallback(() => {
    setEditTarget(null);
    if (preEditReplyRef.current) {
      setReplyTarget(preEditReplyRef.current);
      preEditReplyRef.current = null;
    }
  }, []);

  const handleSendComposerMessage = useCallback(
    async (params: {
      text: string;
      attachments: EncryptedMediaAttachment[];
      mediaIds: string[];
    }) => {
      if (!conversation) return;
      const currentReply = replyTarget ?? undefined;
      setReplyTarget(null);
      await sendMessage({
        conversationId,
        peerUserId: conversation.peer.id,
        text: params.text,
        replyTo: currentReply,
        attachments: params.attachments.length > 0 ? params.attachments : undefined,
        mediaIds: params.mediaIds.length > 0 ? params.mediaIds : undefined,
      });
      setLatchedUnreadHint(0);
      setTimeout(() => flatListRef.current?.scrollToEnd({ animated: true }), 80);
    },
    [conversation, conversationId, replyTarget, sendMessage],
  );

  const handleClearReplyTarget = useCallback(() => {
    setReplyTarget(null);
  }, []);

  const handleCallPeer = useCallback(
    async (callType: 'audio' | 'video') => {
      if (!conversation || startingCall) return;
      setStartingCall(true);
      try {
        const callId = await initiateCall({
          conversationId,
          peer: conversation.peer,
          callType,
        });
        if (callId) {
          router.push(`/call/${callType}/${callId}`);
        } else {
          const err = useCallStore.getState().callError ?? 'Unable to start call.';
          Alert.alert('Call Failed', err);
        }
      } finally {
        setStartingCall(false);
      }
    },
    [conversation, conversationId, initiateCall, router, startingCall],
  );

  const handleBlockToggle = useCallback(async () => {
    if (!conversation || blockBusy) return;
    setMenuOpen(false);
    setBlockBusy(true);
    try {
      const blocked = Boolean(conversation.peer.isBlocked);
      if (blocked) {
        await api.delete(`/users/block/${conversation.peer.id}`);
      } else {
        await api.post('/users/block', { userId: conversation.peer.id });
      }
      await useChatStore.getState().loadConversations();
    } catch (err) {
      Alert.alert(
        'Action Failed',
        err instanceof Error ? err.message : 'Could not update block preference. Check connection.',
      );
    } finally {
      setBlockBusy(false);
    }
  }, [blockBusy, conversation]);

  const handleDeleteChat = useCallback(() => {
    if (!conversation) return;
    setMenuOpen(false);
    Alert.alert(
      'Clear Chat History',
      `Messages and media history with ${getPrimaryDisplayName(conversation.peer)} will be cleared while keeping this conversation in your Chats list.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear for Me',
          style: 'destructive',
          onPress: async () => {
            try {
              await deleteConversation(conversationId, 'me');
              setConvCallLogs([]);
            } catch (err) {
              Alert.alert(
                'Clear Chat Failed',
                err instanceof Error ? err.message : 'Unable to clear conversation history.',
              );
            }
          },
        },
        {
          text: 'Clear for Everyone',
          style: 'destructive',
          onPress: async () => {
            try {
              await deleteConversation(conversationId, 'everyone');
              setConvCallLogs([]);
            } catch (err) {
              Alert.alert(
                'Clear Chat Failed',
                err instanceof Error ? err.message : 'Unable to clear chat for everyone.',
              );
            }
          },
        },
      ],
    );
  }, [conversation, conversationId, deleteConversation]);

  const handleLoadOlder = useCallback(() => {
    void loadOlderMessages(conversationId);
  }, [conversationId, loadOlderMessages]);

  const handleRetryMessages = useCallback(() => {
    void openConversationMessages(conversationId);
  }, [conversationId, openConversationMessages]);

  const handleOpenSafety = useCallback(() => {
    setSafetyModalOpen(true);
  }, []);

  if (!conversation) {
    return (
      <GlassBackground style={loadingConvFallback || !convLoadFailed ? undefined : styles.emptyCenter}>
        {loadingConvFallback || !convLoadFailed ? (
          <View
            style={{
              flex: 1,
              paddingTop: embedded ? 0 : insets.top,
              paddingBottom: embedded ? 0 : insets.bottom,
            }}
          >
            <ChatThreadSkeleton />
          </View>
        ) : (
          <View style={{ width: '100%', maxWidth: 420, padding: 20 }}>
            <SkeletonErrorState
              title="Unable to Load Conversation"
              message="Please check your connection and try again."
              onRetry={() => {
                setConvLoadFailed(false);
                setLoadingConvFallback(true);
                void fetchConversationById(conversationId).then((fetched) => {
                  setLoadingConvFallback(false);
                  if (!fetched) setConvLoadFailed(true);
                });
              }}
              onSecondaryAction={!embedded ? () => router.back() : undefined}
              secondaryLabel="Go Back"
            />
          </View>
        )}
      </GlassBackground>
    );
  }

  const peerOnline = peerPresence ? peerPresence.isOnline : Boolean(conversation.peer.isOnline);
  const subtitle = isPeerTyping
    ? 'typing…'
    : peerOnline
      ? 'Online'
      : conversation.peer.lastSeenAt
        ? `Last seen ${formatTimeShort(conversation.peer.lastSeenAt)}`
        : 'Encrypted session';

  const isDark = palette.mode === 'dark';
  const conversationBgColors: readonly [string, string, string] = isDark
    ? ['#070E1F', '#0B152C', '#0E1D3B']
    : ['#F7FAFF', '#F2F7FE', '#EBF3FD'];
  const frostedSurface = isDark ? 'rgba(15, 27, 52, 0.56)' : 'rgba(255, 255, 255, 0.62)';
  const frostedButtonSurface = isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(255, 255, 255, 0.44)';
  const frostedBorder = isDark ? 'rgba(148, 163, 184, 0.22)' : 'rgba(184, 204, 232, 0.58)';
  const doodleStroke = isDark ? '#93C5FD' : '#6A89BE';
  const doodleOpacity = isDark ? 0.17 : 0.25;

  return (
    <View ref={rootViewRef} style={{ flex: 1 }}>
      <LinearGradient
        colors={conversationBgColors}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      {/* Animated full-canvas chat doodle wallpaper matching reference image */}
      <ChatDoodleBackground
        color={doodleStroke}
        opacity={doodleOpacity}
        animated={!isPowerThrottled}
      />

      <View
        style={{
          flex: 1,
          paddingTop: embedded ? 0 : insets.top,
          paddingBottom: keyboardOverlap > 0 ? keyboardOverlap : embedded ? 0 : insets.bottom,
        }}
      >
        {/* Floating Curved Translucent Glass Capsule Header */}
        <View
          style={[
            styles.headerShell,
            {
              backgroundColor: isDark ? 'rgba(11, 20, 42, 0.72)' : 'rgba(255, 255, 255, 0.78)',
              borderColor: frostedBorder,
            },
          ]}
        >
          <BlurView
            intensity={Platform.OS === 'ios' ? 48 : 20}
            tint={isDark ? 'dark' : 'light'}
            style={StyleSheet.absoluteFill}
          />
          <View style={styles.headerInner}>
            {!embedded ? (
              <Pressable
                onPress={() => {
                  if (router.canGoBack()) {
                    router.back();
                  } else {
                    router.replace('/(tabs)/chats');
                  }
                }}
                hitSlop={10}
                style={[
                  styles.translucentCircleBtn,
                  { backgroundColor: frostedButtonSurface, borderColor: frostedBorder },
                ]}
              >
                <ArrowLeft size={19} color={palette.textPrimary} />
              </Pressable>
            ) : null}

            <Pressable
              onPress={() => setProfileModalOpen(true)}
              style={styles.peerHeaderTap}
              accessibilityLabel={`Open profile for ${getPrimaryDisplayName(conversation.peer)}`}
            >
              <AvatarBadge
                username={conversation.peer.username}
                displayName={conversation.peer.displayName}
                avatarUrl={conversation.peer.avatarUrl}
                size={40}
                isOnline={peerOnline}
                verified={conversation.peer.identityVerified}
              />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={1} style={[styles.peerTitle, { color: palette.textPrimary }]}>
                  {getPrimaryDisplayName(conversation.peer)}
                </Text>

        {isPeerTyping ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 1 }}>
                    <TypingDots size={4.5} gap={2.5} color={palette.primary} />
                    <Text
                      numberOfLines={1}
                      style={{
                        fontSize: 12,
                        fontWeight: '700',
                        color: palette.primary,
                      }}
                    >
                      typing…
                    </Text>
                  </View>
                ) : (
                  <Text
                    numberOfLines={1}
                    style={{
                      fontSize: 12,
                      fontWeight: peerOnline ? '700' : '500',
                      color: peerOnline ? palette.primary : palette.textMuted,
                    }}
                  >
                    {subtitle}
                  </Text>
                )}
              </View>
            </Pressable>

            <View
              style={[
                styles.callCapsule,
                {
                  backgroundColor: frostedButtonSurface,
                  borderColor: frostedBorder,
                },
              ]}
            >
              <Pressable onPress={() => void handleCallPeer('audio')} style={styles.capsuleBtn} hitSlop={4}>
                <Phone size={17} color={palette.primary} />
              </Pressable>
              <View style={[styles.capsuleDivider, { backgroundColor: frostedBorder }]} />
              <Pressable onPress={() => void handleCallPeer('video')} style={styles.capsuleBtn} hitSlop={4}>
                <Video size={18} color={palette.primary} />
              </Pressable>
            </View>

            <Pressable
              onPress={() => setMenuOpen(true)}
              style={[
                styles.headerAction,
                { backgroundColor: frostedButtonSurface, borderColor: frostedBorder },
              ]}
              hitSlop={6}
            >
              <MoreVertical size={18} color={palette.textPrimary} />
            </Pressable>
          </View>
        </View>

        {/* Offline Network Banner */}
        {isOffline ? (
          <View
            style={[
              styles.offlineBanner,
              {
                backgroundColor: palette.mode === 'dark' ? 'rgba(245, 158, 11, 0.16)' : 'rgba(254, 243, 199, 0.95)',
                borderColor: palette.mode === 'dark' ? 'rgba(245, 158, 11, 0.35)' : 'rgba(245, 158, 11, 0.40)',
              },
            ]}
          >
            <WifiOff size={13} color="#d97706" />
            <Text style={{ fontSize: 11.5, fontWeight: '700', color: palette.mode === 'dark' ? '#fbbf24' : '#b45309' }}>
              Waiting for network… Messages will send automatically when online
            </Text>
          </View>
        ) : null}

        {/* Disappearing & Search Bars */}
        {conversation.disappearingSettings.disappearingEnabled ? (
          <Pressable
            onPress={() => setDisappearingOpen(true)}
            style={[styles.disappearingBar, { backgroundColor: palette.primarySoft }]}
          >
            <Timer size={14} color={palette.primary} />
            <Text style={{ fontSize: 12, fontWeight: '700', color: palette.primary }}>
              Disappearing timer active:{' '}
              {formatDisappearingDuration(
                conversation.disappearingSettings.mode,
                conversation.disappearingSettings.durationHours,
              )}
            </Text>
          </Pressable>
        ) : null}

        {searchOpen ? (
          <View
            style={[
              styles.searchBar,
              { backgroundColor: palette.bgElevated, borderBottomColor: palette.borderSubtle },
            ]}
          >
            <Search size={16} color={palette.textMuted} />
            <TextInput
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder="Search decrypted messages…"
              placeholderTextColor={palette.textMuted}
              style={{ flex: 1, fontSize: 14, color: palette.textPrimary }}
              autoFocus
            />
            <Pressable
              onPress={() => {
                setSearchQuery('');
                setSearchOpen(false);
              }}
            >
              <X size={18} color={palette.textMuted} />
            </Pressable>
          </View>
        ) : null}

        {/* Messages Timeline */}
        <FlatList
          ref={flatListRef}
          data={timelineRows}
          keyExtractor={keyExtractorTimeline}
          initialNumToRender={16}
          maxToRenderPerBatch={12}
          updateCellsBatchingPeriod={30}
          windowSize={isPowerThrottled ? 5 : 9}
          keyboardShouldPersistTaps="handled"
          removeClippedSubviews={Platform.OS === 'android'}
          onScroll={handleListScroll}
          scrollEventThrottle={100}
          onContentSizeChange={handleListContentSizeChange}
          contentContainerStyle={styles.listContent}
          ListHeaderComponent={
            hasMore ? (
              <Pressable
                disabled={loadingMsgs}
                onPress={handleLoadOlder}
                style={[styles.loadMoreBtn, { backgroundColor: frostedSurface, borderColor: frostedBorder, borderWidth: 1 }]}
              >
                {loadingMsgs ? (
                  <ActivityIndicator size="small" color={palette.primary} />
                ) : (
                  <Text style={{ color: palette.primary, fontSize: 12.5, fontWeight: '700' }}>
                    Load Earlier Messages
                  </Text>
                )}
              </Pressable>
            ) : (
              <Pressable
                onPress={handleOpenSafety}
                style={[
                  styles.e2eeIntroCard,
                  {
                    backgroundColor: frostedSurface,
                    borderColor: frostedBorder,
                  },
                ]}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Lock size={12.5} color={palette.primary} />
                  <Text style={{ fontSize: 12, fontWeight: '700', color: palette.textPrimary }}>
                    End-to-End Encrypted
                  </Text>
                </View>
                <Text style={{ fontSize: 11.5, color: palette.textSecondary, textAlign: 'center', lineHeight: 16 }}>
                  Messages and calls with {getPrimaryDisplayName(conversation.peer)} use X3DH + Double Ratchet. Tap to verify safety numbers.
                </Text>
              </Pressable>
            )
          }
          ListEmptyComponent={
            loadingMsgs ? (
              <ChatMessagesSkeleton />
            ) : messagesError ? (
              <SkeletonErrorState
                title="Couldn't Load Messages"
                message={messagesError}
                onRetry={handleRetryMessages}
              />
            ) : undefined
          }
          renderItem={({ item }) => (
            <TimelineRowItem
              row={item}
              myUserId={myUserId}
              peerHandle={getAtHandle(conversation.peer)}
              isDark={isDark}
              frostedSurface={frostedSurface}
              frostedBorder={frostedBorder}
              maxBubbleWidth={layout.maxMessageBubbleWidth}
              palette={palette}
              onCallPeer={handleCallPeer}
              onLongPressMessage={handleLongPressMessage}
              onRetryOffline={handleRetryOffline}
            />
          )}
        />

        {isScrolledUp && timelineRows.length > 0 ? (
          <Pressable
            onPress={handleJumpToLatest}
            style={[
              styles.jumpLatestBtn,
              {
                backgroundColor: isDark ? 'rgba(30, 41, 59, 0.92)' : 'rgba(255, 255, 255, 0.95)',
                borderColor: frostedBorder,
              },
            ]}
            accessibilityLabel="Jump to latest message"
            testID="chat-jump-latest-btn"
          >
            {newIncomingWhileUp > 0 ? (
              <View style={[styles.jumpUnreadBadge, { backgroundColor: palette.primary }]}>
                <Text style={styles.jumpUnreadText}>
                  {newIncomingWhileUp > 99 ? '99+' : newIncomingWhileUp}
                </Text>
              </View>
            ) : null}
            <ChevronDown size={18} color={palette.primary} />
          </Pressable>
        ) : null}

        {isPeerTyping ? (
          <View style={styles.typingIndicatorRow}>
            <AvatarBadge
              username={conversation.peer.username}
              displayName={conversation.peer.displayName}
              avatarUrl={conversation.peer.avatarUrl}
              size={26}
            />
            <View
              style={[
                styles.typingBubblePill,
                {
                  backgroundColor: frostedSurface,
                  borderColor: frostedBorder,
                },
              ]}
            >
              <TypingDots size={5.5} gap={3.5} color={palette.primary} />
              <Text style={{ fontSize: 12.5, fontWeight: '600', color: palette.textSecondary }}>
                {getPrimaryDisplayName(conversation.peer)} is typing…
              </Text>
            </View>
          </View>
        ) : null}

        <ChatComposer
          conversationId={conversationId}
          palette={palette}
          isDark={isDark}
          frostedBorder={frostedBorder}
          replyTarget={replyTarget}
          editTarget={editTarget}
          attachSheetOpen={attachSheetOpen}
          onSetAttachSheetOpen={setAttachSheetOpen}
          onClearReply={handleClearReplyTarget}
          onCancelEdit={handleCancelEdit}
          onSaveEdit={handleSaveEditComplete}
          onSend={handleSendComposerMessage}
        />
      </View>

      {/* Overflow Conversation Menu Modal */}
      <Modal visible={menuOpen} transparent animationType="fade" onRequestClose={() => setMenuOpen(false)}>
        <Pressable style={styles.menuBackdrop} onPress={() => setMenuOpen(false)}>
          <GlassCard style={[styles.menuSheet, { backgroundColor: palette.bgElevated }]} accentBorder>
            <MenuAction
              icon={<ShieldCheck size={18} color={palette.primary} />}
              label="Verify Safety Number"
              onPress={() => {
                setMenuOpen(false);
                setSafetyModalOpen(true);
              }}
              palette={palette}
            />
            <MenuAction
              icon={<Timer size={18} color={palette.primary} />}
              label="Disappearing Messages Timer"
              onPress={() => {
                setMenuOpen(false);
                setDisappearingOpen(true);
              }}
              palette={palette}
            />
            <MenuAction
              icon={<Search size={18} color={palette.primary} />}
              label="Search Messages"
              onPress={() => {
                setMenuOpen(false);
                setSearchOpen(true);
              }}
              palette={palette}
            />
            <MenuAction
              icon={<Ban size={18} color={palette.warning} />}
              label={conversation.peer.isBlocked ? 'Unblock Contact' : 'Block Contact'}
              onPress={() => void handleBlockToggle()}
              palette={palette}
            />
            <MenuAction
              icon={<Trash2 size={18} color={palette.error} />}
              label="Clear Chat History"
              danger
              onPress={handleDeleteChat}
              palette={palette}
            />
          </GlassCard>
        </Pressable>
      </Modal>

      {/* Attachment picker modal is rendered inside ChatComposer */}

      {/* Long-Press Message Context Sheet */}
      <Modal
        visible={Boolean(contextItem)}
        transparent
        animationType="fade"
        onRequestClose={() => setContextItem(null)}
      >
        <Pressable style={styles.menuBackdrop} onPress={() => setContextItem(null)}>
          {contextItem ? (() => {
            const contextNowMs = Date.now();
            const isCtxDeleted =
              Boolean(contextItem.record.deletedAt) ||
              Boolean(contextItem.record.messageMetadata?.isDeletedForEveryone);
            const isCtxLocal = contextItem.record.id.startsWith('local-');
            const isCtxMine = contextItem.record.senderId === myUserId;
            const ctxText = contextItem.decrypted?.text?.trim() ?? '';
            const ctxEditAllowed =
              !isCtxLocal &&
              (contextItem.record.messageType ?? 'text') === 'text' &&
              (contextItem.record.deliveryStatus as string) !== 'failed' &&
              (contextItem.record.deliveryStatus as string) !== 'sending' &&
              (contextItem.record.deliveryStatus as string) !== 'pending' &&
              canEditMessage({
                senderId: contextItem.record.senderId,
                myUserId,
                sentAt: contextItem.record.sentAt,
                deletedAt: contextItem.record.deletedAt,
                expiredAt: contextItem.record.expiredAt,
                isDeletedForEveryone: contextItem.record.messageMetadata?.isDeletedForEveryone,
                nowMs: contextNowMs,
              });
            const editRemSec = ctxEditAllowed
              ? Math.ceil(getRemainingEditMs(contextItem.record.sentAt, contextNowMs) / 1000)
              : 0;

            return (
              <Pressable onPress={(e) => e.stopPropagation()}>
                <GlassCard style={[styles.menuSheet, { backgroundColor: palette.bgElevated }]} accentBorder>
                  <View
                    style={[
                      styles.menuPreviewBox,
                      {
                        backgroundColor: palette.bgSecondary,
                        borderColor: palette.borderSubtle,
                      },
                    ]}
                  >
                    <Text
                      numberOfLines={2}
                      style={{ fontSize: 12.5, lineHeight: 17, color: palette.textSecondary }}
                    >
                      {isCtxDeleted
                        ? 'This message was deleted'
                        : ctxText ||
                          (contextItem.decrypted?.attachments?.length
                            ? 'Encrypted media attachment'
                            : 'Encrypted message')}
                    </Text>
                  </View>

                  <MenuAction
                    icon={<Info size={18} color={palette.primary} />}
                    label="Info"
                    onPress={() => {
                      setInfoMessageId(contextItem.record.id);
                      setContextItem(null);
                    }}
                    palette={palette}
                  />

                  {ctxEditAllowed && ctxText.length > 0 ? (
                    <MenuAction
                      icon={<Pencil size={18} color={palette.primary} />}
                      label={`Edit (${editRemSec >= 60 ? `${Math.ceil(editRemSec / 60)}m` : `${editRemSec}s`} left)`}
                      onPress={() => {
                        if (replyTarget && !editTarget) {
                          preEditReplyRef.current = replyTarget;
                        }
                        setEditTarget(contextItem);
                        setReplyTarget(null);
                        setContextItem(null);
                      }}
                      palette={palette}
                    />
                  ) : null}

                  {!isCtxDeleted && ctxText.length > 0 ? (
                    <MenuAction
                      icon={<Copy size={18} color={palette.primary} />}
                      label="Copy"
                      onPress={async () => {
                        const textToCopy = contextItem.decrypted?.text ?? '';
                        setContextItem(null);
                        try {
                          await Clipboard.setStringAsync(textToCopy);
                          showCopyFeedback('Copied to clipboard');
                        } catch {
                          showCopyFeedback('Unable to copy to clipboard', true);
                        }
                      }}
                      palette={palette}
                    />
                  ) : null}

                  {!isCtxDeleted &&
                  !isCtxLocal &&
                  (contextItem.record.deliveryStatus as string) !== 'failed' &&
                  (contextItem.record.deliveryStatus as string) !== 'sending' ? (
                    <MenuAction
                      icon={<Reply size={18} color={palette.primary} />}
                      label="Reply"
                      onPress={() => {
                        setReplyTarget({
                          messageId: contextItem.record.id,
                          senderId: contextItem.record.senderId,
                          snippet:
                            contextItem.decrypted?.text?.slice(0, 60) ||
                            (contextItem.decrypted?.attachments?.length ? 'Attachment' : 'Message'),
                        });
                        setContextItem(null);
                      }}
                      palette={palette}
                    />
                  ) : null}

                  {!isCtxDeleted && ctxText.length > 0 && !isCtxLocal ? (
                    <MenuAction
                      icon={<Forward size={18} color={palette.primary} />}
                      label="Forward"
                      onPress={() => {
                        const target = contextItem;
                        setContextItem(null);
                        setForwardSearch('');
                        setForwardTargetItem(target);
                      }}
                      palette={palette}
                    />
                  ) : null}

                  <View style={[styles.menuDivider, { backgroundColor: palette.borderSubtle }]} />

                  <MenuAction
                    icon={<Trash2 size={18} color={palette.error} />}
                    label={isCtxMine && !isCtxDeleted && !isCtxLocal ? 'Delete' : 'Delete for Me'}
                    danger
                    onPress={() => {
                      const target = contextItem;
                      setContextItem(null);
                      setDeleteError(null);
                      setDeleteConfirmItem(target);
                    }}
                    palette={palette}
                  />
                </GlassCard>
              </Pressable>
            );
          })() : null}
        </Pressable>
      </Modal>

      {/* Forward Message Picker Modal */}
      <Modal
        visible={Boolean(forwardTargetItem)}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!forwardingBusyId) {
            setForwardTargetItem(null);
            setForwardSearch('');
          }
        }}
      >
        <Pressable
          style={styles.menuBackdrop}
          onPress={() => {
            if (!forwardingBusyId) {
              setForwardTargetItem(null);
              setForwardSearch('');
            }
          }}
        >
          <Pressable onPress={(e) => e.stopPropagation()}>
            <GlassCard style={[styles.menuSheet, { backgroundColor: palette.bgElevated, maxHeight: 440 }]} accentBorder>
              <Text style={[styles.confirmTitle, { color: palette.textPrimary }]}>
                Forward Message
              </Text>
              <Text numberOfLines={2} style={{ fontSize: 12.5, color: palette.textSecondary, marginBottom: 4 }}>
                {forwardTargetItem?.decrypted?.text ?? ''}
              </Text>
              <TextInput
                value={forwardSearch}
                onChangeText={setForwardSearch}
                placeholder="Search contacts or chats…"
                placeholderTextColor={palette.textMuted}
                style={[
                  styles.forwardSearchInput,
                  {
                    backgroundColor: palette.bgSecondary,
                    borderColor: palette.borderSubtle,
                    color: palette.textPrimary,
                  },
                ]}
              />
              <FlatList
                data={allConversations.filter((c) => {
                  const q = forwardSearch.trim().toLowerCase();
                  if (!q) return true;
                  return (
                    c.peer.username.toLowerCase().includes(q) ||
                    (c.peer.displayName ?? '').toLowerCase().includes(q)
                  );
                })}
                keyExtractor={(item) => item.id}
                style={{ maxHeight: 240 }}
                ListEmptyComponent={
                  <Text style={{ paddingVertical: 14, textAlign: 'center', fontSize: 13, color: palette.textMuted }}>
                    No matching conversations
                  </Text>
                }
                renderItem={({ item }) => (
                  <Pressable
                    disabled={Boolean(forwardingBusyId)}
                    onPress={async () => {
                      if (!forwardTargetItem || forwardingBusyId) return;
                      setForwardingBusyId(item.id);
                      try {
                        await forwardMessage({
                          sourceMessage: forwardTargetItem,
                          targetPeerUserId: item.peer.id,
                        });
                        setForwardTargetItem(null);
                        setForwardSearch('');
                        showCopyFeedback(`Forwarded to ${getPrimaryDisplayName(item.peer)}`);
                      } catch (err) {
                        showCopyFeedback(
                          err instanceof Error ? err.message : 'Unable to forward message',
                          true,
                        );
                      } finally {
                        setForwardingBusyId(null);
                      }
                    }}
                    style={({ pressed }) => [
                      styles.forwardRow,
                      {
                        borderBottomColor: palette.borderSubtle,
                        opacity: pressed || forwardingBusyId === item.id ? 0.65 : 1,
                      },
                    ]}
                  >
                    <AvatarBadge
                      username={item.peer.username}
                      displayName={item.peer.displayName}
                      avatarUrl={item.peer.avatarUrl}
                      size={34}
                      variant="soft"
                    />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text numberOfLines={1} style={{ fontSize: 14, fontWeight: '700', color: palette.textPrimary }}>
                        {getPrimaryDisplayName(item.peer)}
                      </Text>
                      <Text numberOfLines={1} style={{ fontSize: 12, color: palette.textMuted }}>
                        @{item.peer.username}
                      </Text>
                    </View>
                    {forwardingBusyId === item.id ? (
                      <ActivityIndicator size="small" color={palette.primary} />
                    ) : (
                      <Forward size={16} color={palette.primary} />
                    )}
                  </Pressable>
                )}
              />
              <Pressable
                disabled={Boolean(forwardingBusyId)}
                onPress={() => {
                  setForwardTargetItem(null);
                  setForwardSearch('');
                }}
                style={[styles.confirmBtn, { borderColor: palette.borderSubtle, marginTop: 6 }]}
              >
                <Text style={[styles.confirmBtnText, { color: palette.textPrimary }]}>Cancel</Text>
              </Pressable>
            </GlassCard>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        visible={Boolean(deleteConfirmItem)}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!deleteBusy) {
            setDeleteConfirmItem(null);
            setDeleteError(null);
          }
        }}
      >
        <Pressable
          style={styles.menuBackdrop}
          onPress={() => {
            if (!deleteBusy) {
              setDeleteConfirmItem(null);
              setDeleteError(null);
            }
          }}
        >
          {deleteConfirmItem ? (() => {
            const isTargetDeleted =
              Boolean(deleteConfirmItem.record.deletedAt) ||
              Boolean(deleteConfirmItem.record.messageMetadata?.isDeletedForEveryone);
            const isTargetLocal = deleteConfirmItem.record.id.startsWith('local-');
            const canDeleteEveryone =
              deleteConfirmItem.record.senderId === myUserId && !isTargetDeleted && !isTargetLocal;

            return (
              <Pressable onPress={(e) => e.stopPropagation()}>
                <GlassCard style={[styles.confirmSheet, { backgroundColor: palette.bgElevated }]} accentBorder>
                  <Text style={[styles.confirmTitle, { color: palette.textPrimary }]}>
                    Delete Message?
                  </Text>
                  <Text style={[styles.confirmBody, { color: palette.textSecondary }]}>
                    {canDeleteEveryone
                      ? 'Choose whether to remove this message only from your devices or for everyone in this chat.'
                      : 'This message will be permanently removed from your account across all devices.'}
                  </Text>
                  {deleteError ? (
                    <Text style={{ fontSize: 12.5, color: palette.error, fontWeight: '600' }}>
                      {deleteError}
                    </Text>
                  ) : null}
                  <View style={styles.confirmActions}>
                    {canDeleteEveryone ? (
                      <Pressable
                        disabled={deleteBusy}
                        onPress={async () => {
                          setDeleteBusy(true);
                          setDeleteError(null);
                          try {
                            await deleteMessageForEveryone(conversationId, deleteConfirmItem.record.id);
                            setDeleteConfirmItem(null);
                          } catch (err) {
                            setDeleteError(
                              err instanceof Error
                                ? err.message
                                : 'Unable to delete message for everyone.',
                            );
                          } finally {
                            setDeleteBusy(false);
                          }
                        }}
                        style={[
                          styles.confirmDangerBtn,
                          { backgroundColor: 'rgba(239, 68, 68, 0.12)', opacity: deleteBusy ? 0.55 : 1 },
                        ]}
                      >
                        {deleteBusy ? (
                          <ActivityIndicator size="small" color={palette.error} />
                        ) : (
                          <Text style={[styles.confirmBtnText, { color: palette.error }]}>
                            Delete for Everyone
                          </Text>
                        )}
                      </Pressable>
                    ) : null}

                    <Pressable
                      disabled={deleteBusy}
                      onPress={async () => {
                        setDeleteBusy(true);
                        setDeleteError(null);
                        try {
                          await deleteMessageForMe(conversationId, deleteConfirmItem.record.id);
                          setDeleteConfirmItem(null);
                        } catch (err) {
                          setDeleteError(
                            err instanceof Error ? err.message : 'Unable to delete message.',
                          );
                        } finally {
                          setDeleteBusy(false);
                        }
                      }}
                      style={[
                        styles.confirmBtn,
                        {
                          backgroundColor: palette.bgSecondary,
                          borderColor: palette.borderSubtle,
                          opacity: deleteBusy ? 0.55 : 1,
                        },
                      ]}
                    >
                      <Text style={[styles.confirmBtnText, { color: palette.error }]}>
                        Delete for Me
                      </Text>
                    </Pressable>

                    <Pressable
                      disabled={deleteBusy}
                      onPress={() => {
                        setDeleteConfirmItem(null);
                        setDeleteError(null);
                      }}
                      style={[
                        styles.confirmBtn,
                        { backgroundColor: palette.bgSecondary, borderColor: palette.borderSubtle },
                      ]}
                    >
                      <Text style={[styles.confirmBtnText, { color: palette.textPrimary }]}>
                        Cancel
                      </Text>
                    </Pressable>
                  </View>
                </GlassCard>
              </Pressable>
            );
          })() : null}
        </Pressable>
      </Modal>

      {copyToast ? (
        <View
          pointerEvents="none"
          style={[
            styles.copyToastPill,
            {
              backgroundColor: copyToast.isError ? palette.error : 'rgba(15, 23, 42, 0.9)',
            },
          ]}
        >
          <Check size={14} color="#FFFFFF" />
          <Text style={styles.copyToastText}>{copyToast.text}</Text>
        </View>
      ) : null}

      <SafetyVerificationModal
        visible={safetyModalOpen}
        peerUserId={conversation.peer.id}
        peerUsername={conversation.peer.username}
        onClose={() => setSafetyModalOpen(false)}
      />

      <DisappearingSettingsModal
        visible={disappearingOpen}
        currentSettings={conversation.disappearingSettings}
        onSave={async (mode, customHours) => {
          await updateDisappearingSettings(conversationId, mode, customHours);
        }}
        onClose={() => setDisappearingOpen(false)}
      />

      <MessageInfoModal
        visible={Boolean(infoMessageId)}
        messageId={infoMessageId}
        conversationId={conversationId}
        onClose={() => setInfoMessageId(null)}
      />

      <ContactProfileModal
        visible={profileModalOpen}
        peer={conversation.peer}
        onClose={() => setProfileModalOpen(false)}
        onStartCall={(callType) => void handleCallPeer(callType)}
        onOpenSafety={() => setSafetyModalOpen(true)}
        onToggleBlock={handleBlockToggle}
        onClearChat={handleDeleteChat}
      />
    </View>
  );
};

const ExpiryCountdownBadge = memo<{
  expiresAt: string;
  isMine: boolean;
  warningColor: string;
}>(({ expiresAt, isMine, warningColor }) => {
  const [label, setLabel] = useState(() => formatRemainingCountdown(expiresAt, Date.now()));

  useEffect(() => {
    setLabel(formatRemainingCountdown(expiresAt, Date.now()));
    const id = setInterval(() => {
      if (AppState.currentState === 'active') {
        setLabel(formatRemainingCountdown(expiresAt, Date.now()));
      }
    }, 1000);
    return () => clearInterval(id);
  }, [expiresAt]);

  if (!label) return null;
  return (
    <Text
      style={{
        fontSize: 10.5,
        fontWeight: '700',
        color: isMine ? '#E0F2FE' : warningColor,
      }}
    >
      ⏱ {label}
    </Text>
  );
});

const TimelineRowItem = memo<{
  row: TimelineRow;
  myUserId?: string;
  peerHandle?: string;
  isDark: boolean;
  frostedSurface: string;
  frostedBorder: string;
  maxBubbleWidth: number;
  palette: ReturnType<typeof useThemeStore.getState>['palette'];
  onCallPeer: (callType: 'audio' | 'video') => Promise<void>;
  onLongPressMessage: (msg: ChatMessageItem) => void;
  onRetryOffline: (clientMessageId: string) => void;
}>(({
  row,
  myUserId,
  peerHandle,
  isDark,
  frostedSurface,
  frostedBorder,
  maxBubbleWidth,
  palette,
  onCallPeer,
  onLongPressMessage,
  onRetryOffline,
}) => {
  if (row.kind === 'day') {
    return (
      <View style={styles.dayPillWrap}>
        <View
          style={[
            styles.dayPill,
            {
              backgroundColor: frostedSurface,
              borderColor: frostedBorder,
              borderWidth: 1,
            },
          ]}
        >
          <Text style={{ fontSize: 11.5, fontWeight: '700', color: palette.textSecondary }}>
            {row.label}
          </Text>
        </View>
      </View>
    );
  }

  if (row.kind === 'unread') {
    return (
      <View style={styles.unreadDividerWrap} testID="chat-unread-divider">
        <View style={[styles.unreadDividerLine, { backgroundColor: palette.primarySoft }]} />
        <View
          style={[
            styles.unreadDividerPill,
            {
              backgroundColor: palette.primarySoft,
              borderColor: palette.glassAccentBorder,
            },
          ]}
        >
          <Text style={{ fontSize: 11, fontWeight: '800', color: palette.primary }}>
            {row.count === 1 ? '1 Unread Message' : `${row.count} Unread Messages`}
          </Text>
        </View>
        <View style={[styles.unreadDividerLine, { backgroundColor: palette.primarySoft }]} />
      </View>
    );
  }

  if (row.kind === 'system') {
    return (
      <View style={styles.systemWrap}>
        <Text style={[styles.systemText, { color: palette.textSecondary }]}>
          {row.text}
        </Text>
      </View>
    );
  }

  if (row.kind === 'call') {
    const c = row.call;
    const isMissed = c.callStatus === 'missed' || c.callStatus === 'declined' || c.callStatus === 'failed';
    const iconColor = isMissed ? palette.error : palette.primary;
    const CallIcon =
      isMissed
        ? PhoneMissed
        : c.direction === 'incoming'
          ? PhoneIncoming
          : PhoneOutgoing;
    const durationSec = resolveCallDurationSeconds(c);
    const hasTalkDuration = durationSec > 0 || c.callStatus === 'completed';
    const statusLabel = hasTalkDuration
      ? `${c.callType === 'video' ? 'Video' : 'Voice'} call · ${formatCallLogDuration(durationSec)}`
      : `${c.callStatus.charAt(0).toUpperCase()}${c.callStatus.slice(1)} ${c.callType} call`;
    const detailSubtitle =
      durationSec > 0
        ? `${formatTimeShort(c.startedAt)} · Talked ${formatHumanTalkDuration(durationSec)} · Tap to call back`
        : `${formatTimeShort(c.startedAt)} · Tap to call back`;
    return (
      <View style={styles.callCardWrap}>
        <Pressable
          onPress={() => void onCallPeer(c.callType)}
          style={[
            styles.callCard,
            {
              backgroundColor: frostedSurface,
              borderColor: frostedBorder,
            },
          ]}
        >
          <CallIcon size={16} color={iconColor} />
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 13, fontWeight: '700', color: palette.textPrimary }}>
              {statusLabel}
            </Text>
            <Text style={{ fontSize: 11, color: palette.textMuted }}>
              {detailSubtitle}
            </Text>
          </View>
          {c.callType === 'video' ? (
            <Video size={16} color={palette.primary} />
          ) : (
            <Phone size={16} color={palette.primary} />
          )}
        </Pressable>
      </View>
    );
  }

  const msg = row.item;
  const isMine = msg.record.senderId === myUserId;
  const isDeleted =
    Boolean(msg.record.deletedAt) || Boolean(msg.record.messageMetadata?.isDeletedForEveryone);
  const rawDeliveryStatus = msg.record.deliveryStatus as string;
  const needsRetry =
    isMine &&
    (rawDeliveryStatus === 'failed' ||
      rawDeliveryStatus === 'pending' ||
      rawDeliveryStatus === 'sending') &&
    Boolean(msg.record.clientMessageId);

  return (
    <Pressable
      delayLongPress={280}
      onLongPress={() => onLongPressMessage(msg)}
      accessibilityActions={[{ name: 'longpress', label: 'Message actions' }]}
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === 'longpress') {
          onLongPressMessage(msg);
        }
      }}
      style={({ pressed }) => [
        styles.bubbleRow,
        {
          justifyContent: isMine ? 'flex-end' : 'flex-start',
          opacity: pressed ? 0.88 : 1,
        },
      ]}
    >
      {isMine && !isDeleted ? (
        <LinearGradient
          colors={isDark ? ['#2563EB', '#4F46E5'] : ['#3B82F6', '#4E82F9']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[
            styles.bubbleBase,
            styles.bubbleMine,
            { maxWidth: maxBubbleWidth },
          ]}
        >
          <BubbleBody
            msg={msg}
            isMine
            peerHandle={peerHandle}
            isDeleted={isDeleted}
            palette={palette}
            onRetry={needsRetry ? () => onRetryOffline(msg.record.clientMessageId) : undefined}
          />
        </LinearGradient>
      ) : (
        <View
          style={[
            styles.bubbleBase,
            styles.bubblePeer,
            {
              maxWidth: maxBubbleWidth,
              backgroundColor: isDark ? 'rgba(20, 32, 58, 0.78)' : 'rgba(255, 255, 255, 0.78)',
              borderColor: frostedBorder,
              borderWidth: 1,
            },
          ]}
        >
          <BubbleBody
            msg={msg}
            isMine={false}
            peerHandle={peerHandle}
            isDeleted={isDeleted}
            palette={palette}
          />
        </View>
      )}
    </Pressable>
  );
});

const ChatComposer = memo<{
  conversationId: string;
  palette: ReturnType<typeof useThemeStore.getState>['palette'];
  isDark: boolean;
  frostedBorder: string;
  replyTarget: DecryptedMessageContent['replyTo'] | null;
  editTarget: ChatMessageItem | null;
  attachSheetOpen: boolean;
  onSetAttachSheetOpen: (open: boolean) => void;
  onClearReply: () => void;
  onCancelEdit: () => void;
  onSaveEdit: (messageId: string, newText: string) => Promise<void>;
  onSend: (params: {
    text: string;
    attachments: EncryptedMediaAttachment[];
    mediaIds: string[];
  }) => Promise<void>;
}>(({
  conversationId,
  palette,
  isDark,
  frostedBorder,
  replyTarget,
  editTarget,
  attachSheetOpen,
  onSetAttachSheetOpen,
  onClearReply,
  onCancelEdit,
  onSaveEdit,
  onSend,
}) => {
  const [draft, setDraft] = useState(
    () => useChatStore.getState().draftsByConversation[conversationId] ?? '',
  );
  const [stagedAttachments, setStagedAttachments] = useState<StagedAttachment[]>([]);
  const [previewMediaItems, setPreviewMediaItems] = useState<PendingMediaItem[]>([]);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [sendingMessage, setSendingMessage] = useState(false);
  const [editTick, setEditTick] = useState(Date.now());
  const composerInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const preEditDraftRef = useRef<string | null>(null);
  const draftRef = useRef('');
  draftRef.current = draft;

  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTypingStartSentAtRef = useRef<number>(0);
  const isCurrentlyTypingRef = useRef<boolean>(false);

  const audioRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderState = useAudioRecorderState(audioRecorder, 250);

  const emitTyping = useCallback(
    (active: boolean) => {
      const sock = getSocket();
      if (!sock?.connected || !conversationId) {
        isCurrentlyTypingRef.current = false;
        lastTypingStartSentAtRef.current = 0;
        return;
      }
      if (active) {
        const now = Date.now();
        if (isCurrentlyTypingRef.current && now - lastTypingStartSentAtRef.current < 2000) {
          return;
        }
        isCurrentlyTypingRef.current = true;
        lastTypingStartSentAtRef.current = now;
        sock.emit('typing:start', { conversationId });
        return;
      }
      if (!isCurrentlyTypingRef.current) return;
      isCurrentlyTypingRef.current = false;
      lastTypingStartSentAtRef.current = 0;
      sock.emit('typing:stop', { conversationId });
    },
    [conversationId],
  );

  useEffect(() => {
    let cancelled = false;
    setStagedAttachments([]);
    setPreviewMediaItems([]);
    preEditDraftRef.current = null;
    const inMemDraft = useChatStore.getState().draftsByConversation[conversationId] ?? '';
    setDraft(inMemDraft);
    void getMeta(`heyvo_draft_${conversationId}`)
      .then((savedDraft) => {
        if (!cancelled && !inMemDraft && savedDraft) {
          setDraft(savedDraft);
          useChatStore.getState().setDraft(conversationId, savedDraft);
        }
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
      if (typingTimerRef.current) {
        clearTimeout(typingTimerRef.current);
        typingTimerRef.current = null;
      }
      if (isCurrentlyTypingRef.current) {
        isCurrentlyTypingRef.current = false;
        lastTypingStartSentAtRef.current = 0;
        const sock = getSocket();
        if (sock?.connected && conversationId) {
          sock.emit('typing:stop', { conversationId });
        }
      }
    };
  }, [conversationId]);

  useEffect(() => {
    if (editTarget) {
      if (preEditDraftRef.current === null) {
        preEditDraftRef.current = draftRef.current;
      }
      setDraft(editTarget.decrypted?.text ?? '');
      setEditTick(Date.now());
      const id = setInterval(() => {
        if (AppState.currentState === 'active') setEditTick(Date.now());
      }, 1000);
      requestAnimationFrame(() => composerInputRef.current?.focus());
      return () => clearInterval(id);
    }
    if (preEditDraftRef.current !== null) {
      const restored = preEditDraftRef.current;
      preEditDraftRef.current = null;
      setDraft(restored);
      if (conversationId) {
        useChatStore.getState().setDraft(conversationId, restored);
        void setMeta(`heyvo_draft_${conversationId}`, restored).catch(() => undefined);
      }
    }
    return undefined;
  }, [editTarget, conversationId]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') {
        if (typingTimerRef.current) {
          clearTimeout(typingTimerRef.current);
          typingTimerRef.current = null;
        }
        emitTyping(false);
      }
    });
    return () => sub.remove();
  }, [emitTyping]);

  useEffect(() => {
    return () => {
      try {
        void audioRecorder.stop().catch(() => undefined);
      } catch {
        // Recorder not active
      }
      void AudioModule.setAudioModeAsync({ allowsRecording: false }).catch(() => undefined);
    };
  }, [audioRecorder]);

  const handleDraftChange = (val: string) => {
    setDraft(val);
    if (!editTarget && conversationId) {
      useChatStore.getState().setDraft(conversationId, val);
      void setMeta(`heyvo_draft_${conversationId}`, val).catch(() => undefined);
    }
    if (typingTimerRef.current) {
      clearTimeout(typingTimerRef.current);
      typingTimerRef.current = null;
    }
    if (val.trim().length > 0) {
      emitTyping(true);
      typingTimerRef.current = setTimeout(() => emitTyping(false), 2400);
    } else {
      emitTyping(false);
    }
  };

  const encryptAndUploadLocalFile = async (
    uri: string,
    fileName: string,
    mimeType: string,
  ): Promise<EncryptedMediaAttachment> => {
    const f = new File(uri);
    const plainBytes = await f.bytes();
    if (plainBytes.byteLength === 0 || plainBytes.byteLength > 4.5 * 1024 * 1024) {
      throw new Error('File must be under 4.5 MB before encryption.');
    }
    const encrypted = encryptMediaBytes({ plainBytes, fileName, mimeType });
    const uploaded = await api.uploadEncryptedBinary(
      conversationId,
      encrypted.sha256,
      encrypted.ciphertextBytes,
    );
    return {
      mediaId: uploaded.mediaId,
      fileName: encrypted.fileName,
      mimeType: encrypted.mimeType,
      sizeBytes: encrypted.sizeBytes,
      sha256: uploaded.sha256,
      keyBase64: encrypted.keyBase64,
      ivBase64: encrypted.ivBase64,
    };
  };

  const handleUploadLocalFile = async (uri: string, fileName: string, mimeType: string) => {
    if (stagedAttachments.length >= 5) {
      Alert.alert('Attachment Limit', 'You can attach up to 5 encrypted files per message.');
      return;
    }
    setUploadingMedia(true);
    try {
      const attachment = await encryptAndUploadLocalFile(uri, fileName, mimeType);
      setStagedAttachments((prev) => [...prev, { attachment }]);
    } catch (err) {
      Alert.alert('Upload Failed', err instanceof Error ? err.message : 'Unable to encrypt file.');
    } finally {
      setUploadingMedia(false);
    }
  };

  const pickImageOrVideo = async () => {
    onSetAttachSheetOpen(false);
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission Required', 'Allow photo library access to share encrypted media.');
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images', 'videos'],
      allowsMultipleSelection: true,
      selectionLimit: Math.max(1, 5 - stagedAttachments.length),
      quality: 0.85,
    });
    if (res.canceled || !res.assets?.length) return;
    const picked: PendingMediaItem[] = res.assets.slice(0, 5).map((asset, i) => ({
      uri: asset.uri,
      fileName:
        asset.fileName ||
        `media_${Date.now()}_${i}.${asset.type === 'video' ? 'mp4' : 'jpg'}`,
      mimeType:
        asset.mimeType || (asset.type === 'video' ? 'video/mp4' : 'image/jpeg'),
      isVideo: asset.type === 'video',
    }));
    setPreviewMediaItems(picked);
  };

  const handleAddMorePreviewMedia = async () => {
    const remaining = Math.max(0, 5 - previewMediaItems.length);
    if (remaining === 0) return;
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return;
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images', 'videos'],
      allowsMultipleSelection: true,
      selectionLimit: remaining,
      quality: 0.85,
    });
    if (res.canceled || !res.assets?.length) return;
    const extra: PendingMediaItem[] = res.assets.slice(0, remaining).map((asset, i) => ({
      uri: asset.uri,
      fileName:
        asset.fileName ||
        `media_${Date.now()}_${i}.${asset.type === 'video' ? 'mp4' : 'jpg'}`,
      mimeType:
        asset.mimeType || (asset.type === 'video' ? 'video/mp4' : 'image/jpeg'),
      isVideo: asset.type === 'video',
    }));
    setPreviewMediaItems((prev) => [...prev, ...extra].slice(0, 5));
  };

  const handleConfirmPreviewMedia = async (
    caption: string,
    finalItems: PendingMediaItem[],
  ) => {
    if (uploadingMedia || sendingMessage || finalItems.length === 0) return;
    setUploadingMedia(true);
    setSendingMessage(true);
    try {
      const uploadedAttachments: EncryptedMediaAttachment[] = [
        ...stagedAttachments.map((s) => s.attachment),
      ];
      for (const item of finalItems) {
        if (uploadedAttachments.length >= 5) break;
        const att = await encryptAndUploadLocalFile(
          item.uri,
          item.fileName,
          item.mimeType,
        );
        uploadedAttachments.push(att);
      }
      setPreviewMediaItems([]);
      setStagedAttachments([]);
      setDraft('');
      if (conversationId) {
        useChatStore.getState().clearDraft(conversationId);
        void setMeta(`heyvo_draft_${conversationId}`, '').catch(() => undefined);
      }
      await onSend({
        text: caption.trim(),
        attachments: uploadedAttachments,
        mediaIds: uploadedAttachments.map((a) => a.mediaId),
      });
    } catch (err) {
      Alert.alert(
        'Upload Failed',
        err instanceof Error ? err.message : 'Unable to encrypt & send selected media.',
      );
    } finally {
      setUploadingMedia(false);
      setSendingMessage(false);
    }
  };

  const pickDocument = async () => {
    onSetAttachSheetOpen(false);
    const res = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
    if (res.canceled || !res.assets[0]) return;
    const doc = res.assets[0];
    await handleUploadLocalFile(
      doc.uri,
      doc.name || 'document.bin',
      doc.mimeType || 'application/octet-stream',
    );
  };

  const capturePhotoOrVideo = async () => {
    onSetAttachSheetOpen(false);
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission Required', 'Allow camera access to capture encrypted photos or videos.');
      return;
    }
    const res = await ImagePicker.launchCameraAsync({
      mediaTypes: ['images', 'videos'],
      quality: 0.85,
    });
    if (res.canceled || !res.assets[0]) return;
    const asset = res.assets[0];
    setPreviewMediaItems([
      {
        uri: asset.uri,
        fileName:
          asset.fileName ||
          `camera_${Date.now()}.${asset.type === 'video' ? 'mp4' : 'jpg'}`,
        mimeType:
          asset.mimeType || (asset.type === 'video' ? 'video/mp4' : 'image/jpeg'),
        isVideo: asset.type === 'video',
      },
    ]);
  };

  const startVoiceRecording = async () => {
    onSetAttachSheetOpen(false);
    try {
      const perm = await AudioModule.requestRecordingPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Microphone Permission', 'Allow microphone access to record encrypted voice notes.');
        return;
      }
      await AudioModule.setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
      });
      await audioRecorder.prepareToRecordAsync();
      audioRecorder.record();
    } catch (err) {
      Alert.alert('Voice Note Error', err instanceof Error ? err.message : 'Unable to start audio recording.');
    }
  };

  const cancelVoiceRecording = async () => {
    try {
      await audioRecorder.stop();
      await AudioModule.setAudioModeAsync({ allowsRecording: false });
    } catch {
      // ignore
    }
  };

  const stopAndStageVoiceNote = async () => {
    try {
      await audioRecorder.stop();
      await AudioModule.setAudioModeAsync({ allowsRecording: false });
      const uri = audioRecorder.uri;
      if (uri) {
        await handleUploadLocalFile(uri, `voice_${Date.now()}.m4a`, 'audio/m4a');
      }
    } catch (err) {
      Alert.alert('Voice Note Error', err instanceof Error ? err.message : 'Unable to encrypt voice note.');
    }
  };

  const handleSendOrSaveEdit = async () => {
    if (sendingMessage) return;
    const trimmed = draft.trim();
    if (!trimmed && stagedAttachments.length === 0) return;

    setSendingMessage(true);
    if (typingTimerRef.current) {
      clearTimeout(typingTimerRef.current);
      typingTimerRef.current = null;
    }
    emitTyping(false);

    try {
      if (editTarget) {
        try {
          await onSaveEdit(editTarget.record.id, trimmed);
        } catch (err) {
          Alert.alert('Edit Unavailable', err instanceof Error ? err.message : 'Edit failed.');
        }
        return;
      }

      const attachments = stagedAttachments.map((s) => s.attachment);
      const mediaIds = attachments.map((a) => a.mediaId);
      setDraft('');
      if (conversationId) {
        useChatStore.getState().clearDraft(conversationId);
        void setMeta(`heyvo_draft_${conversationId}`, '').catch(() => undefined);
      }
      setStagedAttachments([]);

      await onSend({
        text: trimmed,
        attachments,
        mediaIds,
      });
    } finally {
      setSendingMessage(false);
    }
  };

  return (
    <>
      <View style={styles.composerOuter}>
        {replyTarget ? (
          <View style={[styles.contextBanner, { backgroundColor: palette.primarySoft }]}>
            <Reply size={14} color={palette.primary} />
            <Text numberOfLines={1} style={{ flex: 1, fontSize: 12.5, color: palette.textPrimary }}>
              Replying: {replyTarget.snippet}
            </Text>
            <Pressable onPress={onClearReply}>
              <X size={16} color={palette.textMuted} />
            </Pressable>
          </View>
        ) : null}

        {editTarget ? (
          <View style={[styles.contextBanner, { backgroundColor: palette.primarySoft }]}>
            <Pencil size={14} color={palette.primary} />
            <Text numberOfLines={1} style={{ flex: 1, fontSize: 12.5, color: palette.primary, fontWeight: '700' }}>
              Editing message ({Math.ceil(getRemainingEditMs(editTarget.record.sentAt, editTick) / 1000)}s left)
            </Text>
            <Pressable onPress={onCancelEdit}>
              <X size={16} color={palette.textMuted} />
            </Pressable>
          </View>
        ) : null}

        {stagedAttachments.length > 0 ? (
          <View style={styles.stagedRow}>
            {stagedAttachments.map((st, idx) => (
              <View
                key={st.attachment.mediaId}
                style={[styles.stagedChip, { backgroundColor: palette.primarySoft }]}
              >
                <Text numberOfLines={1} style={{ fontSize: 12, color: palette.primary, maxWidth: 120 }}>
                  {st.attachment.fileName}
                </Text>
                <Pressable
                  onPress={() =>
                    setStagedAttachments((prev) => prev.filter((_, i) => i !== idx))
                  }
                >
                  <X size={14} color={palette.primary} />
                </Pressable>
              </View>
            ))}
          </View>
        ) : null}

        {recorderState.isRecording ? (
          <View style={[styles.recordingBar, { backgroundColor: palette.errorSoft }]}>
            <View style={[styles.recordDot, { backgroundColor: palette.error }]} />
            <Text style={{ flex: 1, fontSize: 13.5, fontWeight: '700', color: palette.error }}>
              Recording voice note · {Math.max(0, Math.round((recorderState.durationMillis ?? 0) / 1000))}s
            </Text>
            <Pressable onPress={() => void cancelVoiceRecording()} style={styles.attachBtn}>
              <X size={18} color={palette.error} />
            </Pressable>
            <Pressable
              onPress={() => void stopAndStageVoiceNote()}
              style={[styles.sendBtn, { backgroundColor: palette.error }]}
            >
              <Square size={16} color="#FFFFFF" fill="#FFFFFF" />
            </Pressable>
          </View>
        ) : (
          <View style={styles.inputRow}>
            {!editTarget ? (
              <Pressable
                onPress={() => onSetAttachSheetOpen(true)}
                disabled={uploadingMedia}
                accessibilityRole="button"
                accessibilityLabel="Add attachment or voice note"
                style={[
                  styles.attachBtn,
                  {
                    backgroundColor: isDark
                      ? 'rgba(20, 34, 64, 0.56)'
                      : 'rgba(255, 255, 255, 0.64)',
                    borderColor: frostedBorder,
                  },
                ]}
              >
                {uploadingMedia ? (
                  <ActivityIndicator size="small" color={palette.primary} />
                ) : (
                  <Plus size={20} strokeWidth={2.2} color={palette.textPrimary} />
                )}
              </Pressable>
            ) : null}

            <TextInput
              ref={composerInputRef}
              value={draft}
              onChangeText={handleDraftChange}
              placeholder={editTarget ? 'Update message…' : 'Message'}
              placeholderTextColor={isDark ? 'rgba(148, 163, 184, 0.72)' : '#64748B'}
              multiline
              style={[
                styles.composerInput,
                {
                  backgroundColor: isDark
                    ? 'rgba(20, 34, 64, 0.56)'
                    : 'rgba(255, 255, 255, 0.68)',
                  color: palette.textPrimary,
                  borderColor: frostedBorder,
                },
              ]}
            />

            {draft.trim() || stagedAttachments.length > 0 || editTarget ? (
              <Pressable
                onPress={() => void handleSendOrSaveEdit()}
                accessibilityRole="button"
                accessibilityLabel={editTarget ? 'Save edited message' : 'Send message'}
                style={[
                  styles.sendBtn,
                  {
                    backgroundColor: isDark
                      ? 'rgba(59, 130, 246, 0.88)'
                      : 'rgba(59, 130, 246, 0.86)',
                  },
                ]}
              >
                {editTarget ? <Check size={18} color="#FFFFFF" /> : <Send size={17} color="#FFFFFF" />}
              </Pressable>
            ) : (
              <Pressable
                onPress={() => composerInputRef.current?.focus()}
                onLongPress={() => void startVoiceRecording()}
                disabled={uploadingMedia}
                accessibilityRole="button"
                accessibilityLabel="Send or long press for voice note"
                style={[
                  styles.sendBtn,
                  {
                    backgroundColor: isDark
                      ? 'rgba(59, 130, 246, 0.34)'
                      : 'rgba(136, 179, 250, 0.52)',
                  },
                ]}
              >
                <Send size={17} color="#FFFFFF" />
              </Pressable>
            )}
          </View>
        )}
      </View>

      <PhotoSendingPreviewModal
        visible={previewMediaItems.length > 0}
        items={previewMediaItems}
        initialCaption={draft}
        submitting={uploadingMedia || sendingMessage}
        onAddMore={() => void handleAddMorePreviewMedia()}
        onConfirm={(caption, finalItems) => void handleConfirmPreviewMedia(caption, finalItems)}
        onCancel={() => setPreviewMediaItems([])}
      />

      <Modal
        visible={attachSheetOpen}
        transparent
        animationType="fade"
        onRequestClose={() => onSetAttachSheetOpen(false)}
      >
        <Pressable style={styles.menuBackdrop} onPress={() => onSetAttachSheetOpen(false)}>
          <GlassCard style={[styles.menuSheet, { backgroundColor: palette.bgElevated }]} accentBorder>
            <MenuAction
              icon={<Camera size={18} color={palette.primary} />}
              label="Take Photo or Video (Encrypted)"
              onPress={() => void capturePhotoOrVideo()}
              palette={palette}
            />
            <MenuAction
              icon={<ImageIcon size={18} color={palette.primary} />}
              label="Photo or Video Library (Encrypted)"
              onPress={() => void pickImageOrVideo()}
              palette={palette}
            />
            <MenuAction
              icon={<Mic size={18} color={palette.primary} />}
              label="Record Voice Note (Encrypted)"
              onPress={() => void startVoiceRecording()}
              palette={palette}
            />
            <MenuAction
              icon={<FileUp size={18} color={palette.primary} />}
              label="Document or Audio File (Encrypted)"
              onPress={() => void pickDocument()}
              palette={palette}
            />
          </GlassCard>
        </Pressable>
      </Modal>
    </>
  );
});

const BubbleBody = memo<{
  msg: ChatMessageItem;
  isMine: boolean;
  peerHandle?: string;
  isDeleted: boolean;
  palette: ReturnType<typeof useThemeStore.getState>['palette'];
  onRetry?: () => void;
}>(({ msg, isMine, peerHandle, isDeleted, palette, onRetry }) => {
  if (isDeleted) {
    return (
      <Text
        style={{
          fontSize: 13.5,
          fontStyle: 'italic',
          color: palette.textMuted,
        }}
      >
        {isMine ? 'This message was deleted by you' : `This message was deleted by ${peerHandle || '@user'}`}
      </Text>
    );
  }

  return (
    <View style={{ gap: 5 }}>
      {msg.decrypted?.replyTo ? (
        <View
          style={{
            borderLeftWidth: 3,
            borderLeftColor: isMine ? '#E0F2FE' : palette.primary,
            paddingLeft: 8,
            paddingVertical: 2,
          }}
        >
          <Text
            numberOfLines={2}
            style={{
              fontSize: 12,
              color: isMine ? 'rgba(255,255,255,0.85)' : palette.textSecondary,
            }}
          >
            {msg.decrypted.replyTo.snippet}
          </Text>
        </View>
      ) : null}

      {msg.decrypted?.attachments?.map((att) => (
        <EncryptedAttachmentView key={att.mediaId} attachment={att} isMine={isMine} />
      ))}

      {msg.decrypted?.text ? (
        <Text
          style={{
            fontSize: 15,
            lineHeight: 21,
            color: isMine ? '#FFFFFF' : palette.textPrimary,
          }}
        >
          {msg.decrypted.text}
        </Text>
      ) : !msg.decrypted ? (
        <Text
          style={{
            fontSize: 13,
            fontStyle: 'italic',
            color: isMine ? 'rgba(255,255,255,0.85)' : palette.textSecondary,
          }}
        >
          {msg.decryptError ?? 'Encrypted message'}
        </Text>
      ) : null}

      <View style={styles.metaFooter}>
        {msg.record.expiresAt ? (
          <ExpiryCountdownBadge
            expiresAt={msg.record.expiresAt}
            isMine={isMine}
            warningColor={palette.warning}
          />
        ) : null}
        {msg.record.isEdited ? (
          <Text
            style={{
              fontSize: 10.5,
              color: isMine ? 'rgba(255,255,255,0.78)' : palette.textMuted,
            }}
          >
            Edited
          </Text>
        ) : null}
        <Text
          style={{
            fontSize: 10.5,
            color: isMine ? 'rgba(255,255,255,0.82)' : palette.textMuted,
          }}
        >
          {formatTimeShort(msg.record.sentAt)}
        </Text>
        {isMine ? <DeliveryTickIcon status={msg.record.deliveryStatus} lightBg /> : null}
      </View>
      {onRetry ? (
        <Pressable onPress={onRetry} style={styles.retryQueuedPill}>
          <RotateCcw size={11} color="#FFFFFF" />
          <Text style={{ fontSize: 11, fontWeight: '700', color: '#FFFFFF' }}>
            {(msg.record.deliveryStatus as string) === 'failed'
              ? 'Failed · Tap to retry'
              : (msg.record.deliveryStatus as string) === 'pending'
                ? 'Waiting for network…'
                : 'Sending…'}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
});

const MenuAction: React.FC<{
  icon: React.ReactNode;
  label: string;
  onPress: () => void;
  danger?: boolean;
  palette: ReturnType<typeof useThemeStore.getState>['palette'];
}> = ({ icon, label, onPress, danger, palette }) => (
  <Pressable
    onPress={onPress}
    style={({ pressed }) => [styles.menuRow, { opacity: pressed ? 0.65 : 1 }]}
  >
    {icon}
    <Text style={{ fontSize: 15, fontWeight: '600', color: danger ? palette.error : palette.textPrimary }}>
      {label}
    </Text>
  </Pressable>
);

const styles = StyleSheet.create({
  emptyCenter: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  doodleWrap: { ...StyleSheet.absoluteFill, opacity: 0.9, overflow: 'hidden' },
  doodleRow: { flexDirection: 'row' },
  offlineBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 14,
    marginHorizontal: 16,
    marginTop: 6,
    marginBottom: 4,
    borderWidth: 1,
  },
  headerShell: {
    marginHorizontal: 10,
    marginTop: 4,
    borderRadius: 28,
    borderWidth: 1,
    overflow: 'hidden',
    shadowColor: '#0F172A',
    shadowOpacity: 0.06,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },
  headerInner: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 9,
    gap: 8,
  },
  callCapsule: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 999,
    borderWidth: 1,
    overflow: 'hidden',
  },
  capsuleBtn: {
    width: 36,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  capsuleDivider: {
    width: 1,
    height: 16,
  },
  peerHeaderTap: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 0 },
  peerTitle: { fontSize: 15.5, fontWeight: '800' },
  translucentCircleBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerAction: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disappearingBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 6,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: SPACING.md,
    height: 44,
    borderBottomWidth: 1,
  },
  listContent: { paddingHorizontal: SPACING.md, paddingTop: 12, paddingBottom: 16, gap: 8 },
  loadMoreBtn: {
    alignSelf: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: RADII.pill,
    marginBottom: 8,
  },
  e2eeIntroCard: {
    alignSelf: 'center',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 18,
    borderWidth: 1,
    marginBottom: 8,
    maxWidth: 360,
  },
  dayPillWrap: { alignItems: 'center', marginVertical: 8 },
  dayPill: { paddingHorizontal: 12, paddingVertical: 4, borderRadius: RADII.pill },
  systemWrap: { alignItems: 'center', marginVertical: 4 },
  systemText: { fontSize: 12, textAlign: 'center', fontStyle: 'italic' },
  callCardWrap: { alignItems: 'center', marginVertical: 4 },
  callCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: RADII.lg,
    borderWidth: 1,
    minWidth: 230,
    maxWidth: 320,
  },
  recordingBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: RADII.pill,
  },
  recordDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  retryQueuedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-end',
    gap: 4,
    marginTop: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADII.pill,
    backgroundColor: 'rgba(255,255,255,0.18)',
  },
  bubbleRow: { flexDirection: 'row', width: '100%' },
  bubbleBase: {
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 18,
  },
  bubbleMine: { borderBottomRightRadius: 5 },
  bubblePeer: { borderBottomLeftRadius: 5 },
  metaFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 5,
    marginTop: 2,
  },
  typingIndicatorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: SPACING.md,
    paddingBottom: 6,
  },
  typingBubblePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  composerOuter: {
    backgroundColor: 'transparent',
    paddingHorizontal: SPACING.md,
    paddingTop: 6,
    paddingBottom: 10,
    gap: 8,
  },
  contextBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADII.md,
  },
  stagedRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  stagedChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADII.pill,
  },
  inputRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  attachBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#0F172A',
    shadowOpacity: 0.05,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
  },
  composerInput: {
    flex: 1,
    minHeight: 44,
    maxHeight: 120,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 10,
    fontSize: 15,
    shadowColor: '#0F172A',
    shadowOpacity: 0.04,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
  },
  sendBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.52)',
    justifyContent: 'center',
    padding: 24,
  },
  menuSheet: { padding: SPACING.md, gap: 4 },
  menuPreviewBox: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: RADII.md,
    borderWidth: 1,
    marginBottom: 6,
  },
  menuDivider: { height: 1, marginVertical: 4 },
  menuRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 },
  confirmSheet: { padding: SPACING.lg, gap: 10 },
  confirmTitle: { fontSize: 17, fontWeight: '800' },
  confirmBody: { fontSize: 13.5, lineHeight: 19 },
  confirmActions: { gap: 8, marginTop: 4 },
  confirmDangerBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: RADII.md,
  },
  confirmBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: RADII.md,
    borderWidth: 1,
  },
  confirmBtnText: { fontSize: 14.5, fontWeight: '700' },
  copyToastPill: {
    position: 'absolute',
    alignSelf: 'center',
    bottom: 84,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: RADII.pill,
    shadowColor: '#020617',
    shadowOpacity: 0.22,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  copyToastText: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '700' },
  unreadDividerWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginVertical: 10,
    paddingHorizontal: 8,
  },
  unreadDividerLine: {
    flex: 1,
    height: 1,
  },
  unreadDividerPill: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  jumpLatestBtn: {
    position: 'absolute',
    right: 16,
    bottom: 86,
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#020617',
    shadowOpacity: 0.16,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 5,
    zIndex: 20,
  },
  jumpUnreadBadge: {
    position: 'absolute',
    top: -6,
    right: -4,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  jumpUnreadText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
  },
  forwardSearchInput: {
    height: 40,
    borderRadius: RADII.md,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 13.5,
    marginBottom: 4,
  },
  forwardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 9,
    borderBottomWidth: 1,
  },
});
