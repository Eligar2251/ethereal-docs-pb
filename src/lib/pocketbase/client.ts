'use client'

import PocketBase from 'pocketbase'

let pb: PocketBase | null = null

export function initAuth(cookieStr: string): void {
  const client = createClient()
  try {
    client.authStore.loadFromCookie(cookieStr)
  } catch (e) {
    console.warn('[PB initAuth] loadFromCookie failed:', e)
  }
}

export function createClient(): PocketBase {
  const url = process.env.NEXT_PUBLIC_POCKETBASE_URL
  if (!url) throw new Error('[PocketBase] NEXT_PUBLIC_POCKETBASE_URL is not defined')

  if (pb) return pb

  pb = new PocketBase(url)
  pb.autoCancellation(false)

  if (typeof window !== 'undefined') {
    // Пробуем восстановить из document.cookie при первом создании
    const match = document.cookie.match(/(?:^|;\s*)pb_auth=([^;]*)/)
    if (match && match[1]) {
      try {
        pb.authStore.loadFromCookie('pb_auth=' + match[1])
        console.log('[PB Client] Restored from cookie, isValid:', pb.authStore.isValid)
      } catch (e) {
        console.warn('[PB Client] cookie restore failed:', e)
      }
    }

    // Синхронизация → cookie при изменении
    pb.authStore.onChange(() => {
      try {
        const full = pb!.authStore.exportToCookie({
          httpOnly: false,
          secure: process.env.NODE_ENV === 'production',
          sameSite: 'Lax',
          path: '/',
        })
        const value = full.split(';')[0]
        document.cookie =
          value +
          '; Path=/; SameSite=Lax; Max-Age=' +
          60 * 60 * 24 * 30 +
          (process.env.NODE_ENV === 'production' ? '; Secure' : '')
      } catch (e) {
        console.warn('[PB Client] syncCookie failed:', e)
      }
    })
  }

  return pb
}

export function resetClient(): void {
  pb = null
}