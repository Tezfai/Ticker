import { Stack } from 'expo-router'
import { night } from '../src/colors'

export default function Layout() {
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: night.bg } }} />
  )
}
