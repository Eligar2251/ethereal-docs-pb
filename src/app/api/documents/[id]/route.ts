import { NextRequest, NextResponse } from 'next/server'
import PocketBase, { ClientResponseError } from 'pocketbase'
import { cookies } from 'next/headers'
import type { DocumentSettings } from '@/types/database'

const MAX_CONTENT_SIZE = 500_000
const MAX_TITLE_LENGTH = 200

function isValidSettings(value: unknown): value is DocumentSettings {
  if (!value || typeof value !== 'object') return false
  const s = value as Record<string, unknown>
  return (
    ['light', 'dark', 'sepia'].includes(String(s.theme)) &&
    ['serif', 'sans'].includes(String(s.font)) &&
    ['split', 'preview', 'write'].includes(String(s.editorMode)) &&
    typeof s.focusMode === 'boolean'
  )
}

function sanitizeTitle(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  return raw.slice(0, MAX_TITLE_LENGTH).replace(/[<>"]/g, '')
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params

  console.log('[API PATCH] Document id:', id)

  const pbUrl = process.env.NEXT_PUBLIC_POCKETBASE_URL
  if (!pbUrl) {
    return NextResponse.json(
      { error: 'PocketBase URL not configured' },
      { status: 500 }
    )
  }

  const pb = new PocketBase(pbUrl)
  pb.autoCancellation(false)

  // ── Auth ──────────────────────────────────────────────────────
  const cookieStore = await cookies()
  const authCookie = cookieStore.get('pb_auth')

  console.log('[API PATCH] Cookie exists:', !!authCookie?.value)

  if (!authCookie?.value) {
    return NextResponse.json({ error: 'No auth cookie' }, { status: 401 })
  }

  try {
    pb.authStore.loadFromCookie(`pb_auth=${authCookie.value}`)
    console.log('[API PATCH] Auth loaded, isValid:', pb.authStore.isValid)
  } catch (e) {
    console.error('[API PATCH] loadFromCookie failed:', e)
    return NextResponse.json({ error: 'Invalid auth cookie' }, { status: 401 })
  }

  if (!pb.authStore.isValid) {
    return NextResponse.json({ error: 'Auth invalid' }, { status: 401 })
  }

  try {
    await pb.collection('users').authRefresh()
    console.log('[API PATCH] authRefresh OK, userId:', pb.authStore.record?.id)
  } catch (e) {
    if (e instanceof ClientResponseError) {
      console.error('[API PATCH] authRefresh failed:', e.status, e.message)
    }
    return NextResponse.json({ error: 'Session expired' }, { status: 401 })
  }

  // ── Parse body ────────────────────────────────────────────────
  let body: { title?: unknown; content?: unknown; settings?: unknown }
  try {
    const rawText = await request.text()
    console.log(
      '[API PATCH] Raw body size (bytes):',
      Buffer.byteLength(rawText, 'utf8')
    )
    body = JSON.parse(rawText)
  } catch (e) {
    console.error('[API PATCH] Body parse error:', e)
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  console.log('[API PATCH] Body keys:', Object.keys(body))

  // ── Build payload ─────────────────────────────────────────────
  const payload: Record<string, unknown> = {}

  if (body.title !== undefined) {
    const title = sanitizeTitle(body.title)
    if (title === null) {
      return NextResponse.json({ error: 'Invalid title' }, { status: 400 })
    }
    payload.title = title
  }

  if (body.content !== undefined) {
    if (typeof body.content !== 'string') {
      return NextResponse.json({ error: 'Invalid content' }, { status: 400 })
    }
    if (body.content.length > MAX_CONTENT_SIZE) {
      return NextResponse.json({ error: 'Content too large' }, { status: 400 })
    }
    payload.content = body.content
    console.log('[API PATCH] Content length:', body.content.length)
  }

  if (body.settings !== undefined) {
    if (!isValidSettings(body.settings)) {
      console.error('[API PATCH] Invalid settings:', JSON.stringify(body.settings))
      return NextResponse.json({ error: 'Invalid settings' }, { status: 400 })
    }
    payload.settings = body.settings
  }

  console.log('[API PATCH] Updating with payload keys:', Object.keys(payload))

  // ── PocketBase update ─────────────────────────────────────────
  try {
    const updated = await pb.collection('documents').update(id, payload)
    console.log('[API PATCH] Updated OK:', updated.id)
    return NextResponse.json(updated)
  } catch (error) {
    if (error instanceof ClientResponseError) {
      console.error('[API PATCH] PB update error status:', error.status)
      console.error('[API PATCH] PB update error message:', error.message)
      console.error(
        '[API PATCH] PB update error data:',
        JSON.stringify(error.data, null, 2)
      )
      console.error(
        '[API PATCH] PB update error response:',
        JSON.stringify(error.response, null, 2)
      )

      return NextResponse.json(
        {
          error: error.message,
          details: error.data ?? null,
          pbStatus: error.status,
        },
        { status: error.status || 400 }
      )
    }
    console.error('[API PATCH] Unknown error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}