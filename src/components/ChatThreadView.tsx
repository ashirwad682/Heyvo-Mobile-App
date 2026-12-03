/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  BackHandler,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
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
  Copy,
  FileUp,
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
import {
  ChatMessagesSkeleton,
  ChatThreadSkeleton,
  SkeletonErrorState,
} from './SkeletonPrimitives';
import { SafetyVerificationModal } from './SafetyVerificationModal';

interface StagedAttachment {
  attachment: EncryptedMediaAttachment;
}

export const ChatThreadView: React.FC<{
  conversationId: string;
  embedded?: boolean;
}> = ({ conversationId, embedded = false }) => {
  const router = useRouter();
  const palette = useThemeStore((s) => s.palette);
  const layout = useResponsiveLayout();
  const myUserId = useAuthStore((s) => s.user?.id);
  const isOffline = useNetworkStore((s) => s.isOffline);

  const conversations = useChatStore((s) => s.conversations);
  const messagesByConv = useChatStore((s) => s.messagesByConversation);
  const systemEventsByConv = useChatStore((s) => s.systemEventsByConversation);
  const typingByConv = useChatStore((s) => s.typingByConversation);
  const presenceByUser = useChatStore((s) => s.presenceByUser);
  const hasMoreByConv = useChatStore((s) => s.hasMoreByConversation);
  const loadingMsgs = useChatStore((s) => s.loadingMessagesByConversation[conversationId]);
  const messagesError = useChatStore((s) => s.messagesErrorByConversation[conversationId]);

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
  const initiateCall = useCallStore((s) => s.initiateCall);
  const globalCallLogs = useCallLogStore((s) => s.logs);

  const conversation = conversations.find((c) => c.id === conversationId) ?? null;
  const messages = messagesByConv[conversationId] ?? [];
  const systemEvents = systemEventsByConv[conversationId] ?? [];
  const isPeerTyping = Boolean(typingByConv[conversationId]);
  const peerPresence = conversation ? presenceByUser[conversation.peer.id] : undefined;

  const [draft, setDraft] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [replyTarget, setReplyTarget] = useState<DecryptedMessageContent['replyTo'] | null>(null);
  const [editTarget, setEditTarget] = useState<ChatMessageItem | null>(null);
  const [stagedAttachments, setStagedAttachments] = useState<StagedAttachment[]>([]);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [sendingMessage, setSendingMessage] = useState(false);
  const [startingCall, setStartingCall] = useState(false);
  const [blockBusy, setBlockBusy] = useState(false);
  const [convCallLogs, setConvCallLogs] = useState<CallLogEntry[]>([]);
  const composerInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  const audioRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderState = useAudioRecorderState(audioRecorder, 250);

  const [menuOpen, setMenuOpen] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [safetyModalOpen, setSafetyModalOpen] = useState(false);
  const [disappearingOpen, setDisappearingOpen] = useState(false);
  const [contextItem, setContextItem] = useState<ChatMessageItem | null>(null);
  const [deleteConfirmItem, setDeleteConfirmItem] = useState<ChatMessageItem | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [copyToast, setCopyToast] = useState<{ text: string; isError?: boolean } | null>(null);
  const copyToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [infoMessageId, setInfoMessageId] = useState<string | null>(null);
  const [attachSheetOpen, setAttachSheetOpen] = useState(false);
  const [nowTick, setNowTick] = useState(Date.now());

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
    contextItem,
    attachSheetOpen,
    menuOpen,
    profileModalOpen,
    safetyModalOpen,
    disappearingOpen,
    searchOpen,
  ]);

  const [loadingConvFallback, setLoadingConvFallback] = useState(false);
  const [convLoadFailed, setConvLoadFailed] = useState(false);

  const flatListRef = useRef<FlatList>(null);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTypingStartSentAtRef = useRef<number>(0);
  const isCurrentlyTypingRef = useRef<boolean>(false);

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
    if (!conversationId) return;
    let cancelled = false;
    void openConversationMessages(conversationId);
    void getMeta(`heyvo_draft_${conversationId}`)
      .then((savedDraft) => {
        if (!cancelled && savedDraft) setDraft(savedDraft);
      })
      .catch(() => undefined);

    const loadConversationCalls = async () => {
      try {
        const collected: CallLogEntry[] = [];
        let offset = 0;
        for (let page = 0; page < 5; page += 1) {
          const res = await api.get<{ callLogs: CallLogEntry[]; hasMore?: boolean }>(
            `/call-logs?conversationId=${conversationId}&limit=100&offset=${offset}`,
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
      if (useChatStore.getState().activeConversationId === conversationId) {
        setActiveConversation(null);
      }
    };
  }, [conversationId, openConversationMessages, setActiveConversation]);

  // Refresh live peer presence when chat opens or socket connects
  const peerIdForPresence = conversation?.peer.id;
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

  // Refresh disappearing & edit countdowns when active
  useEffect(() => {
    if (!hasDisappearing && !editTarget && !contextItem) return;
    setNowTick(Date.now());
    const intervalMs = editTarget || contextItem ? 1000 : 5000;
    const id = setInterval(() => {
      if (AppState.currentState === 'active') {
        setNowTick(Date.now());
        if (hasDisappearing) {
          purgeExpiredLocally();
        }
      }
    }, intervalMs);
    return () => clearInterval(id);
  }, [hasDisappearing, editTarget, contextItem, purgeExpiredLocally]);

  useEffect(() => {
    return () => {
      if (copyToastTimerRef.current) clearTimeout(copyToastTimerRef.current);
    };
  }, []);

  const showCopyFeedback = (text: string, isError = false) => {
    setCopyToast({ text, isError });
    if (copyToastTimerRef.current) clearTimeout(copyToastTimerRef.current);
    copyToastTimerRef.current = setTimeout(() => {
      setCopyToast(null);
    }, 2200);
  };

  const filteredMessages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return messages;
    return messages.filter((m) => (m.decrypted?.text ?? '').toLowerCase().includes(q));
  }, [messages, searchQuery]);

  type TimelineRow =
    | { kind: 'day'; id: string; label: string }
    | { kind: 'system'; id: string; text: string }
    | { kind: 'call'; id: string; call: CallLogEntry }
    | { kind: 'msg'; id: string; item: ChatMessageItem };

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

    const out: TimelineRow[] = [];
    let lastDay = '';
    for (const entry of combined) {
      if (entry.msgDate && entry.msgDate !== lastDay) {
        lastDay = entry.msgDate;
        out.push({ kind: 'day', id: `day-${entry.msgDate}-${entry.item.id}`, label: entry.msgDate });
      }
      out.push(entry.item);
    }
    return out;
  }, [filteredMessages, systemEvents, mergedConvCallLogs, searchQuery]);

  const emitTyping = (active: boolean) => {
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
  };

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
  }, [conversationId]);

  const handleDraftChange = (val: string) => {
    setDraft(val);
    if (!editTarget && conversationId) {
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

  const handleUploadLocalFile = async (uri: string, fileName: string, mimeType: string) => {
    if (stagedAttachments.length >= 5) {
      Alert.alert('Attachment Limit', 'You can attach up to 5 encrypted files per message.');
      return;
    }
    setUploadingMedia(true);
    try {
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
      setStagedAttachments((prev) => [
        ...prev,
        {
          attachment: {
            mediaId: uploaded.mediaId,
            fileName: encrypted.fileName,
            mimeType: encrypted.mimeType,
            sizeBytes: encrypted.sizeBytes,
            sha256: uploaded.sha256,
            keyBase64: encrypted.keyBase64,
            ivBase64: encrypted.ivBase64,
          },
        },
      ]);
    } catch (err) {
      Alert.alert('Upload Failed', err instanceof Error ? err.message : 'Unable to encrypt file.');
    } finally {
      setUploadingMedia(false);
    }
  };

  const pickImageOrVideo = async () => {
    setAttachSheetOpen(false);
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission Required', 'Allow photo library access to share encrypted media.');
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images', 'videos'],
      quality: 0.85,
    });
    if (res.canceled || !res.assets[0]) return;
    const asset = res.assets[0];
    await handleUploadLocalFile(
      asset.uri,
      asset.fileName || `media_${Date.now()}.${asset.type === 'video' ? 'mp4' : 'jpg'}`,
      asset.mimeType || (asset.type === 'video' ? 'video/mp4' : 'image/jpeg'),
    );
  };

  const pickDocument = async () => {
    setAttachSheetOpen(false);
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
    setAttachSheetOpen(false);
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
    await handleUploadLocalFile(
      asset.uri,
      asset.fileName || `camera_${Date.now()}.${asset.type === 'video' ? 'mp4' : 'jpg'}`,
      asset.mimeType || (asset.type === 'video' ? 'video/mp4' : 'image/jpeg'),
    );
  };

  const startVoiceRecording = async () => {
    setAttachSheetOpen(false);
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

  const handleSendOrSaveEdit = async () => {
    if (!conversation || sendingMessage) return;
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
          await editMessage({
            conversationId,
            peerUserId: conversation.peer.id,
            messageId: editTarget.record.id,
            newText: trimmed,
          });
          setEditTarget(null);
          setDraft('');
        } catch (err) {
          Alert.alert('Edit Unavailable', err instanceof Error ? err.message : 'Edit failed.');
        }
        return;
      }

      const attachments = stagedAttachments.map((s) => s.attachment);
      const mediaIds = attachments.map((a) => a.mediaId);
      setDraft('');
      if (conversationId) {
        void setMeta(`heyvo_draft_${conversationId}`, '').catch(() => undefined);
      }
      setReplyTarget(null);
      setStagedAttachments([]);

      await sendMessage({
        conversationId,
        peerUserId: conversation.peer.id,
        text: trimmed,
        replyTo: replyTarget ?? undefined,
        attachments: attachments.length > 0 ? attachments : undefined,
        mediaIds: mediaIds.length > 0 ? mediaIds : undefined,
      });

      setTimeout(() => flatListRef.current?.scrollToEnd({ animated: true }), 80);
    } finally {
      setSendingMessage(false);
    }
  };

  const handleCallPeer = async (callType: 'audio' | 'video') => {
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
  };

  const handleBlockToggle = async () => {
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
  };

  const handleDeleteChat = () => {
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
  };

  if (!conversation) {
    return (
      <GlassBackground style={loadingConvFallback || !convLoadFailed ? undefined : styles.emptyCenter}>
        {loadingConvFallback || !convLoadFailed ? (
          <SafeAreaView style={{ flex: 1 }} edges={embedded ? [] : ['top', 'bottom']}>
            <ChatThreadSkeleton />
          </SafeAreaView>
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
    <View style={{ flex: 1 }}>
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

      <SafeAreaView style={{ flex: 1 }} edges={embedded ? [] : ['top', 'bottom']}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={{ flex: 1 }}
          keyboardVerticalOffset={Platform.OS === 'ios' ? 6 : 0}
        >
        {/* Floating Curved Translucent Glass Capsule Header */}
        <View
          style={[
            styles.headerShell,
            {
              backgroundColor: isDark ? 'rgba(11, 20, 42, 0.46)' : 'rgba(255, 255, 255, 0.46)',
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
          keyExtractor={(item) => item.id}
          initialNumToRender={12}
          maxToRenderPerBatch={8}
          updateCellsBatchingPeriod={50}
          windowSize={isPowerThrottled ? 5 : 7}
          removeClippedSubviews={false}
          contentContainerStyle={styles.listContent}
          ListHeaderComponent={
            hasMoreByConv[conversationId] ? (
              <Pressable
                disabled={Boolean(loadingMsgs)}
                onPress={() => void loadOlderMessages(conversationId)}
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
                onPress={() => setSafetyModalOpen(true)}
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
                onRetry={() => void openConversationMessages(conversationId)}
              />
            ) : undefined
          }
          renderItem={({ item }) => {
            if (item.kind === 'day') {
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
                      {item.label}
                    </Text>
                  </View>
                </View>
              );
            }

            if (item.kind === 'system') {
              return (
                <View style={styles.systemWrap}>
                  <Text style={[styles.systemText, { color: palette.textSecondary }]}>
                    {item.text}
                  </Text>
                </View>
              );
            }

            if (item.kind === 'call') {
              const c = item.call;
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
                    onPress={() => void handleCallPeer(c.callType)}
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

            const msg = item.item;
            const isMine = msg.record.senderId === myUserId;
            const isDeleted =
              Boolean(msg.record.deletedAt) || Boolean(msg.record.messageMetadata?.isDeletedForEveryone);
            const countdown = msg.record.expiresAt
              ? formatRemainingCountdown(msg.record.expiresAt, nowTick)
              : null;

            return (
              <Pressable
                delayLongPress={280}
                onLongPress={() => {
                  setNowTick(Date.now());
                  void Haptics.selectionAsync().catch(() => undefined);
                  setContextItem(msg);
                }}
                accessibilityActions={[{ name: 'longpress', label: 'Message actions' }]}
                onAccessibilityAction={(e) => {
                  if (e.nativeEvent.actionName === 'longpress') {
                    setNowTick(Date.now());
                    setContextItem(msg);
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
                      { maxWidth: layout.maxMessageBubbleWidth },
                    ]}
                  >
                    <BubbleBody
                      msg={msg}
                      isMine
                      peerHandle={getAtHandle(conversation.peer)}
                      isDeleted={isDeleted}
                      countdown={countdown}
                      palette={palette}
                      onRetry={
                        (msg.record.deliveryStatus === 'failed' ||
                          msg.record.deliveryStatus === 'pending' ||
                          msg.record.deliveryStatus === 'sending') &&
                        msg.record.clientMessageId
                          ? async () => {
                              try {
                                await retryOfflineMessage(msg.record.clientMessageId);
                              } catch (err) {
                                Alert.alert(
                                  'Queued for Network',
                                  err instanceof Error
                                    ? err.message
                                    : 'Your message is safely stored in the outbox and will automatically send once internet connectivity resumes.',
                                );
                              }
                            }
                          : undefined
                      }
                    />
                  </LinearGradient>
                ) : (
                  <View
                    style={[
                      styles.bubbleBase,
                      styles.bubblePeer,
                      {
                        maxWidth: layout.maxMessageBubbleWidth,
                        backgroundColor: isDark ? 'rgba(20, 32, 58, 0.78)' : 'rgba(255, 255, 255, 0.78)',
                        borderColor: frostedBorder,
                        borderWidth: 1,
                      },
                    ]}
                  >
                    <BubbleBody
                      msg={msg}
                      isMine={false}
                      peerHandle={getAtHandle(conversation.peer)}
                      isDeleted={isDeleted}
                      countdown={countdown}
                      palette={palette}
                    />
                  </View>
                )}
              </Pressable>
            );
          }}
        />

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

        {/* Floating Translucent Composer */}
        <View style={styles.composerOuter}>
          {replyTarget ? (
            <View style={[styles.contextBanner, { backgroundColor: palette.primarySoft }]}>
              <Reply size={14} color={palette.primary} />
              <Text numberOfLines={1} style={{ flex: 1, fontSize: 12.5, color: palette.textPrimary }}>
                Replying: {replyTarget.snippet}
              </Text>
              <Pressable onPress={() => setReplyTarget(null)}>
                <X size={16} color={palette.textMuted} />
              </Pressable>
            </View>
          ) : null}

          {editTarget ? (
            <View style={[styles.contextBanner, { backgroundColor: palette.primarySoft }]}>
              <Pencil size={14} color={palette.primary} />
              <Text numberOfLines={1} style={{ flex: 1, fontSize: 12.5, color: palette.primary, fontWeight: '700' }}>
                Editing message ({Math.ceil(getRemainingEditMs(editTarget.record.sentAt, nowTick) / 1000)}s left)
              </Text>
              <Pressable
                onPress={() => {
                  setEditTarget(null);
                  setDraft('');
                }}
              >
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
                  onPress={() => setAttachSheetOpen(true)}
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
        </KeyboardAvoidingView>
      </SafeAreaView>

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

      {/* Attachment Picker Sheet */}
      <Modal
        visible={attachSheetOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setAttachSheetOpen(false)}
      >
        <Pressable style={styles.menuBackdrop} onPress={() => setAttachSheetOpen(false)}>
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

      {/* Long-Press Message Context Sheet */}
      <Modal
        visible={Boolean(contextItem)}
        transparent
        animationType="fade"
        onRequestClose={() => setContextItem(null)}
      >
        <Pressable style={styles.menuBackdrop} onPress={() => setContextItem(null)}>
          {contextItem ? (() => {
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
                nowMs: nowTick,
              });
            const editRemSec = ctxEditAllowed
              ? Math.ceil(getRemainingEditMs(contextItem.record.sentAt, nowTick) / 1000)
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
                        setEditTarget(contextItem);
                        setDraft(contextItem.decrypted?.text ?? '');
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

const BubbleBody = memo<{
  msg: ChatMessageItem;
  isMine: boolean;
  peerHandle?: string;
  isDeleted: boolean;
  countdown: string | null;
  palette: ReturnType<typeof useThemeStore.getState>['palette'];
  onRetry?: () => void;
}>(({ msg, isMine, peerHandle, isDeleted, countdown, palette, onRetry }) => {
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
        {countdown ? (
          <Text
            style={{
              fontSize: 10.5,
              fontWeight: '700',
              color: isMine ? '#E0F2FE' : palette.warning,
            }}
          >
            ⏱ {countdown}
          </Text>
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
    marginTop: 6,
    borderRadius: 28,
    borderWidth: 1,
    overflow: 'hidden',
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
  listContent: { padding: SPACING.md, gap: 8, paddingBottom: 20 },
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
});
