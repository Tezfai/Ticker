import ArrowLeft from 'lucide-react-native/icons/arrow-left'
import ArrowRight from 'lucide-react-native/icons/arrow-right'
import Check from 'lucide-react-native/icons/check'
import Eye from 'lucide-react-native/icons/eye'
import EyeOff from 'lucide-react-native/icons/eye-off'
import Moon from 'lucide-react-native/icons/moon'
import Sun from 'lucide-react-native/icons/sun'
import X from 'lucide-react-native/icons/x'
import {
  type ComponentRef,
  createContext,
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react'
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  type TextInputProps,
  useWindowDimensions,
  View,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import Svg, { Path } from 'react-native-svg'
import { night } from './colors'

export { day, night } from './colors'
export const Theme = createContext({ colors: night, toggle: () => {} })
export const useColors = () => useContext(Theme).colors

export function Brand({ markOnly = false }: { markOnly?: boolean }) {
  const c = useColors()
  return (
    <View style={[s.row, { gap: 8 }]} accessible accessibilityLabel="Ticker">
      <Svg width={32} height={32} viewBox="0 0 32 32">
        <Path fill={c.accent} d="M5 4H32L29 10H2ZM12 13H20L13 28H5Z" />
        <Path fill={c.accent} opacity={0.58} d="M23 13H28L21 28H16Z" />
      </Svg>
      {markOnly ? null : (
        <Text
          allowFontScaling={false}
          style={{ fontWeight: '700', fontSize: 26, letterSpacing: -1.25, color: c.ink }}
        >
          Ticker
        </Text>
      )}
    </View>
  )
}
export function ThemeSwitch() {
  const { colors: c, toggle } = useContext(Theme)
  const Icon = c.light ? Moon : Sun
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={c.light ? 'Use dark theme' : 'Use light theme'}
      onPress={toggle}
      hitSlop={6}
      style={[s.icon, { borderColor: c.line }]}
    >
      <Icon color={c.ink} size={19} />
    </Pressable>
  )
}

/** Runs instead of leaving the app when Android's own Back is pressed. */
export function useAndroidBack(goBack?: () => void, disabled = false) {
  useEffect(() => {
    if (Platform.OS !== 'android' || !goBack) return
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!disabled) goBack()
      return true
    })
    return () => subscription.remove()
  }, [goBack, disabled])
}

export function Screen({
  children,
  actions,
  back,
  backDisabled,
  footer,
  scrollPosition,
  onRefresh,
  refreshing,
  close,
  progress,
  action,
  center = false,
}: {
  children: ReactNode
  actions?: ReactNode
  back?: () => void
  backDisabled?: boolean
  footer?: ReactNode
  scrollPosition?: RefObject<number>
  onRefresh?: () => void
  refreshing?: boolean
  close?: () => void
  progress?: number
  action?: ReactNode
  center?: boolean
}) {
  const c = useColors()
  const { width } = useWindowDimensions()
  // The main tabs put five buttons beside the logo, which leaves no room for its word on small phones.
  const markOnly = !!actions && width < 384
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null)
  const restored = useRef(false)
  const [pulling, setPulling] = useState(false)
  useEffect(() => {
    if (!refreshing) setPulling(false)
  }, [refreshing])
  useAndroidBack(back ?? close, backDisabled)
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={[s.header, { backgroundColor: c.bg }]}>
          {back ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Back"
              disabled={backDisabled}
              hitSlop={8}
              style={[s.icon, { borderColor: c.line }]}
              onPress={back}
            >
              <ArrowLeft size={21} color={c.ink} />
            </Pressable>
          ) : (
            <Brand markOnly={markOnly} />
          )}
          {progress ? (
            <View
              style={[s.row, { gap: 5 }]}
              accessible
              accessibilityLabel={`Step ${progress} of 3`}
            >
              {[1, 2, 3].map((n) => (
                <View
                  key={n}
                  style={{
                    width: 28,
                    height: 4,
                    borderRadius: 2,
                    backgroundColor: n <= progress ? c.accent : c.line,
                  }}
                />
              ))}
            </View>
          ) : back ? (
            <Brand />
          ) : null}
          {close ? (
            <Pressable
              accessibilityLabel="Close"
              accessibilityRole="button"
              style={[s.icon, { borderColor: c.line }]}
              hitSlop={6}
              onPress={close}
            >
              <X size={20} color={c.ink} />
            </Pressable>
          ) : (
            <View style={[s.row, { gap: 8 }]}>
              {actions}
              <ThemeSwitch />
            </View>
          )}
        </View>
        <ScrollView
          ref={scroll}
          onContentSizeChange={
            scrollPosition
              ? () => {
                  if (restored.current) return
                  restored.current = true
                  if (scrollPosition.current > 0)
                    scroll.current?.scrollTo({ y: scrollPosition.current, animated: false })
                }
              : undefined
          }
          scrollEventThrottle={48}
          onScroll={
            scrollPosition
              ? (e) => {
                  scrollPosition.current = Math.max(0, e.nativeEvent.contentOffset.y)
                }
              : undefined
          }
          refreshControl={
            onRefresh ? (
              <RefreshControl
                refreshing={pulling && !!refreshing}
                onRefresh={() => {
                  if (refreshing) return
                  setPulling(true)
                  onRefresh()
                }}
                tintColor={c.accent}
                colors={[c.accent]}
                progressBackgroundColor={c.panel}
              />
            ) : undefined
          }
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets={false}
          contentContainerStyle={[
            s.frame,
            {
              paddingTop: 20,
              paddingBottom: 24,
              justifyContent: center ? 'center' : 'flex-start',
              gap: 20,
            },
          ]}
        >
          {children}
        </ScrollView>
        {action ? (
          <View style={[s.frame, { flexGrow: 0, paddingVertical: 12, gap: 10 }]}>{action}</View>
        ) : null}
        {footer}
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}
export function Heading({ title, note, tag }: { title: string; note?: string; tag?: string }) {
  const c = useColors()
  return (
    <View style={{ gap: 9 }}>
      {tag ? <Text style={[s.eyebrow, { color: c.accent }]}>{tag}</Text> : null}
      <Text accessibilityRole="header" style={[s.title, { color: c.ink }]}>
        {title}
      </Text>
      {note ? <Text style={[s.body, { color: c.muted }]}>{note}</Text> : null}
    </View>
  )
}

type ButtonProps = {
  label: string
  onPress: () => void
  disabled?: boolean
  busy?: boolean
  secondary?: boolean
  arrow?: boolean
  icon?: ReactNode
}
export function Button({
  label,
  onPress,
  disabled = false,
  busy = false,
  secondary = false,
  arrow = false,
  icon,
}: ButtonProps) {
  const c = useColors()
  const color = secondary ? c.ink : c.onButton
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [
        s.button,
        {
          borderColor: secondary ? c.line : c.button,
          backgroundColor: secondary ? c.panel : c.button,
          opacity: disabled ? 0.5 : pressed ? 0.78 : 1,
        },
      ]}
    >
      {busy ? (
        <ActivityIndicator color={color} />
      ) : (
        <>
          {icon}
          <Text style={[s.buttonText, { color }]}>{label}</Text>
          {arrow ? <ArrowRight color={color} size={19} /> : null}
        </>
      )}
    </Pressable>
  )
}
export function Link({
  label,
  onPress,
  disabled = false,
}: {
  label: string
  onPress: () => void
  disabled?: boolean
}) {
  const c = useColors()
  return (
    <Pressable
      accessibilityRole="button"
      hitSlop={6}
      disabled={disabled}
      style={({ pressed }) => ({
        minHeight: 36,
        justifyContent: 'center',
        alignItems: 'center',
        opacity: disabled || pressed ? 0.55 : 1,
      })}
      onPress={onPress}
    >
      <Text style={{ color: c.accent, fontSize: 15, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  )
}
export function Notice({ message, positive = false }: { message: string; positive?: boolean }) {
  const c = useColors()
  return (
    <Text
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      style={[s.small, { color: positive ? c.accent : c.danger }]}
    >
      {message}
    </Text>
  )
}

/** A problem with a list kept on this phone. A damaged one can be deleted, but only on purpose. */
export function RecordNotice({
  what,
  error,
  damaged,
  reset,
}: {
  what: string
  error: string
  damaged: boolean
  reset: () => Promise<void>
}) {
  if (!error && !damaged) return null
  return (
    <View style={{ gap: 4 }}>
      {error ? <Notice message={error} /> : null}
      {damaged ? (
        <Link
          label={`Delete the damaged ${what}`}
          onPress={() =>
            Alert.alert(
              `Delete the damaged ${what}?`,
              `All ${what} saved on this phone will be removed. This can’t be undone. If you have a backup, load it instead.`,
              [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Delete', style: 'destructive', onPress: () => void reset() },
              ],
            )
          }
        />
      ) : null}
    </View>
  )
}

export function Field({
  label,
  icon,
  password,
  ...props
}: TextInputProps & { label: string; icon?: ReactNode; password?: boolean }) {
  const [focus, setFocus] = useState(false)
  const [visible, setVisible] = useState(false)
  const c = useColors()
  const EyeIcon = visible ? EyeOff : Eye
  return (
    <View style={{ gap: 9 }}>
      <Text style={[s.label, { color: c.ink }]}>{label}</Text>
      <View
        style={[
          s.field,
          { borderColor: focus ? c.accent : c.line, backgroundColor: c.panel },
          props.multiline && { paddingVertical: 14 },
        ]}
      >
        {icon}
        <TextInput
          accessibilityLabel={label}
          autoCapitalize="none"
          autoCorrect={false}
          placeholderTextColor={c.muted}
          selectionColor={c.accent}
          {...props}
          secureTextEntry={password && !visible}
          style={[
            { color: c.ink, fontSize: 16, flex: 1, padding: 0, minHeight: 50 },
            props.multiline && { minHeight: 66, lineHeight: 22, textAlignVertical: 'top' },
          ]}
          onFocus={() => setFocus(true)}
          onBlur={() => setFocus(false)}
        />
        {password ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={visible ? 'Hide password' : 'Show password'}
            onPress={() => setVisible((v) => !v)}
            hitSlop={10}
          >
            <EyeIcon size={20} color={c.muted} />
          </Pressable>
        ) : null}
      </View>
    </View>
  )
}
export function Checkmark({ selected }: { selected: boolean }) {
  const c = useColors()
  return (
    <View
      style={{
        width: 23,
        height: 23,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: 12,
        borderWidth: 1.4,
        borderColor: selected ? c.accent : c.line,
        backgroundColor: selected ? c.accent : 'transparent',
      }}
    >
      {selected ? <Check size={15} strokeWidth={3} color={c.onButton} /> : null}
    </View>
  )
}
export const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  header: {
    alignSelf: 'center',
    width: '100%',
    maxWidth: 520,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 24,
    paddingVertical: 10,
  },
  frame: { alignSelf: 'center', width: '100%', maxWidth: 520, paddingHorizontal: 24, flexGrow: 1 },
  icon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  eyebrow: { fontSize: 12, fontWeight: '600', letterSpacing: 1.5 },
  title: { fontSize: 33, fontWeight: '600', lineHeight: 39, letterSpacing: -1.25 },
  body: { fontSize: 16, lineHeight: 23 },
  small: { fontSize: 14, lineHeight: 20 },
  label: { fontSize: 15, fontWeight: '600', letterSpacing: -0.2 },
  button: {
    minHeight: 54,
    borderWidth: 1,
    borderRadius: 15,
    paddingVertical: 12,
    paddingHorizontal: 16,
    flexDirection: 'row',
    gap: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: { fontSize: 17, fontWeight: '600', letterSpacing: -0.3 },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 15,
    minHeight: 54,
  },
})
