/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Keyboard, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { BlurView } from 'expo-blur';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useThemeStore } from '../store/useThemeStore';

export interface FloatingGlassTabBarEventEmitter {
  emit: (event: {
    type: 'tabPress' | 'tabLongPress';
    target: string;
    canPreventDefault?: boolean;
  }) => unknown;
}

export interface FloatingGlassTabBarProps {
  state: {
    index: number;
    routes: Array<{ key: string; name: string; params?: object }>;
  };
  descriptors: Record<
    string,
    {
      options?: {
        title?: string;
        tabBarLabel?: unknown;
        tabBarBadge?: string | number;
        tabBarAccessibilityLabel?: string;
        tabBarIcon?: (props: { focused: boolean; color: string; size: number }) => React.ReactNode;
      };
    }
  >;
  // Expo Router v58 BottomTabView passes emitter + navigateToTab; navigation is supported as fallback.
  emitter?: FloatingGlassTabBarEventEmitter;
  navigateToTab?: (routeKey: string) => void;
  insets?: { top: number; right: number; bottom: number; left: number };
  navigation?: {
    emit: FloatingGlassTabBarEventEmitter['emit'];
    navigate: (name: string, params?: object) => void;
  };
}

export const FLOATING_TAB_BAR_HEIGHT = 64;

export function getFloatingTabBarBottomSpace(bottomInset: number): number {
  return FLOATING_TAB_BAR_HEIGHT + Math.max(12, bottomInset) + 22;
}

export const FloatingGlassTabBar: React.FC<FloatingGlassTabBarProps> = ({
  state,
  descriptors,
  emitter,
  navigateToTab,
  navigation,
}) => {
  const palette = useThemeStore((s) => s.palette);
  const insets = useSafeAreaInsets();
  const isDark = palette.mode === 'dark';
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const lastTabPressRef = useRef<{ key: string; at: number }>({ key: '', at: 0 });

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const showSub = Keyboard.addListener('keyboardDidShow', () => setKeyboardVisible(true));
    const hideSub = Keyboard.addListener('keyboardDidHide', () => setKeyboardVisible(false));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  if (Platform.OS === 'android' && keyboardVisible) {
    return null;
  }

  const bottomOffset = Math.max(10, insets.bottom);
  const activeTint = isDark ? '#60A5FA' : '#1D6FF2';
  const inactiveTint = isDark ? 'rgba(203, 213, 225, 0.72)' : '#64748B';

  return (
    <View
      pointerEvents="box-none"
      style={[
        styles.outerWrap,
        {
          bottom: bottomOffset,
        },
      ]}
    >
      <View
        style={[
          styles.dockShadow,
          {
            shadowOpacity: isDark ? 0.36 : 0.11,
          },
        ]}
      >
        <View
          style={[
            styles.dockShell,
            {
              borderColor: isDark
                ? 'rgba(255, 255, 255, 0.14)'
                : 'rgba(255, 255, 255, 0.86)',
            },
          ]}
        >
          <BlurView
            intensity={isDark ? 46 : 56}
            tint={isDark ? 'dark' : 'light'}
            style={StyleSheet.absoluteFill}
          />
          <LinearGradient
            colors={
              isDark
                ? ['rgba(15, 23, 42, 0.72)', 'rgba(10, 17, 34, 0.58)']
                : ['rgba(255, 255, 255, 0.60)', 'rgba(241, 246, 255, 0.44)']
            }
            start={{ x: 0, y: 0 }}
            end={{ x: 0, y: 1 }}
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          />
          <View
            pointerEvents="none"
            style={[
              styles.topSheen,
              {
                backgroundColor: isDark
                  ? 'rgba(255, 255, 255, 0.14)'
                  : 'rgba(255, 255, 255, 0.85)',
              },
            ]}
          />

          <View style={styles.row} accessibilityRole="tablist">
            {state.routes.map((route, index) => {
              const descriptor = descriptors[route.key];
              const options = descriptor?.options ?? {};
              const focused = state.index === index;

              const label =
                typeof options.tabBarLabel === 'string'
                  ? options.tabBarLabel
                  : typeof options.title === 'string'
                    ? options.title
                    : route.name;

              const badge = options.tabBarBadge;

              const onPress = () => {
                const now = Date.now();
                if (
                  lastTabPressRef.current.key === route.key &&
                  now - lastTabPressRef.current.at < 220
                ) {
                  return;
                }
                lastTabPressRef.current = { key: route.key, at: now };

                const eventEmitter = emitter ?? navigation;
                const event = eventEmitter?.emit?.({
                  type: 'tabPress',
                  target: route.key,
                  canPreventDefault: true,
                });
                const prevented = Boolean(
                  event &&
                    typeof event === 'object' &&
                    'defaultPrevented' in event &&
                    (event as { defaultPrevented?: boolean }).defaultPrevented,
                );
                if (!focused && !prevented) {
                  void Haptics.selectionAsync().catch(() => undefined);
                  if (typeof navigateToTab === 'function') {
                    navigateToTab(route.key);
                  } else if (typeof navigation?.navigate === 'function') {
                    navigation.navigate(route.name, route.params);
                  }
                }
              };

              const onLongPress = () => {
                const eventEmitter = emitter ?? navigation;
                eventEmitter?.emit?.({
                  type: 'tabLongPress',
                  target: route.key,
                });
              };

              const tintColor = focused ? activeTint : inactiveTint;

              return (
                <Pressable
                  key={route.key}
                  accessibilityRole="tab"
                  accessibilityState={focused ? { selected: true } : {}}
                  accessibilityLabel={options.tabBarAccessibilityLabel ?? label}
                  onPress={onPress}
                  onLongPress={onLongPress}
                  style={({ pressed }) => [
                    styles.tabBtn,
                    focused
                      ? {
                          backgroundColor: isDark
                            ? 'rgba(59, 130, 246, 0.20)'
                            : 'rgba(43, 127, 255, 0.12)',
                          borderColor: isDark
                            ? 'rgba(96, 165, 250, 0.28)'
                            : 'rgba(43, 127, 255, 0.22)',
                          borderWidth: 1,
                        }
                      : styles.tabBtnIdle,
                    pressed ? { opacity: 0.76, transform: [{ scale: 0.97 }] } : null,
                  ]}
                >
                  <View style={styles.iconWrap}>
                    {options.tabBarIcon
                      ? options.tabBarIcon({ focused, color: tintColor, size: 20 })
                      : null}
                    {badge !== undefined && badge !== null ? (
                      <View
                        style={[
                          styles.badgePill,
                          {
                            backgroundColor: palette.primary,
                            borderColor: isDark
                              ? 'rgba(15, 23, 42, 0.92)'
                              : 'rgba(255, 255, 255, 0.95)',
                          },
                        ]}
                      >
                        <Text style={styles.badgeText} numberOfLines={1}>
                          {String(badge)}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.label,
                      {
                        color: tintColor,
                        fontWeight: focused ? '800' : '600',
                      },
                    ]}
                  >
                    {label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  outerWrap: {
    position: 'absolute',
    left: 14,
    right: 14,
    alignItems: 'center',
    zIndex: 40,
  },
  dockShadow: {
    width: '100%',
    maxWidth: 520,
    borderRadius: 30,
    shadowColor: '#0F172A',
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
  },
  dockShell: {
    width: '100%',
    borderRadius: 30,
    borderWidth: 1,
    overflow: 'hidden',
    paddingHorizontal: 6,
    paddingVertical: 6,
  },
  topSheen: {
    position: 'absolute',
    top: 0,
    left: 22,
    right: 22,
    height: 1,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
  },
  tabBtn: {
    flex: 1,
    minHeight: 52,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 5,
    paddingHorizontal: 4,
    gap: 2,
  },
  tabBtnIdle: {
    borderWidth: 1,
    borderColor: 'transparent',
  },
  iconWrap: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
    width: 28,
    height: 22,
  },
  badgePill: {
    position: 'absolute',
    top: -5,
    right: -11,
    minWidth: 17,
    height: 17,
    borderRadius: 9,
    paddingHorizontal: 4,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 9.5,
    fontWeight: '800',
    lineHeight: 11,
  },
  label: {
    fontSize: 11,
    letterSpacing: 0.1,
  },
});
