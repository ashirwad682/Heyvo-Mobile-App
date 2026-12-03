/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import React, { memo, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Image,
  Linking,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { File, Paths } from 'expo-file-system';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useVideoPlayer, VideoView } from 'expo-video';
import { FileText, Pause, Play, X } from 'lucide-react-native';
import type { EncryptedMediaAttachment } from '@aevra/shared';
import {
  decryptMediaBytes,
  getCachedMediaUri,
  setCachedMediaUri,
} from '../crypto/mediaCrypto';
import { api } from '../services/api';
import { useNetworkStore } from '../store/useNetworkStore';
import { useThemeStore } from '../store/useThemeStore';
import { formatFileSize } from '../utils/time';
import { RADII, SPACING } from '../theme/tokens';
import { SkeletonBone, useSkeletonPulse } from './SkeletonPrimitives';

const inFlightMediaDownloads = new Map<string, Promise<string | null>>();

function sanitizeFileName(raw: string, fallbackExt = '.bin'): string {
  const clean = raw.replace(/[^a-zA-Z0-9._-]/g, '_');
  if (!clean) return `media${fallbackExt}`;
  return clean;
}

const LightboxCloseButton: React.FC<{ onPress: () => void }> = ({ onPress }) => {
  const insets = useSafeAreaInsets();
  return (
    <Pressable
      onPress={onPress}
      hitSlop={12}
      accessibilityLabel="Close image viewer"
      style={[
        styles.lightboxClose,
        {
          top: Math.max(16, insets.top + 12),
          right: Math.max(16, insets.right + 12),
        },
      ]}
    >
      <X size={26} color="#FFFFFF" />
    </Pressable>
  );
};

const InlineAudioPlayer: React.FC<{
  uri: string;
  fileName: string;
  sizeBytes: number;
  lightBg: boolean;
}> = ({ uri, fileName, sizeBytes, lightBg }) => {
  const palette = useThemeStore((s) => s.palette);
  const player = useAudioPlayer(uri);
  const status = useAudioPlayerStatus(player);
  const playing = status.playing;

  const toggle = async () => {
    if (playing) {
      player.pause();
    } else {
      if (status.didJustFinish || (status.duration > 0 && status.currentTime >= status.duration - 0.1)) {
        await player.seekTo(0).catch(() => undefined);
      }
      player.play();
    }
  };

  return (
    <Pressable
      onPress={() => void toggle()}
      style={[
        styles.audioBox,
        {
          backgroundColor: lightBg ? 'rgba(255,255,255,0.16)' : palette.primarySoft,
        },
      ]}
    >
      <View
        style={[
          styles.playCircle,
          { backgroundColor: lightBg ? '#FFFFFF' : palette.primary },
        ]}
      >
        {playing ? (
          <Pause size={16} color={lightBg ? palette.primary : '#FFFFFF'} />
        ) : (
          <Play size={16} color={lightBg ? palette.primary : '#FFFFFF'} />
        )}
      </View>
      <View style={{ flex: 1 }}>
        <Text
          numberOfLines={1}
          style={{
            fontSize: 13,
            fontWeight: '700',
            color: lightBg ? '#FFFFFF' : palette.textPrimary,
          }}
        >
          {fileName}
        </Text>
        <Text
          style={{
            fontSize: 11,
            color: lightBg ? 'rgba(255,255,255,0.78)' : palette.textMuted,
          }}
        >
          Voice / Audio · {formatFileSize(sizeBytes)}
        </Text>
      </View>
    </Pressable>
  );
};

const InlineVideoPlayer: React.FC<{ uri: string }> = ({ uri }) => {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = false;
  });
  return (
    <VideoView
      player={player}
      style={styles.videoBox}
      fullscreenOptions={{ enable: true }}
      nativeControls
      contentFit="contain"
    />
  );
};

export const EncryptedAttachmentView = memo<{
  attachment: EncryptedMediaAttachment;
  isMine: boolean;
}>(({ attachment, isMine }) => {
  const palette = useThemeStore((s) => s.palette);
  const mountedRef = useRef(true);
  const [localUri, setLocalUri] = useState<string | null>(() =>
    getCachedMediaUri(attachment.mediaId),
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const isImage = attachment.mimeType.startsWith('image/');
  const isAudio = attachment.mimeType.startsWith('audio/');
  const isVideo = attachment.mimeType.startsWith('video/');

  const getExistingDiskCachedUri = (): string | null => {
    const memCached = getCachedMediaUri(attachment.mediaId);
    if (memCached) return memCached;
    try {
      const diskFile = new File(
        Paths.cache,
        `${attachment.mediaId}_${sanitizeFileName(attachment.fileName)}`,
      );
      if (diskFile.exists) {
        setCachedMediaUri(attachment.mediaId, diskFile.uri);
        return diskFile.uri;
      }
    } catch {
      // Fallback safely in web/test environments without disk filesystem
    }
    return null;
  };

  const loadMedia = async (): Promise<string | null> => {
    const mediaId = attachment.mediaId;
    const cached = getExistingDiskCachedUri();
    if (cached) {
      if (mountedRef.current) setLocalUri(cached);
      return cached;
    }

    const existingPromise = inFlightMediaDownloads.get(mediaId);
    if (existingPromise) {
      if (mountedRef.current) {
        setLoading(true);
        setError(null);
      }
      try {
        const resolved = await existingPromise;
        if (mountedRef.current) {
          if (resolved) setLocalUri(resolved);
          else setError('Unable to decrypt media.');
        }
        return resolved;
      } finally {
        if (mountedRef.current) setLoading(false);
      }
    }

    if (mountedRef.current) {
      setLoading(true);
      setError(null);
    }

    const downloadTask = (async (): Promise<string | null> => {
      try {
        const cipherBytes = await api.downloadEncryptedBinary(mediaId);
        const plainBytes = decryptMediaBytes({
          ciphertextBytes: cipherBytes,
          expectedSha256: attachment.sha256,
          keyBase64: attachment.keyBase64,
          ivBase64: attachment.ivBase64,
        });

        const cacheFile = new File(
          Paths.cache,
          `${mediaId}_${sanitizeFileName(attachment.fileName)}`,
        );
        await cacheFile.write(plainBytes);
        setCachedMediaUri(mediaId, cacheFile.uri);
        if (mountedRef.current) {
          setLocalUri(cacheFile.uri);
        }
        return cacheFile.uri;
      } catch (err) {
        if (mountedRef.current) {
          setError(err instanceof Error ? err.message : 'Unable to decrypt media.');
        }
        return null;
      } finally {
        inFlightMediaDownloads.delete(mediaId);
        if (mountedRef.current) {
          setLoading(false);
        }
      }
    })();

    inFlightMediaDownloads.set(mediaId, downloadTask);
    return downloadTask;
  };

  useEffect(() => {
    const cached = getExistingDiskCachedUri();
    setLocalUri(cached);
    setError(null);
    setLoading(false);
    if ((isImage || isAudio) && !cached) {
      const net = useNetworkStore.getState();
      const onCellular = net.connectionType === 'cellular';
      const isLarge = (attachment.sizeBytes ?? 0) > 1_500_000;
      // Avoid automatic background mobile data downloads for large media on cellular
      if (!(onCellular && isLarge)) {
        void loadMedia();
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attachment.mediaId]);

  const handleOpenDocument = async () => {
    if (loading) return;
    let targetUri = getCachedMediaUri(attachment.mediaId) || localUri;
    if (!targetUri) {
      targetUri = await loadMedia();
    }
    if (!targetUri) {
      Alert.alert('Attachment Unavailable', 'Unable to decrypt and open this file right now.');
      return;
    }
    try {
      const f = new File(targetUri);
      await File.preview(f);
    } catch {
      const canOpen = await Linking.canOpenURL(targetUri).catch(() => false);
      if (canOpen) {
        await Linking.openURL(targetUri).catch(() => undefined);
      } else {
        Alert.alert(
          'Decrypted Locally',
          `File "${attachment.fileName}" is decrypted in local cache, but no preview handler is installed on this device.`,
        );
      }
    }
  };

  if (loading && !localUri) {
    return <AttachmentDecryptSkeleton isImage={isImage} isVideo={isVideo} isMine={isMine} />;
  }

  if (error) {
    return (
      <Pressable onPress={() => void loadMedia()} style={styles.docBox}>
        <Text style={{ fontSize: 12.5, color: isMine ? '#FEE2E2' : palette.error }}>
          {error} (Tap to retry)
        </Text>
      </Pressable>
    );
  }

  if (isImage && localUri) {
    return (
      <>
        <Pressable onPress={() => setLightbox(true)}>
          <Image source={{ uri: localUri }} style={styles.imageThumb} resizeMode="cover" />
        </Pressable>
        <Modal visible={lightbox} transparent statusBarTranslucent animationType="fade" onRequestClose={() => setLightbox(false)}>
          <View style={styles.lightboxBg}>
            <LightboxCloseButton onPress={() => setLightbox(false)} />
            <Image source={{ uri: localUri }} style={styles.lightboxImage} resizeMode="contain" />
          </View>
        </Modal>
      </>
    );
  }

  if (isAudio && localUri) {
    return (
      <InlineAudioPlayer
        uri={localUri}
        fileName={attachment.fileName}
        sizeBytes={attachment.sizeBytes}
        lightBg={isMine}
      />
    );
  }

  if (isVideo) {
    if (!localUri) {
      return (
        <Pressable
          onPress={() => void loadMedia()}
          style={[
            styles.docBox,
            { backgroundColor: isMine ? 'rgba(255,255,255,0.16)' : palette.primarySoft },
          ]}
        >
          <Play size={18} color={isMine ? '#FFFFFF' : palette.primary} />
          <View style={{ flex: 1 }}>
            <Text style={{ fontWeight: '700', color: isMine ? '#FFFFFF' : palette.textPrimary }}>
              {attachment.fileName}
            </Text>
            <Text style={{ fontSize: 11.5, color: isMine ? 'rgba(255,255,255,0.8)' : palette.textMuted }}>
              Tap to decrypt & stream video ({formatFileSize(attachment.sizeBytes)})
            </Text>
          </View>
        </Pressable>
      );
    }
    return <InlineVideoPlayer uri={localUri} />;
  }

  return (
    <Pressable
      onPress={() => void handleOpenDocument()}
      style={[
        styles.docBox,
        { backgroundColor: isMine ? 'rgba(255,255,255,0.16)' : palette.primarySoft },
      ]}
    >
      <FileText size={20} color={isMine ? '#FFFFFF' : palette.primary} />
      <View style={{ flex: 1 }}>
        <Text
          numberOfLines={1}
          style={{ fontSize: 13.5, fontWeight: '700', color: isMine ? '#FFFFFF' : palette.textPrimary }}
        >
          {attachment.fileName}
        </Text>
        <Text
          style={{
            fontSize: 11.5,
            color: isMine ? 'rgba(255,255,255,0.78)' : palette.textMuted,
          }}
        >
          {formatFileSize(attachment.sizeBytes)} · Tap to decrypt & open
        </Text>
      </View>
    </Pressable>
  );
});

const AttachmentDecryptSkeleton: React.FC<{
  isImage: boolean;
  isVideo: boolean;
  isMine: boolean;
}> = ({ isImage, isVideo, isMine }) => {
  const pulse = useSkeletonPulse();
  const tint = isMine ? 'rgba(255,255,255,0.28)' : undefined;
  if (isImage || isVideo) {
    return (
      <View
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel="Decrypting media attachment"
        style={isVideo ? styles.videoBox : styles.imageThumb}
      >
        <SkeletonBone width="100%" height={isVideo ? 170 : 180} borderRadius={RADII.md} pulse={pulse} tint={tint} />
      </View>
    );
  }
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Decrypting attachment"
      style={styles.audioBox}
    >
      <SkeletonBone width={34} height={34} borderRadius={17} pulse={pulse} tint={tint} />
      <View style={{ flex: 1, gap: 6 }}>
        <SkeletonBone width="72%" height={11} borderRadius={5} pulse={pulse} tint={tint} />
        <SkeletonBone width="48%" height={9} borderRadius={4} pulse={pulse} tint={tint} />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  loadingBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 6,
  },
  imageThumb: {
    maxWidth: 220,
    width: '100%',
    aspectRatio: 220 / 180,
    borderRadius: RADII.md,
    marginBottom: 4,
  },
  audioBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: SPACING.sm,
    borderRadius: RADII.md,
    minWidth: 210,
  },
  playCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  videoBox: {
    maxWidth: 230,
    width: '100%',
    aspectRatio: 230 / 170,
    borderRadius: RADII.md,
    overflow: 'hidden',
    backgroundColor: '#000000',
  },
  docBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: SPACING.sm,
    borderRadius: RADII.md,
    minWidth: 200,
  },
  lightboxBg: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.96)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  lightboxClose: {
    position: 'absolute',
    top: 52,
    right: 20,
    zIndex: 10,
    padding: 8,
  },
  lightboxImage: {
    width: '100%',
    height: '82%',
  },
});
