import Constants from 'expo-constants'

export function apiOrigin() {
  const host = Constants.expoConfig?.hostUri?.split(':')[0]
  return process.env.EXPO_PUBLIC_API_URL || (__DEV__ && host ? `http://${host}:3100` : undefined)
}
