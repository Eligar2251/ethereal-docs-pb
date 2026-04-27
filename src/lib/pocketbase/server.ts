import PocketBase from 'pocketbase'
import { cookies } from 'next/headers'

export async function createClient() {
  const url = process.env.NEXT_PUBLIC_POCKETBASE_URL
  if (!url) throw new Error('NEXT_PUBLIC_POCKETBASE_URL is missing')

  const pb = new PocketBase(url)
  pb.autoCancellation(false)

  const cookieStore = await cookies()
  const authCookie = cookieStore.get('pb_auth')

  if (authCookie?.value) {
    // Реконструируем строку для loadFromCookie
    const cookieStr = 'pb_auth=' + authCookie.value
    try {
      pb.authStore.loadFromCookie(cookieStr)
    } catch (e) {
      console.warn('[PB Server] loadFromCookie failed:', e)
    }
  }

  return pb
}