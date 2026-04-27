import { redirect } from 'next/navigation'
import { cookies } from 'next/headers'
import PocketBase, { ClientResponseError } from 'pocketbase'
import { AppShell } from '@/components/AppShell/AppShell'
import type {
  Document,
  DocumentSummary,
  Profile,
  DocumentSettings,
} from '@/types/database'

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

function toDocSummary(item: Record<string, unknown>): DocumentSummary {
  return {
    id: item.id as string,
    user_id: (item.user as string) ?? '',
    title: (item.title as string) || 'Untitled Document',
    settings: normalizeSettings(item.settings),
    is_deleted: (item.is_deleted as boolean) ?? false,
    created_at: (item.created as string) || (item.created_at as string) || '',
    updated_at: (item.updated as string) || (item.updated_at as string) || '',
    content_preview:
      typeof item.content === 'string'
        ? item.content.slice(0, 140)
        : '',
  }
}

function toDoc(item: Record<string, unknown>): Document {
  return {
    id: item.id as string,
    user_id: (item.user as string) ?? '',
    title: (item.title as string) ?? '',
    content: (item.content as string) ?? '',
    settings: normalizeSettings(item.settings),
    is_deleted: (item.is_deleted as boolean) ?? false,
    deleted_at: (item.deleted_at as string) ?? null,
    created_at: (item.created as string) || (item.created_at as string) || '',
    updated_at: (item.updated as string) || (item.updated_at as string) || '',
  }
}

export default async function EditorPage() {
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
  let userName = ''

  try {
    const authData = await pb.collection('users').authRefresh()
    userId = authData.record?.id ?? ''
    userEmail = authData.record?.email ?? ''
    userName = (authData.record?.name as string) ?? ''

    console.log('[EditorPage] Auth OK:', { userId, userEmail, userName })

    if (!userId) redirect('/auth/login')
  } catch (e) {
    if (e instanceof ClientResponseError) {
      console.error('[EditorPage] authRefresh failed:', e.status, e.message)
    }
    redirect('/auth/login')
  }

  // Cookie строка для клиента
  const authCookieString = pb.authStore.exportToCookie({
    httpOnly: false,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'Lax',
    path: '/',
  })

  // ── Документы ────────────────────────────────────────────────
  let documents: DocumentSummary[] = []
  try {
    const items = await pb.collection('documents').getFullList()

    console.log('[EditorPage] Raw items:', items.length)

    // Отладка: смотрим что реально возвращает PocketBase
    if (items.length > 0) {
      const raw = items[0] as Record<string, unknown>
      console.log('[EditorPage] Raw item keys:', Object.keys(raw))
      console.log('[EditorPage] Raw item data:', JSON.stringify(raw))
    }

    documents = items
      .filter(item => item.is_deleted !== true)
      .map(item => toDocSummary(item as Record<string, unknown>))
      .sort((a, b) => {
        const dateA = a.updated_at ? new Date(a.updated_at).getTime() : 0
        const dateB = b.updated_at ? new Date(b.updated_at).getTime() : 0
        return dateB - dateA
      })

    console.log('[EditorPage] Documents loaded:', documents.length)
    if (documents.length > 0) {
      console.log('[EditorPage] First doc:', {
        id: documents[0].id,
        title: documents[0].title,
        created_at: documents[0].created_at,
        updated_at: documents[0].updated_at,
      })
    }
  } catch (e) {
    if (e instanceof ClientResponseError) {
      console.error('[EditorPage] Documents error:', e.status, e.message)
    } else {
      console.error('[EditorPage] Documents error:', e)
    }
  }

  // ── Профиль ──────────────────────────────────────────────────
  let profile: Profile | null = null
  try {
    const profileRecord = await pb
      .collection('profiles')
      .getFirstListItem(`user="${userId}"`)

    profile = {
      id: profileRecord.id,
      display_name:
        (profileRecord.display_name as string) ||
        userName ||
        userEmail.split('@')[0] ||
        null,
      avatar_url: (profileRecord.avatar_url as string) ?? null,
      theme: (profileRecord.theme as Profile['theme']) ?? 'light',
      font: (profileRecord.font as Profile['font']) ?? 'serif',
      editor_mode:
        (profileRecord.editor_mode as Profile['editor_mode']) ?? 'split',
      created_at: profileRecord.created,
      updated_at: profileRecord.updated,
    }
    console.log('[EditorPage] Profile loaded:', profile.id)
  } catch (e) {
    if (e instanceof ClientResponseError && e.status === 404) {
      try {
        const newProfile = await pb.collection('profiles').create({
          user: userId,
          display_name: userName || userEmail.split('@')[0],
          theme: 'light',
          font: 'serif',
          editor_mode: 'split',
        })
        profile = {
          id: newProfile.id,
          display_name:
            (newProfile.display_name as string) ||
            userName ||
            userEmail.split('@')[0],
          avatar_url: null,
          theme: 'light',
          font: 'serif',
          editor_mode: 'split',
          created_at: newProfile.created,
          updated_at: newProfile.updated,
        }
        console.log('[EditorPage] Profile auto-created:', newProfile.id)
      } catch (ce) {
        console.error('[EditorPage] Profile create failed:', ce)
      }
    } else {
      console.warn('[EditorPage] Profile fetch error:', e)
    }

    if (!profile) {
      profile = {
        id: '',
        display_name: userName || userEmail.split('@')[0] || null,
        avatar_url: null,
        theme: 'light',
        font: 'serif',
        editor_mode: 'split',
        created_at: '',
        updated_at: '',
      }
    }
  }

  // ── Первый документ ──────────────────────────────────────────
  let initialActiveDocument: Document | null = null
  if (documents.length > 0) {
    try {
      const firstDoc = await pb
        .collection('documents')
        .getOne(documents[0].id)

      initialActiveDocument = toDoc(firstDoc as Record<string, unknown>)
      console.log('[EditorPage] First doc loaded:', initialActiveDocument.id, 'updated:', initialActiveDocument.updated_at)
    } catch (e) {
      console.error('[EditorPage] First doc error:', e)
    }
  }

      return (
    <AppShell
      initialDocuments={documents}
      initialActiveDocument={initialActiveDocument}
      profile={profile}
      userEmail={userEmail}
      userId={userId}
      authCookieString={authCookieString}
    />
  )
}