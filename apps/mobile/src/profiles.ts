import { File } from 'expo-file-system'
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator'
import * as ImagePicker from 'expo-image-picker'
import { client } from './client'
import type { Profile } from './model'

const bucket = 'ticker-avatars'
const fields =
  'display_name,username,avatar_path,experience,interests,symbols,coin_ids,issuer_relationship,paid_promotion'
export async function savePins(
  id: string,
  pins: string[],
  field: 'coin_ids' | 'symbols' = 'coin_ids',
) {
  const { data, error } = await client()
    .from('profiles')
    .update({ [field]: pins })
    .eq('id', id)
    .select(field)
    .single()
  if (error) throw error
  return ('coin_ids' in data ? data.coin_ids : data.symbols) as string[]
}
export async function readProfile(id: string): Promise<Profile | null> {
  const { data, error } = await client().from('profiles').select(fields).eq('id', id).maybeSingle()
  if (error) throw error
  return data
}
export async function avatarLink(path: string) {
  const { data, error } = await client().storage.from(bucket).createSignedUrl(path, 3600)
  if (error) throw error
  return data.signedUrl
}
export async function choosePhoto() {
  const selected = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsEditing: true,
    aspect: [1, 1],
    quality: 0.9,
  })
  if (selected.canceled) return null
  const asset = selected.assets[0]
  const context = ImageManipulator.manipulate(asset.uri)
  const side = Math.min(asset.width, asset.height)
  context.crop({
    originX: Math.floor((asset.width - side) / 2),
    originY: Math.floor((asset.height - side) / 2),
    width: side,
    height: side,
  })
  context.resize({ width: 384, height: 384 })
  const image = await context.renderAsync()
  const result = await image.saveAsync({ compress: 0.8, format: SaveFormat.JPEG })
  return result.uri
}
export async function saveProfile(
  id: string,
  previous: Profile | null,
  draft: Profile,
  photo?: string | null,
) {
  const next = { ...draft }
  const photos = client().storage.from(bucket)
  if (photo === null) next.avatar_path = null
  if (photo) {
    const bytes = await new File(photo).arrayBuffer()
    const path = `${id}/${Date.now()}.jpg`
    const upload = await photos.upload(path, bytes, { contentType: 'image/jpeg' })
    if (upload.error) throw upload.error
    next.avatar_path = path
  }
  const table = client().from('profiles')
  const query = previous ? table.update(next).eq('id', id) : table.insert(next)
  const { data, error } = await query.select(fields).single()
  if (error) {
    // A connection failure can leave the result unknown. Only clean up on a definite rejection.
    if (photo && next.avatar_path && error.code === '23505') await photos.remove([next.avatar_path])
    throw error
  }
  if (previous?.avatar_path && previous.avatar_path !== next.avatar_path) {
    const removal = await photos.remove([previous.avatar_path])
    if (removal.error)
      return {
        profile: data as Profile,
        warning: 'Changes saved. The previous private photo could not be deleted.',
      }
  }
  return { profile: data as Profile, warning: '' }
}
