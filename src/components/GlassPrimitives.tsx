/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Image,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type PressableProps,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import Svg, { Circle, G, Line, Path, Rect } from 'react-native-svg';
import { AlertCircle, ArrowLeft, Check, CheckCheck, Clock, Lock, ShieldCheck } from 'lucide-react-native';
import { useThemeStore } from '../store/useThemeStore';
import { RADII, SPACING } from '../theme/tokens';
import { getAvatarInitials } from '../utils/profile';

export const GlassBackground: React.FC<{
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}> = ({ children, style }) => {
  const palette = useThemeStore((s) => s.palette);
  const isDark = palette.mode === 'dark';
  return (
    <LinearGradient
      colors={palette.bgGradient}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={[{ flex: 1 }, style]}
    >
      <View
        pointerEvents="none"
        style={[
          styles.ambientGlowTop,
          {
            backgroundColor: isDark
              ? 'rgba(59, 130, 246, 0.08)'
              : 'rgba(79, 70, 229, 0.06)',
          },
        ]}
      />
      <View
        pointerEvents="none"
        style={[
          styles.ambientGlowBottom,
          {
            backgroundColor: isDark
              ? 'rgba(99, 102, 241, 0.07)'
              : 'rgba(43, 127, 255, 0.07)',
          },
        ]}
      />
      {children}
    </LinearGradient>
  );
};

/**
 * Calm frosted atmospheric gradient for Account & Settings screens without chat doodles (aa50706).
 */
export const SettingsAmbientBackground: React.FC<{
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}> = ({ children, style }) => {
  const palette = useThemeStore((s) => s.palette);
  const isDark = palette.mode === 'dark';
  return (
    <LinearGradient
      colors={
        isDark
          ? ['#050814', '#0A1326', '#0E1B3A', '#060A16']
          : ['#F2F5FC', '#F8FAFF', '#EEF3FC', '#E7EEFC']
      }
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={[{ flex: 1 }, style]}
    >
      <View
        pointerEvents="none"
        style={[
          styles.ambientGlowTop,
          {
            backgroundColor: isDark
              ? 'rgba(99, 102, 241, 0.11)'
              : 'rgba(79, 70, 229, 0.08)',
          },
        ]}
      />
      <View
        pointerEvents="none"
        style={[
          styles.ambientGlowBottom,
          {
            backgroundColor: isDark
              ? 'rgba(37, 99, 235, 0.09)'
              : 'rgba(59, 130, 246, 0.10)',
          },
        ]}
      />
      {children}
    </LinearGradient>
  );
};

export const GlassCard: React.FC<{
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  accentBorder?: boolean;
}> = ({ children, style, accentBorder = false }) => {
  const palette = useThemeStore((s) => s.palette);
  return (
    <View
      style={[
        {
          backgroundColor: palette.glassCard,
          borderColor: accentBorder ? palette.glassAccentBorder : palette.glassBorder,
          borderWidth: 1,
          borderRadius: 22,
          shadowColor: palette.mode === 'dark' ? '#000000' : '#0F172A',
          shadowOpacity: palette.mode === 'dark' ? 0.36 : 0.06,
          shadowRadius: 18,
          shadowOffset: { width: 0, height: 8 },
          elevation: palette.mode === 'dark' ? 6 : 2,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
};

export const ScreenHeader: React.FC<{
  title: string;
  subtitle?: string;
  onBack?: () => void;
  rightElement?: React.ReactNode;
}> = ({ title, subtitle, onBack, rightElement }) => {
  const palette = useThemeStore((s) => s.palette);
  return (
    <View
      style={[
        styles.screenHeader,
        {
          backgroundColor: palette.glassStrong,
          borderBottomColor: palette.borderSubtle,
        },
      ]}
    >
      {onBack ? (
        <Pressable
          onPress={onBack}
          hitSlop={8}
          style={({ pressed }) => [
            styles.screenHeaderBackBtn,
            {
              backgroundColor: palette.bgSecondary,
              borderColor: palette.borderSubtle,
              opacity: pressed ? 0.72 : 1,
            },
          ]}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <ArrowLeft size={19} color={palette.textPrimary} />
        </Pressable>
      ) : null}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={[styles.screenHeaderTitle, { color: palette.textPrimary }]}>
          {title}
        </Text>
        {subtitle ? (
          <Text numberOfLines={1} style={{ fontSize: 12, color: palette.textSecondary, marginTop: 1 }}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {rightElement}
    </View>
  );
};

export const HeyvoLogoMark: React.FC<{ size?: number }> = ({ size = 48 }) => {
  const palette = useThemeStore((s) => s.palette);
  return (
    <LinearGradient
      colors={palette.outBubbleGradient}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.30),
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.28)',
        shadowColor: '#2563EB',
        shadowOpacity: 0.28,
        shadowRadius: 12,
        shadowOffset: { width: 0, height: 6 },
        elevation: 5,
      }}
    >
      <Svg width={size * 0.60} height={size * 0.60} viewBox="0 0 40 40" fill="none">
        <Path
          d="M8 6h24a5 5 0 0 1 5 5v15a5 5 0 0 1-5 5H17l-7 6v-6H8a5 5 0 0 1-5-5V11a5 5 0 0 1 5-5Z"
          fill="#FFFFFF"
        />
        <Rect x="13.5" y="15" width="3" height="9" rx="1.5" fill={palette.accentIndigo} />
        <Rect x="18.5" y="12.5" width="3" height="14" rx="1.5" fill={palette.primaryDark} />
        <Rect x="23.5" y="15" width="3" height="9" rx="1.5" fill={palette.accentIndigo} />
      </Svg>
    </LinearGradient>
  );
};

export const PrimaryButton: React.FC<{
  title: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
  icon?: React.ReactNode;
}> = ({ title, onPress, disabled, loading, style, icon }) => {
  const palette = useThemeStore((s) => s.palette);
  const isDisabled = Boolean(disabled || loading);
  return (
    <Pressable
      onPress={() => {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
        onPress();
      }}
      disabled={isDisabled}
      style={({ pressed }) => [
        {
          opacity: isDisabled ? 0.55 : pressed ? 0.92 : 1,
          transform: [{ scale: pressed && !isDisabled ? 0.98 : 1 }],
        },
        style,
      ]}
      accessibilityRole="button"
      accessibilityLabel={title}
    >
      <LinearGradient
        colors={palette.outBubbleGradient}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[
          styles.buttonBase,
          {
            shadowColor: '#2563EB',
            shadowOpacity: isDisabled ? 0 : 0.24,
            shadowRadius: 10,
            shadowOffset: { width: 0, height: 5 },
            elevation: isDisabled ? 0 : 4,
          },
        ]}
      >
        {loading ? (
          <ActivityIndicator color="#FFFFFF" size="small" />
        ) : (
          <View style={styles.buttonRow}>
            {icon}
            <Text style={styles.primaryBtnText}>{title}</Text>
          </View>
        )}
      </LinearGradient>
    </Pressable>
  );
};

export const SecondaryButton: React.FC<{
  title: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
  icon?: React.ReactNode;
}> = ({ title, onPress, disabled, loading, style, icon }) => {
  const palette = useThemeStore((s) => s.palette);
  const isDisabled = Boolean(disabled || loading);
  return (
    <Pressable
      onPress={onPress}
      disabled={isDisabled}
      style={({ pressed }) => [
        styles.buttonBase,
        {
          backgroundColor: palette.primarySoft,
          borderWidth: 1,
          borderColor: palette.glassAccentBorder,
          opacity: isDisabled ? 0.5 : pressed ? 0.86 : 1,
          transform: [{ scale: pressed && !isDisabled ? 0.985 : 1 }],
        },
        style,
      ]}
      accessibilityRole="button"
      accessibilityLabel={title}
    >
      {loading ? (
        <ActivityIndicator color={palette.primary} size="small" />
      ) : (
        <View style={styles.buttonRow}>
          {icon}
          <Text style={[styles.secondaryBtnText, { color: palette.primary }]}>{title}</Text>
        </View>
      )}
    </Pressable>
  );
};

export const DangerButton: React.FC<{
  title: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
}> = ({ title, onPress, disabled, loading, style }) => {
  const palette = useThemeStore((s) => s.palette);
  const isDisabled = Boolean(disabled || loading);
  return (
    <Pressable
      onPress={onPress}
      disabled={isDisabled}
      style={({ pressed }) => [
        styles.buttonBase,
        {
          backgroundColor: palette.errorSoft,
          borderWidth: 1,
          borderColor: palette.error,
          opacity: isDisabled ? 0.55 : pressed ? 0.86 : 1,
          transform: [{ scale: pressed && !isDisabled ? 0.985 : 1 }],
        },
        style,
      ]}
      accessibilityRole="button"
      accessibilityLabel={title}
    >
      {loading ? (
        <ActivityIndicator color={palette.error} size="small" />
      ) : (
        <Text style={[styles.secondaryBtnText, { color: palette.error }]}>{title}</Text>
      )}
    </Pressable>
  );
};

export const GlassInput: React.FC<
  TextInputProps & {
    label?: string;
    errorText?: string | null;
    rightElement?: React.ReactNode;
    containerStyle?: StyleProp<ViewStyle>;
  }
> = ({ label, errorText, rightElement, containerStyle, style, onFocus, onBlur, ...props }) => {
  const palette = useThemeStore((s) => s.palette);
  const [focused, setFocused] = useState(false);
  return (
    <View style={[{ gap: 6 }, containerStyle]}>
      {label ? (
        <Text style={[styles.inputLabel, { color: palette.textSecondary }]}>{label}</Text>
      ) : null}
      <View
        style={[
          styles.inputWrap,
          {
            backgroundColor: palette.bgElevated,
            borderColor: errorText
              ? palette.error
              : focused
                ? palette.primary
                : palette.borderSubtle,
            borderWidth: focused || errorText ? 1.5 : 1,
          },
        ]}
      >
        <TextInput
          placeholderTextColor={palette.textMuted}
          style={[styles.inputField, { color: palette.textPrimary }, style]}
          onFocus={(e) => {
            setFocused(true);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            onBlur?.(e);
          }}
          {...props}
        />
        {rightElement}
      </View>
      {errorText ? (
        <Text style={[styles.errorText, { color: palette.error }]}>{errorText}</Text>
      ) : null}
    </View>
  );
};

export const AvatarBadge: React.FC<{
  username: string;
  displayName?: string | null;
  avatarUrl?: string | null;
  size?: number;
  isOnline?: boolean;
  verified?: boolean;
}> = ({ username, displayName, avatarUrl, size = 44, isOnline, verified }) => {
  const palette = useThemeStore((s) => s.palette);
  const initials = getAvatarInitials({ username, displayName });
  const dotSize = Math.max(10, Math.round(size * 0.26));

  return (
    <View style={{ width: size, height: size, position: 'relative' }}>
      {avatarUrl ? (
        <Image
          source={{ uri: avatarUrl }}
          style={{
            width: size,
            height: size,
            borderRadius: size / 2,
            backgroundColor: palette.bgSecondary,
          }}
        />
      ) : (
        <LinearGradient
          colors={palette.outBubbleGradient}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={{
            width: size,
            height: size,
            borderRadius: size / 2,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Text
            style={{
              color: '#FFFFFF',
              fontWeight: '700',
              fontSize: Math.round(size * (initials.length > 1 ? 0.36 : 0.42)),
            }}
          >
            {initials}
          </Text>
        </LinearGradient>
      )}
      {isOnline ? (
        <View
          style={{
            position: 'absolute',
            right: 0,
            bottom: 0,
            width: dotSize,
            height: dotSize,
            borderRadius: dotSize / 2,
            backgroundColor: '#22C55E',
            borderWidth: 2,
            borderColor: palette.bgElevated,
          }}
        />
      ) : null}
      {verified ? (
        <View
          style={{
            position: 'absolute',
            right: -2,
            top: -2,
            backgroundColor: palette.primary,
            borderRadius: 99,
            padding: 2,
            borderWidth: 1.5,
            borderColor: palette.bgElevated,
          }}
        >
          <ShieldCheck size={10} color="#FFFFFF" />
        </View>
      ) : null}
    </View>
  );
};

export const E2EEBadge: React.FC<{ label?: string }> = ({ label = 'End-to-End Encrypted' }) => {
  const palette = useThemeStore((s) => s.palette);
  return (
    <View
      style={[
        styles.e2eeBadge,
        {
          backgroundColor: palette.primarySoft,
          borderColor: palette.glassAccentBorder,
        },
      ]}
    >
      <Lock size={12} color={palette.primary} />
      <Text style={[styles.e2eeText, { color: palette.primary }]}>{label}</Text>
    </View>
  );
};

export const DeliveryTickIcon: React.FC<{
  status: string;
  size?: number;
  lightBg?: boolean;
}> = ({ status, size = 14, lightBg = false }) => {
  const palette = useThemeStore((s) => s.palette);
  const sentColor = lightBg ? 'rgba(226, 232, 240, 0.90)' : palette.textMuted;
  const readColor = lightBg ? '#7dd3fc' : palette.mode === 'dark' ? '#38BDF8' : '#0284C7';

  if (status === 'pending' || status === 'waiting') {
    return <Clock size={size - 1} color={lightBg ? 'rgba(253, 230, 138, 0.95)' : '#d97706'} />;
  }
  if (status === 'failed') {
    return <AlertCircle size={size} color={lightBg ? '#fca5a5' : '#ef4444'} />;
  }
  if (status === 'sending') {
    return <Clock size={size - 1} color={sentColor} />;
  }
  if (status === 'read' || status === 'seen') {
    return <CheckCheck size={size} color={readColor} strokeWidth={2.3} />;
  }
  if (status === 'delivered') {
    return <CheckCheck size={size} color={sentColor} />;
  }
  return <Check size={size} color={sentColor} />;
};

export const IconActionButton: React.FC<
  PressableProps & { icon: React.ReactNode; size?: number; tintBg?: string }
> = ({ icon, size = 48, tintBg, style, ...rest }) => {
  const palette = useThemeStore((s) => s.palette);
  return (
    <Pressable
      {...rest}
      style={(state) => [
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: tintBg ?? palette.primarySoft,
          opacity: state.pressed ? 0.78 : 1,
        },
        typeof style === 'function' ? style(state) : style,
      ]}
    >
      {icon}
    </Pressable>
  );
};

export const ChatDoodleTileSvg: React.FC<{ color: string; size?: number }> = React.memo(({
  color,
  size = 240,
}) => (
  <Svg width={size} height={size} viewBox="0 0 360 360" fill="none">
    <G stroke={color} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
      <G transform="translate(24 18) rotate(-8 24 20)">
        <Path d="M8 6h30a6 6 0 0 1 6 6v14a6 6 0 0 1-6 6H19l-7 6v-6H8a6 6 0 0 1-6-6V12a6 6 0 0 1 6-6Z" />
        <Line x1="13" y1="15" x2="13" y2="23" />
        <Line x1="18" y1="12" x2="18" y2="26" />
        <Line x1="23" y1="14" x2="23" y2="24" />
        <Line x1="28" y1="11" x2="28" y2="27" />
      </G>
      <G transform="translate(122 18) rotate(10 16 18)">
        <Path d="M9 14v-4a7 7 0 0 1 14 0v4" />
        <Rect x="6" y="14" width="20" height="16" rx="4" />
        <Circle cx="16" cy="21" r="1.6" />
      </G>
      <G transform="translate(298 106) rotate(-10 16 16)">
        <Circle cx="8" cy="25" r="4" />
        <Circle cx="24" cy="22" r="4" />
        <Path d="M12 25V7l16-3v18" />
      </G>
      <G transform="translate(26 194) rotate(-12 18 18)">
        <Path d="M18 31s-12-7.8-12-16.5A6.8 6.8 0 0 1 18 10a6.8 6.8 0 0 1 12 4.5C30 23.2 18 31 18 31Z" />
      </G>
      <G transform="translate(118 190) rotate(6 22 18)">
        <Path d="M7 5h30a6 6 0 0 1 6 6v13a6 6 0 0 1-6 6H17l-7 6v-6H7a6 6 0 0 1-6-6V11a6 6 0 0 1 6-6Z" />
        <Line x1="10" y1="14" x2="34" y2="14" />
        <Line x1="10" y1="21" x2="26" y2="21" />
      </G>
      <G transform="translate(204 286) rotate(-11 16 18)">
        <Path d="M21 6a12 12 0 1 0 10 19A10 10 0 0 1 21 6Z" />
      </G>
      <Path d="M90 22l2 5 5 2-5 2-2 5-2-5-5-2 5-2 2-5Z" />
      <Path d="M276 250l1.8 4.4 4.4 1.8-4.4 1.8-1.8 4.4-1.8-4.4-4.4-1.8 4.4-1.8 1.8-4.4Z" />
    </G>
  </Svg>
));

export const ChatDoodleBackground: React.FC<{
  color: string;
  disabled?: boolean;
}> = React.memo(({ color, disabled = false }) => {
  if (disabled) return null;
  return (
    <View style={doodleStyles.doodleWrap} pointerEvents="none">
      <View style={doodleStyles.doodleRow}>
        <ChatDoodleTileSvg color={color} size={260} />
        <ChatDoodleTileSvg color={color} size={260} />
      </View>
      <View style={doodleStyles.doodleRow}>
        <ChatDoodleTileSvg color={color} size={260} />
        <ChatDoodleTileSvg color={color} size={260} />
      </View>
      <View style={doodleStyles.doodleRow}>
        <ChatDoodleTileSvg color={color} size={260} />
        <ChatDoodleTileSvg color={color} size={260} />
      </View>
    </View>
  );
});

/**
 * Lightweight 3-dot animated typing indicator using native driver transforms.
 */
export const TypingDots: React.FC<{
  color?: string;
  size?: number;
  gap?: number;
}> = React.memo(({ color, size = 6, gap = 4 }) => {
  const palette = useThemeStore((s) => s.palette);
  const dotColor = color ?? palette.primary;
  const d0 = useRef(new Animated.Value(0)).current;
  const d1 = useRef(new Animated.Value(0)).current;
  const d2 = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const buildPulse = (val: Animated.Value, delayMs: number) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(delayMs),
          Animated.timing(val, {
            toValue: 1,
            duration: 320,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(val, {
            toValue: 0,
            duration: 320,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.delay(Math.max(0, 420 - delayMs)),
        ]),
      );

    const anims = [buildPulse(d0, 0), buildPulse(d1, 140), buildPulse(d2, 280)];
    anims.forEach((a) => a.start());
    return () => anims.forEach((a) => a.stop());
  }, [d0, d1, d2]);

  const dots = [d0, d1, d2];
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap }}>
      {dots.map((anim, idx) => (
        <Animated.View
          key={idx}
          style={{
            width: size,
            height: size,
            borderRadius: size / 2,
            backgroundColor: dotColor,
            opacity: anim.interpolate({ inputRange: [0, 1], outputRange: [0.35, 1] }),
            transform: [
              {
                translateY: anim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0, -3],
                }),
              },
              {
                scale: anim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0.85, 1.15],
                }),
              },
            ],
          }}
        />
      ))}
    </View>
  );
});

const doodleStyles = StyleSheet.create({
  doodleWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    opacity: 0.16,
    overflow: 'hidden',
  },
  doodleRow: {
    flexDirection: 'row',
  },
});

const styles = StyleSheet.create({
  ambientGlowTop: {
    position: 'absolute',
    top: -120,
    left: -80,
    width: 340,
    height: 340,
    borderRadius: 170,
  },
  ambientGlowBottom: {
    position: 'absolute',
    bottom: -140,
    right: -90,
    width: 360,
    height: 360,
    borderRadius: 180,
  },
  buttonBase: {
    minHeight: 50,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACING.xl,
    paddingVertical: SPACING.md,
  },
  screenHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: SPACING.lg,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  screenHeaderBackBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  screenHeaderTitle: {
    fontSize: 19,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  buttonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  secondaryBtnText: {
    fontSize: 15,
    fontWeight: '600',
  },
  inputLabel: {
    fontSize: 13,
    fontWeight: '600',
  },
  inputWrap: {
    minHeight: 48,
    borderRadius: RADII.lg,
    borderWidth: 1,
    paddingHorizontal: SPACING.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  inputField: {
    flex: 1,
    fontSize: 15,
    paddingVertical: 10,
  },
  errorText: {
    fontSize: 12,
    fontWeight: '500',
  },
  e2eeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  e2eeText: {
    fontSize: 11,
    fontWeight: '600',
  },
});
