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
  useWindowDimensions,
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
              ? 'rgba(99, 102, 241, 0.07)'
              : 'rgba(79, 70, 229, 0.045)',
          },
        ]}
      />
      <View
        pointerEvents="none"
        style={[
          styles.ambientGlowBottom,
          {
            backgroundColor: isDark
              ? 'rgba(37, 99, 235, 0.06)'
              : 'rgba(59, 130, 246, 0.05)',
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
  const isDark = palette.mode === 'dark';
  return (
    <View style={styles.screenHeader}>
      {onBack ? (
        <Pressable
          onPress={onBack}
          hitSlop={8}
          style={({ pressed }) => [
            styles.screenHeaderBackBtn,
            {
              backgroundColor: isDark ? palette.glassCard : 'rgba(255, 255, 255, 0.96)',
              borderColor: palette.glassBorder,
              shadowColor: isDark ? '#000000' : '#0F172A',
              shadowOpacity: isDark ? 0.28 : 0.06,
              opacity: pressed ? 0.72 : 1,
            },
          ]}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <ArrowLeft size={18} strokeWidth={2.2} color={palette.textPrimary} />
        </Pressable>
      ) : null}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.85}
          style={[styles.screenHeaderTitle, { color: palette.textPrimary }]}
        >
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
        <View style={styles.buttonRow}>
          {icon}
          <Text style={[styles.secondaryBtnText, { color: palette.error }]}>{title}</Text>
        </View>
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
  variant?: 'solid' | 'soft';
}> = ({ username, displayName, avatarUrl, size = 44, isOnline, verified, variant = 'solid' }) => {
  const palette = useThemeStore((s) => s.palette);
  const initials = getAvatarInitials({ username, displayName });
  const dotSize = Math.max(10, Math.round(size * 0.26));
  const isDark = palette.mode === 'dark';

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
      ) : variant === 'soft' ? (
        <View
          style={{
            width: size,
            height: size,
            borderRadius: size / 2,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: isDark ? 'rgba(43, 127, 255, 0.20)' : 'rgba(43, 127, 255, 0.13)',
            borderWidth: 1,
            borderColor: isDark ? 'rgba(96, 165, 250, 0.34)' : 'rgba(43, 127, 255, 0.32)',
          }}
        >
          <Text
            style={{
              color: isDark ? '#93C5FD' : '#1A6AE5',
              fontWeight: '700',
              fontSize: Math.max(9, Math.round(size * (initials.length > 1 ? 0.36 : 0.42))),
            }}
          >
            {initials}
          </Text>
        </View>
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

export const ChatDoodleTileSvg: React.FC<{ color: string; strokeOpacity?: number; size?: number }> = React.memo(({
  color,
  strokeOpacity = 1,
  size = 280,
}) => (
  <Svg width={size} height={size} viewBox="0 0 360 360">
    <G stroke={color} strokeOpacity={strokeOpacity} fill="none" strokeWidth={1.65} strokeLinecap="round" strokeLinejoin="round">
      {/* Voice waveform speech bubble (top-left) */}
      <G transform="translate(24 18) rotate(-8 24 20)">
        <Path d="M8 6h30a6 6 0 0 1 6 6v14a6 6 0 0 1-6 6H19l-7 6v-6H8a6 6 0 0 1-6-6V12a6 6 0 0 1 6-6Z" />
        <Line x1="13" y1="15" x2="13" y2="23" />
        <Line x1="18" y1="12" x2="18" y2="26" />
        <Line x1="23" y1="14" x2="23" y2="24" />
        <Line x1="28" y1="11" x2="28" y2="27" />
        <Line x1="33" y1="16" x2="33" y2="22" />
      </G>

      {/* Padlock (top-center-left) */}
      <G transform="translate(120 18) rotate(10 16 18)">
        <Path d="M9 14v-4a7 7 0 0 1 14 0v4" />
        <Rect x="6" y="14" width="20" height="16" rx="4" />
        <Circle cx="16" cy="21" r="1.6" />
        <Line x1="16" y1="22.8" x2="16" y2="25.5" />
      </G>

      {/* PIN *** pill badge (top-center-right) */}
      <G transform="translate(202 22) rotate(-7 26 12)">
        <Rect x="2" y="2" width="48" height="21" rx="7" />
        <Line x1="13" y1="9" x2="13" y2="16" />
        <Line x1="9.8" y1="10.8" x2="16.2" y2="14.2" />
        <Line x1="16.2" y1="10.8" x2="9.8" y2="14.2" />
        <Line x1="26" y1="9" x2="26" y2="16" />
        <Line x1="22.8" y1="10.8" x2="29.2" y2="14.2" />
        <Line x1="29.2" y1="10.8" x2="22.8" y2="14.2" />
        <Line x1="39" y1="9" x2="39" y2="16" />
        <Line x1="35.8" y1="10.8" x2="42.2" y2="14.2" />
        <Line x1="42.2" y1="10.8" x2="35.8" y2="14.2" />
      </G>

      {/* Pennant flag (top-right) */}
      <G transform="translate(300 20) rotate(12 16 18)">
        <Line x1="6" y1="4" x2="6" y2="33" />
        <Path d="M6 5l22 6.5L6 19" />
      </G>

      {/* Lab Erlenmeyer flask (upper-left) */}
      <G transform="translate(22 104) rotate(9 18 18)">
        <Line x1="12" y1="4" x2="24" y2="4" />
        <Path d="M14 4v9L5 29a3.5 3.5 0 0 0 3 5h20a3.5 3.5 0 0 0 3-5l-9-16V4" />
        <Path d="M8.5 24c3-2 6 2 9.5 0s6.5-2 9.5 0" />
      </G>

      {/* Puzzle piece (upper-center-left) */}
      <G transform="translate(116 100) rotate(-14 18 18)">
        <Path d="M6 9h7.5a3.2 3.2 0 1 1 5 0H26v7.5a3.2 3.2 0 1 1 0 5V29h-7.5a3.2 3.2 0 1 0-5 0H6v-7.5a3.2 3.2 0 1 0 0-5V9Z" />
      </G>

      {/* Flip-flop sandals pair (upper-center-right) */}
      <G transform="translate(206 102) rotate(14 20 18)">
        <Rect x="2" y="5" width="14" height="27" rx="7" />
        <Path d="M4 15l5-4 5 4" />
        <G transform="rotate(-10 28 20)">
          <Rect x="21" y="7" width="14" height="27" rx="7" />
          <Path d="M23 17l5-4 5 4" />
        </G>
      </G>

      {/* Beamed eighth music notes (upper-right) */}
      <G transform="translate(298 106) rotate(-10 16 16)">
        <Circle cx="8" cy="25" r="4" />
        <Circle cx="24" cy="22" r="4" />
        <Path d="M12 25V7l16-3v18" />
        <Line x1="12" y1="12" x2="28" y2="9" />
      </G>

      {/* Heart outline (lower-mid-left) */}
      <G transform="translate(26 194) rotate(-12 18 18)">
        <Path d="M18 31s-12-7.8-12-16.5A6.8 6.8 0 0 1 18 10a6.8 6.8 0 0 1 12 4.5C30 23.2 18 31 18 31Z" />
      </G>

      {/* Text message chat bubble (center-left) */}
      <G transform="translate(118 190) rotate(6 22 18)">
        <Path d="M7 5h30a6 6 0 0 1 6 6v13a6 6 0 0 1-6 6H17l-7 6v-6H7a6 6 0 0 1-6-6V11a6 6 0 0 1 6-6Z" />
        <Line x1="10" y1="14" x2="34" y2="14" />
        <Line x1="10" y1="21" x2="26" y2="21" />
      </G>

      {/* Storefront awning shop (center-right) */}
      <G transform="translate(212 192) rotate(-8 20 18)">
        <Path d="M5 12l3-6h24l3 6" />
        <Path d="M4 12a4 4 0 0 0 8 0a4 4 0 0 0 8 0a4 4 0 0 0 8 0a4 4 0 0 0 8 0" />
        <Path d="M7 16v15h26V16" />
        <Rect x="15" y="21" width="10" height="10" rx="1" />
      </G>

      {/* Add-contact user icon (mid-right) */}
      <G transform="translate(298 194) rotate(8 18 18)">
        <Circle cx="13" cy="11" r="4.5" />
        <Path d="M4 28c0-4.5 4-7.5 9-7.5s9 3 9 7.5" />
        <Line x1="28" y1="11" x2="28" y2="19" />
        <Line x1="24" y1="15" x2="32" y2="15" />
      </G>

      {/* Map location pin (bottom-left) */}
      <G transform="translate(26 286) rotate(-9 16 18)">
        <Path d="M16 33s10-9.6 10-18a10 10 0 1 0-20 0c0 8.4 10 18 10 18Z" />
        <Circle cx="16" cy="15" r="3.6" />
      </G>

      {/* Baby bottle (bottom-center-left) */}
      <G transform="translate(116 284) rotate(14 16 18)">
        <Path d="M13 6a3 3 0 0 1 6 0v3h-6V6Z" />
        <Rect x="10" y="9" width="12" height="4" rx="1.5" />
        <Rect x="9" y="13" width="14" height="20" rx="4" />
        <Line x1="12" y1="19" x2="16" y2="19" />
        <Line x1="12" y1="24" x2="15" y2="24" />
        <Line x1="12" y1="29" x2="16" y2="29" />
      </G>

      {/* Crescent moon & single note (bottom-center-right) */}
      <G transform="translate(204 286) rotate(-11 16 18)">
        <Path d="M21 6a12 12 0 1 0 10 19A10 10 0 0 1 21 6Z" />
      </G>
      <G transform="translate(248 274) rotate(12 12 14)">
        <Circle cx="8" cy="21" r="3.2" />
        <Path d="M11.2 21V6l8 3" />
      </G>

      {/* Apple outline (bottom-right) */}
      <G transform="translate(302 288) rotate(-10 16 18)">
        <Path d="M16 10c3-4 8-3 9 2c1 5-2 15-6 17c-2 1-3 0-3 0s-1 1-3 0c-4-2-7-12-6-17c1-5 6-6 9-2Z" />
        <Path d="M16 10c0-3 2-5 4-6" />
      </G>

      {/* Small Padlock & Pushpin accents (bottom edges) */}
      <G transform="translate(166 322) rotate(-12 12 14)">
        <Path d="M7 10V7.5a4.5 4.5 0 0 1 9 0V10" />
        <Rect x="4.5" y="10" width="14" height="11" rx="3" />
      </G>
      <G transform="translate(262 320) rotate(22 14 14)">
        <Path d="M8 5h10l-2 7l4 4H6l4-4l-2-7Z" />
        <Line x1="13" y1="16" x2="13" y2="26" />
      </G>

      {/* Four-point sparkles */}
      <Path d="M90 22l2 5 5 2-5 2-2 5-2-5-5-2 5-2 2-5Z" />
      <Path d="M180 68l1.6 4 4 1.6-4 1.6-1.6 4-1.6-4-4-1.6 4-1.6 1.6-4Z" />
      <Path d="M278 72l1.8 4.4 4.4 1.8-4.4 1.8-1.8 4.4-1.8-4.4-4.4-1.8 4.4-1.8 1.8-4.4Z" />
      <Path d="M86 154l1.8 4.2 4.2 1.8-4.2 1.8-1.8 4.2-1.8-4.2-4.2-1.8 4.2-1.8 1.8-4.2Z" />
      <Path d="M184 150l1.6 3.8 3.8 1.6-3.8 1.6-1.6 3.8-1.6-3.8-3.8-1.6 3.8-1.6 1.6-3.8Z" />
      <Path d="M276 250l1.8 4.4 4.4 1.8-4.4 1.8-1.8 4.4-1.8-4.4-4.4-1.8 4.4-1.8 1.8-4.4Z" />
      <Path d="M82 252l1.6 3.8 3.8 1.6-3.8 1.6-1.6 3.8-1.6-3.8-3.8-1.6 3.8-1.6 1.6-3.8Z" />
      <Path d="M74 334l1.6 4 4 1.6-4 1.6-1.6 4-1.6-4-4-1.6 4-1.6 1.6-4Z" />

      {/* Diamonds & crosses */}
      <Path d="M15 70l4-4 4 4-4 4-4-4Z" />
      <Path d="M266 156l4-4 4 4-4 4-4-4Z" />
      <Path d="M168 256l4-4 4 4-4 4-4-4Z" />
      <Path d="M14 156l5 5M19 156l-5 5" />
      <Path d="M284 18l5 5M289 18l-5 5" />
      <Path d="M338 158l5 5M343 158l-5 5" />
      <Path d="M334 252l5 5M339 252l-5 5" />

      {/* Small floating rings */}
      <Circle cx="14" cy="18" r="3" />
      <Circle cx="176" cy="22" r="2.8" />
      <Circle cx="342" cy="70" r="3.2" />
      <Circle cx="72" cy="96" r="2.6" />
      <Circle cx="168" cy="108" r="3" />
      <Circle cx="288" cy="154" r="2.8" />
      <Circle cx="74" cy="184" r="3" />
      <Circle cx="182" cy="204" r="2.8" />
      <Circle cx="14" cy="252" r="2.6" />
      <Circle cx="100" cy="284" r="3" />
      <Circle cx="192" cy="300" r="2.8" />
      <Circle cx="344" cy="336" r="3.2" />
      <Circle cx="122" cy="340" r="2.8" />
    </G>
  </Svg>
));

export const ChatDoodleBackground: React.FC<{
  color: string;
  strokeOpacity?: number;
  disabled?: boolean;
  animated?: boolean;
  opacity?: number;
}> = React.memo(({ color, strokeOpacity = 1, disabled = false, animated = true, opacity = 1 }) => {
  const { width, height } = useWindowDimensions();
  const driftProgress = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (disabled || !animated) {
      driftProgress.setValue(0);
      return;
    }

    const anim = Animated.loop(
      Animated.timing(driftProgress, {
        toValue: 1,
        duration: 28000,
        easing: Easing.inOut(Easing.sin),
        useNativeDriver: true,
      }),
    );
    anim.start();
    return () => anim.stop();
  }, [disabled, animated, driftProgress]);

  if (disabled) return null;

  const tileSize = 280;
  const cols = Math.max(2, Math.ceil((width + 72) / tileSize) + 1);
  const rows = Math.max(3, Math.ceil((height + 72) / tileSize) + 1);
  const canvasWidth = cols * tileSize;
  const canvasHeight = rows * tileSize;

  const translateX = driftProgress.interpolate({
    inputRange: [0, 0.33, 0.66, 1],
    outputRange: [0, 14, -10, 0],
  });
  const translateY = driftProgress.interpolate({
    inputRange: [0, 0.33, 0.66, 1],
    outputRange: [0, 18, -12, 0],
  });
  const pulseOpacity = driftProgress.interpolate({
    inputRange: [0, 0.5, 1],
    outputRange: [0.85 * opacity, opacity, 0.85 * opacity],
  });

  return (
    <View style={doodleStyles.doodleWrap} pointerEvents="none" collapsable={false}>
      <Animated.View
        collapsable={false}
        style={[
          doodleStyles.doodleCanvas,
          {
            width: canvasWidth,
            height: canvasHeight,
            opacity: animated ? pulseOpacity : opacity,
            transform: animated ? [{ translateX }, { translateY }] : undefined,
          },
        ]}
      >
        {Array.from({ length: rows }).map((_, rIdx) => (
          <View key={`doodle-r-${rIdx}`} style={[doodleStyles.doodleRow, { width: canvasWidth, height: tileSize }]}>
            {Array.from({ length: cols }).map((__, cIdx) => (
              <ChatDoodleTileSvg
                key={`doodle-t-${rIdx}-${cIdx}`}
                color={color}
                strokeOpacity={strokeOpacity}
                size={tileSize}
              />
            ))}
          </View>
        ))}
      </Animated.View>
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
    overflow: 'hidden',
  },
  doodleCanvas: {
    position: 'absolute',
    top: -32,
    left: -32,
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
    paddingTop: SPACING.sm,
    paddingBottom: SPACING.md,
  },
  screenHeaderBackBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },
  screenHeaderTitle: {
    fontSize: 18,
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
