/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ArrowLeft,
  Film,
  Plus,
  Send,
  ShieldCheck,
  Trash2,
} from 'lucide-react-native';
import { RADII, SPACING } from '../theme/tokens';

export interface PendingMediaItem {
  uri: string;
  fileName: string;
  mimeType: string;
  isVideo?: boolean;
}

interface PhotoSendingPreviewModalProps {
  visible: boolean;
  items: PendingMediaItem[];
  initialCaption?: string;
  submitting?: boolean;
  maxItems?: number;
  onAddMore?: () => void;
  onConfirm: (caption: string, finalItems: PendingMediaItem[]) => void;
  onCancel: () => void;
}

export const PhotoSendingPreviewModal: React.FC<PhotoSendingPreviewModalProps> = ({
  visible,
  items,
  initialCaption = '',
  submitting = false,
  maxItems = 5,
  onAddMore,
  onConfirm,
  onCancel,
}) => {
  const insets = useSafeAreaInsets();
  const [fileList, setFileList] = useState<PendingMediaItem[]>(items);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [caption, setCaption] = useState(initialCaption);

  useEffect(() => {
    setFileList(items);
    setSelectedIndex((prev) =>
      items.length === 0 ? 0 : Math.min(prev, items.length - 1),
    );
  }, [items]);

  useEffect(() => {
    if (visible) {
      setCaption(initialCaption);
    }
  }, [visible, initialCaption]);

  useEffect(() => {
    if (!visible) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!submitting) onCancel();
      return true;
    });
    return () => sub.remove();
  }, [visible, submitting, onCancel]);

  if (!visible || fileList.length === 0) {
    return null;
  }

  const activeItem = fileList[selectedIndex] ?? fileList[0];
  const isVideo =
    Boolean(activeItem.isVideo) ||
    activeItem.mimeType.toLowerCase().startsWith('video/');

  const handleRemoveCurrent = () => {
    if (submitting) return;
    if (fileList.length <= 1) {
      onCancel();
      return;
    }
    const nextList = fileList.filter((_, idx) => idx !== selectedIndex);
    setFileList(nextList);
    setSelectedIndex((curr) => Math.min(curr, nextList.length - 1));
  };

  const handleSend = () => {
    if (submitting || fileList.length === 0) return;
    onConfirm(caption.trim(), fileList);
  };

  return (
    <Modal
      visible={visible}
      transparent={false}
      animationType="slide"
      statusBarTranslucent
      onRequestClose={() => {
        if (!submitting) onCancel();
      }}
    >
      <KeyboardAvoidingView
        style={styles.root}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        testID="photo-sending-preview-modal"
      >
        <View
          style={[
            styles.header,
            {
              paddingTop: Math.max(12, insets.top + 8),
              paddingLeft: Math.max(12, insets.left + 8),
              paddingRight: Math.max(12, insets.right + 8),
            },
          ]}
        >
          <Pressable
            onPress={() => {
              if (!submitting) onCancel();
            }}
            disabled={submitting}
            hitSlop={10}
            style={styles.headerBtn}
            accessibilityLabel="Cancel media preview"
            testID="photo-preview-cancel-btn"
          >
            <ArrowLeft size={21} color="#FFFFFF" />
          </Pressable>

          <View style={styles.headerCenter}>
            <Text numberOfLines={1} style={styles.headerTitle}>
              {activeItem.fileName}
            </Text>
            <View style={styles.e2eeBadge}>
              <ShieldCheck size={11} color="#93C5FD" />
              <Text style={styles.e2eeText}>
                Encrypted preview · {selectedIndex + 1} / {fileList.length}
              </Text>
            </View>
          </View>

          <Pressable
            onPress={handleRemoveCurrent}
            disabled={submitting}
            hitSlop={10}
            style={styles.headerBtn}
            accessibilityLabel="Remove current item"
            testID="photo-preview-remove-btn"
          >
            <Trash2 size={19} color="#FCA5A5" />
          </Pressable>
        </View>

        <View style={styles.stage}>
          {isVideo ? (
            <View style={styles.videoCard}>
              <View style={styles.videoIconCircle}>
                <Film size={34} color="#60A5FA" />
              </View>
              <Text numberOfLines={2} style={styles.videoFileTitle}>
                {activeItem.fileName}
              </Text>
              <Text style={styles.videoHint}>
                Video will encrypt locally before upload
              </Text>
            </View>
          ) : (
            <Image
              source={{ uri: activeItem.uri }}
              style={styles.previewImage}
              resizeMode="contain"
            />
          )}
        </View>

        <View
          style={[
            styles.footer,
            {
              paddingBottom: Math.max(14, insets.bottom + 10),
              paddingLeft: Math.max(14, insets.left + 12),
              paddingRight: Math.max(14, insets.right + 12),
            },
          ]}
        >
          {fileList.length > 1 || (onAddMore && fileList.length < maxItems) ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.thumbRow}
            >
              {fileList.map((item, idx) => {
                const selected = idx === selectedIndex;
                const itemIsVideo =
                  Boolean(item.isVideo) ||
                  item.mimeType.toLowerCase().startsWith('video/');
                return (
                  <Pressable
                    key={`${item.uri}-${idx}`}
                    onPress={() => setSelectedIndex(idx)}
                    style={[
                      styles.thumbItem,
                      selected && styles.thumbItemSelected,
                    ]}
                  >
                    {itemIsVideo ? (
                      <View style={styles.thumbVideo}>
                        <Film size={18} color="#93C5FD" />
                      </View>
                    ) : (
                      <Image
                        source={{ uri: item.uri }}
                        style={styles.thumbImg}
                        resizeMode="cover"
                      />
                    )}
                  </Pressable>
                );
              })}

              {onAddMore && fileList.length < maxItems ? (
                <Pressable
                  onPress={onAddMore}
                  disabled={submitting}
                  style={styles.thumbAddBtn}
                  accessibilityLabel="Add more media"
                  testID="photo-preview-add-more-btn"
                >
                  <Plus size={20} color="#CBD5E1" />
                </Pressable>
              ) : null}
            </ScrollView>
          ) : null}

          <View style={styles.captionRow}>
            <TextInput
              value={caption}
              onChangeText={setCaption}
              placeholder="Add a caption…"
              placeholderTextColor="rgba(226, 232, 240, 0.56)"
              multiline
              editable={!submitting}
              style={styles.captionInput}
              testID="photo-preview-caption-input"
            />
            <Pressable
              onPress={handleSend}
              disabled={submitting}
              style={[
                styles.sendBtn,
                submitting && { opacity: 0.7 },
              ]}
              accessibilityRole="button"
              accessibilityLabel="Send encrypted media"
              testID="photo-preview-send-btn"
            >
              {submitting ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Send size={19} color="#FFFFFF" />
              )}
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#050811',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.10)',
    backgroundColor: 'rgba(8, 13, 28, 0.92)',
  },
  headerBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerCenter: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
  },
  headerTitle: {
    color: '#F8FAFC',
    fontSize: 14,
    fontWeight: '700',
  },
  e2eeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2,
  },
  e2eeText: {
    color: '#93C5FD',
    fontSize: 11.5,
    fontWeight: '600',
  },
  stage: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.md,
  },
  previewImage: {
    width: '100%',
    height: '100%',
  },
  videoCard: {
    width: '86%',
    maxWidth: 320,
    borderRadius: RADII.xl,
    padding: SPACING.xl,
    backgroundColor: 'rgba(30, 41, 59, 0.72)',
    borderWidth: 1,
    borderColor: 'rgba(96, 165, 250, 0.28)',
    alignItems: 'center',
    gap: 10,
  },
  videoIconCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: 'rgba(59, 130, 246, 0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  videoFileTitle: {
    color: '#F8FAFC',
    fontSize: 15,
    fontWeight: '700',
    textAlign: 'center',
  },
  videoHint: {
    color: '#94A3B8',
    fontSize: 12.5,
    textAlign: 'center',
  },
  footer: {
    gap: SPACING.sm,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.10)',
    backgroundColor: 'rgba(8, 13, 28, 0.94)',
  },
  thumbRow: {
    gap: 8,
    paddingVertical: 4,
  },
  thumbItem: {
    width: 54,
    height: 54,
    borderRadius: 12,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: 'rgba(255, 255, 255, 0.18)',
  },
  thumbItemSelected: {
    borderColor: '#3B82F6',
  },
  thumbImg: {
    width: '100%',
    height: '100%',
  },
  thumbVideo: {
    flex: 1,
    backgroundColor: '#1E293B',
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbAddBtn: {
    width: 54,
    height: 54,
    borderRadius: 12,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: 'rgba(203, 213, 225, 0.4)',
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  captionRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 10,
  },
  captionInput: {
    flex: 1,
    minHeight: 44,
    maxHeight: 110,
    borderRadius: 22,
    backgroundColor: 'rgba(255, 255, 255, 0.10)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.18)',
    color: '#FFFFFF',
    paddingHorizontal: 16,
    paddingVertical: 11,
    fontSize: 15,
  },
  sendBtn: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: '#2563EB',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
