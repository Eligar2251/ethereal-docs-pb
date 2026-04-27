import { redirect } from 'next/navigation'
import { cookies } from 'next/headers'
import PocketBase, { ClientResponseError } from 'pocketbase'
import { TrashView } from '@/components/TrashView/TrashView'
import type { DocumentSummary, DocumentSettings } from '@/types/database'

const DEFAULT_SETTINGS: DocumentSettings = {
  theme: 'light',
  font: 'serif',
  editorMode: 'split',
  focusMode: false,
}

function normalizeSettings(settings: unknown): DocumentSettings {
  if (!settings || typeof settings !== 'object') return DEFAULT_SETTINGS
  const s = settings as Record<string, unknown>
  return {
    theme: (['light', 'dark', 'sepia'].includes(s.theme as string)
      ? s.theme
      : 'light') as DocumentSettings['theme'],
    font: (['serif', 'sans'].includes(s.font as string)
      ? s.font
      : 'serif') as DocumentSettings['font'],
    editorMode: (['split', 'preview', 'write'].includes(
      s.editorMode as string
    )
      ? s.editorMode
      : 'split') as DocumentSettings['editorMode'],
    focusMode: typeof s.focusMode === 'boolean' ? s.focusMode : false,
  }
}

export default async function TrashPage() {
  const cookieStore = await cookies()
  const authCookie = cookieStore.get('pb_auth')

  if (!authCookie?.value) {
    redirect('/auth/login')
  }

  const pbUrl = process.env.NEXT_PUBLIC_POCKETBASE_URL!
  const pb = new PocketBase(pbUrl)
  pb.autoCancellation(false)

  pb.authStore.loadFromCookie(`pb_auth=${authCookie.value}`)

  if (!pb.authStore.isValid) {
    redirect('/auth/login')
  }

  let userId = ''
  let userEmail = ''

  try {
    const authData = await pb.collection('users').authRefresh()
    userId = authData.record?.id ?? ''
    userEmail = authData.record?.email ?? ''

    if (!userId) redirect('/auth/login')
  } catch (e) {
    console.error('[TrashPage] authRefresh failed:', e)
    redirect('/auth/login')
  }

  // Загружаем ВСЕ документы без параметров, фильтруем в JS
  let trashedDocuments: DocumentSummary[] = []
  try {
    const items = await pb.collection('documents').getFullList()

    console.log('[TrashPage] Total items:', items.length)

    trashedDocuments = items
      .filter(item => item.is_deleted === true)
      .map(item => {
        const raw = item as Record<string, unknown>
        return {
          id: raw.id as string,
          user_id: (raw.user as string) ?? '',
          title: (raw.title as string) || 'Untitled Document',
          settings: normalizeSettings(raw.settings),
          is_deleted: true,
          created_at: (raw.created as string) || '',
          updated_at: (raw.updated as string) || '',
          content_preview:
            typeof raw.content === 'string'
              ? raw.content.slice(0, 140)
              : '',
        }
      })

    console.log('[TrashPage] Trashed docs:', trashedDocuments.length)
  } catch (e) {
    if (e instanceof ClientResponseError) {
      console.error('[TrashPage] Load error:', e.status, e.message)
    } else {
      console.error('[TrashPage] Load error:', e)
    }
  }

  return (
    <TrashView
      documents={trashedDocuments}
      userEmail={userEmail}
      userId={userId}
    />
  )
}