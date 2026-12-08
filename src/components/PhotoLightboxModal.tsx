/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import React, { useEffect, useRef, useState } from 'react';
import {
  Alert,
  BackHandler,
  Image,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { File } from 'expo-file-system';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  RotateCw,
  Share2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react-native';
import { formatFileSize } from '../utils/time';

interface PhotoLightboxModalProps {
  visible: boolean;
  uri: string;
  fileName?: string;
  sizeBytes?: number;
  onClose: () => void;
}

export const PhotoLightboxModal: React.FC<PhotoLightboxModalProps> = ({
  visible,
  uri,
  fileName,
  sizeBytes,
  onClose,
}) => {
  const insets = useSafeAreaInsets();
  const [scale, setScale] = useState(1);
  const [rotation, setRotation] = useState(0);
  const lastTapRef = useRef(0);

  useEffect(() => {
    if (!visible) {
      setScale(1);
      setRotation(0);
      return;
    }
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [visible, onClose]);

  if (!visible) return null;

  const handleZoomIn = () => setScale((s) => Math.min(3, Number((s + 0.5).toFixed(1))));
  const handleZoomOut = () => setScale((s) => Math.max(1, Number((s - 0.5).toFixed(1))));
  const handleRotate = () => setRotation((r) => (r + 90) % 360);

  const handleTapImage = () => {
    const now = Date.now();
    if (now - lastTapRef.current < 260) {
      setScale((s) => (s > 1 ? 1 : 2));
      lastTapRef.current = 0;
    } else {
      lastTapRef.current = now;
    }
  };

  const handleShareOrSave = async () => {
    try {
      if (Platform.OS === 'ios') {
        await Share.share({
          url: uri,
          title: fileName || 'HEYVO Photo',
        });
        return;
      }
      const f = new File(uri);
      await File.preview(f);
    } catch {
      try {
        await Share.share({
          url: uri,
          message: fileName || 'HEYVO Decrypted Photo',
        });
      } catch {
        Alert.alert(
          'Unable to Open',
          'This decrypted photo is saved in local cache, but no share/preview app could handle it.',
        );
      }
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      statusBarTranslucent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.backdrop} testID="photo-lightbox-modal">
        <View
          style={[
            styles.headerBar,
            {
              paddingTop: Math.max(14, insets.top + 8),
              paddingLeft: Math.max(14, insets.left + 8),
              paddingRight: Math.max(14, insets.right + 8),
            },
          ]}
        >
          <View style={styles.headerInfo}>
            <Text numberOfLines={1} style={styles.fileTitle}>
              {fileName || 'Encrypted Photo'}
            </Text>
            {typeof sizeBytes === 'number' && sizeBytes > 0 ? (
              <Text style={styles.fileMeta}>{formatFileSize(sizeBytes)}</Text>
            ) : null}
          </View>

          <View style={styles.headerActions}>
            <Pressable
              onPress={handleZoomOut}
              disabled={scale <= 1}
              hitSlop={8}
              style={[styles.iconBtn, scale <= 1 && styles.iconBtnDisabled]}
              accessibilityLabel="Zoom out"
            >
              <ZoomOut size={18} color="#FFFFFF" />
            </Pressable>
            <Pressable
              onPress={() => setScale(1)}
              hitSlop={6}
              style={styles.zoomBadge}
              accessibilityLabel="Reset zoom"
            >
              <Text style={styles.zoomBadgeText}>{scale.toFixed(scale % 1 === 0 ? 0 : 1)}x</Text>
            </Pressable>
            <Pressable
              onPress={handleZoomIn}
              disabled={scale >= 3}
              hitSlop={8}
              style={[styles.iconBtn, scale >= 3 && styles.iconBtnDisabled]}
              accessibilityLabel="Zoom in"
            >
              <ZoomIn size={18} color="#FFFFFF" />
            </Pressable>
            <Pressable
              onPress={handleRotate}
              hitSlop={8}
              style={styles.iconBtn}
              accessibilityLabel="Rotate photo 90 degrees"
            >
              <RotateCw size={18} color="#FFFFFF" />
            </Pressable>
            <Pressable
              onPress={() => void handleShareOrSave()}
              hitSlop={8}
              style={styles.iconBtn}
              accessibilityLabel="Share or save photo"
            >
              <Share2 size={18} color="#FFFFFF" />
            </Pressable>
            <Pressable
              onPress={onClose}
              hitSlop={10}
              style={[styles.iconBtn, styles.closeBtn]}
              accessibilityLabel="Close image viewer"
              testID="photo-lightbox-close-btn"
            >
              <X size={20} color="#FFFFFF" />
            </Pressable>
          </View>
        </View>

        <ScrollView
          style={styles.scrollWrap}
          contentContainerStyle={styles.scrollContent}
          maximumZoomScale={4}
          minimumZoomScale={1}
          showsHorizontalScrollIndicator={false}
          showsVerticalScrollIndicator={false}
          centerContent
        >
          <Pressable onPress={handleTapImage} style={styles.imageTapArea}>
            <Image
              source={{ uri }}
              style={[
                styles.lightboxImage,
                {
                  transform: [{ scale }, { rotate: `${rotation}deg` }],
                },
              ]}
              resizeMode="contain"
            />
          </Pressable>
        </ScrollView>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(4, 7, 16, 0.96)',
  },
  headerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.10)',
    zIndex: 10,
  },
  headerInfo: {
    flex: 1,
    minWidth: 0,
  },
  fileTitle: {
    color: '#F8FAFC',
    fontSize: 13.5,
    fontWeight: '700',
  },
  fileMeta: {
    color: '#94A3B8',
    fontSize: 11.5,
    marginTop: 1,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBtnDisabled: {
    opacity: 0.4,
  },
  closeBtn: {
    backgroundColor: 'rgba(239, 68, 68, 0.35)',
  },
  zoomBadge: {
    paddingHorizontal: 8,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(59, 130, 246, 0.25)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoomBadgeText: {
    color: '#BFDBFE',
    fontSize: 11.5,
    fontWeight: '700',
  },
  scrollWrap: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  imageTapArea: {
    width: '100%',
    height: '100%',
    minHeight: 420,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 12,
  },
  lightboxImage: {
    width: '100%',
    height: '86%',
  },
});
