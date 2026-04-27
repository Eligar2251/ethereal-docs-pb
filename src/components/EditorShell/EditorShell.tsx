'use client'

import {
  useState,
  useCallback,
  useRef,
  useEffect,
  memo,
  useDeferredValue,
} from 'react'
import dynamic from 'next/dynamic'
import { motion, AnimatePresence } from 'framer-motion'
import { Toolbar } from '@/components/Toolbar/Toolbar'
import { ThemeProvider } from '@/components/ThemeProvider/ThemeProvider'
import { useFocusMode } from '@/hooks/useFocusMode'
import { useSessionGuard } from '@/hooks/useSessionGuard'
import { SessionExpiredBanner } from '@/components/SessionExpiredBanner/SessionExpiredBanner'
import type { Document, EditorMode, DocumentSettings } from '@/types/database'
import type { SaveState } from '@/components/SaveIndicator/SaveIndicator'
import styles from './EditorShell.module.css'

const Editor = dynamic(
  () => import('@/components/Editor/Editor').then(m => ({ default: m.Editor })),
  { ssr: false }
)
const MarkdownPreview = dynamic(
  () =>
    import('@/components/MarkdownPreview/MarkdownPreview').then(m => ({
      default: m.MarkdownPreview,
    })),
  { ssr: false }
)
const SettingsPanel = dynamic(
  () =>
    import('@/components/SettingsPanel/SettingsPanel').then(m => ({
      default: m.SettingsPanel,
    })),
  { ssr: false }
)

const AUTOSAVE_DELAY = 2000
const MAX_CONTENT_SIZE = 500_000
const MAX_TITLE_LENGTH = 200

function sanitizeTitle(raw: string): string {
  return raw.slice(0, MAX_TITLE_LENGTH).replace(/[<>"]/g, '')
}

async function patchDocument(
  id: string,
  title: string,
  content: string,
  settings: DocumentSettings
): Promise<void> {
  const bodyPayload = { title, content, settings }
  const bodyString = JSON.stringify(bodyPayload)

  console.log('[patchDocument] id:', id)
  console.log('[patchDocument] title length:', title.length)
  console.log('[patchDocument] content length:', content.length)
  console.log('[patchDocument] body size (bytes):', new Blob([bodyString]).size)
  console.log('[patchDocument] settings:', JSON.stringify(settings))

  let res: Response
  try {
    res = await fetch(`/api/documents/${id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
      },
      credentials: 'same-origin',
      body: bodyString,
    })
  } catch (networkErr) {
    console.error('[patchDocument] Network error:', networkErr)
    throw new Error('Network error during save')
  }

  console.log('[patchDocument] Response status:', res.status)

  if (res.ok) {
    console.log('[patchDocument] Save successful')
    return
  }

  let errorData: unknown = null
  try {
    errorData = await res.json()
  } catch {
    try {
      errorData = await res.text()
    } catch {
      errorData = null
    }
  }

  console.error('[patchDocument] Failed:', res.status, errorData)
  console.error('[patchDocument] Error details:', JSON.stringify(errorData, null, 2))
  throw new Error(`Save failed: ${res.status} — ${JSON.stringify(errorData)}`)
}

function useAutosave(onStateChange: (s: SaveState) => void) {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [])

  const save = useCallback(
    async (
      id: string,
      title: string,
      content: string,
      settings: DocumentSettings
    ) => {
      if (!mountedRef.current) return

      if (content.length > MAX_CONTENT_SIZE) {
        console.error('[Autosave] Content too large:', content.length)
        onStateChange('error')
        return
      }

      onStateChange('saving')

      try {
        await patchDocument(id, title, content, settings)

        if (!mountedRef.current) return
        onStateChange('saved')

        setTimeout(() => {
          if (mountedRef.current) onStateChange('idle')
        }, 2000)
      } catch (err) {
        if (!mountedRef.current) return
        console.error('[Autosave] Error:', err)
        onStateChange('error')
      }
    },
    [onStateChange]
  )

  const scheduleSave = useCallback(
    (
      id: string,
      title: string,
      content: string,
      settings: DocumentSettings
    ) => {
      if (timerRef.current) clearTimeout(timerRef.current)
      timerRef.current = setTimeout(
        () => void save(id, title, content, settings),
        AUTOSAVE_DELAY
      )
    },
    [save]
  )

  return { scheduleSave }
}

const paneVariants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { duration: 0.2, ease: [0.22, 1, 0.36, 1] as const },
  },
  exit: { opacity: 0, transition: { duration: 0.15 } },
}

interface EditorShellProps {
  document: Document
  userId: string
  profileId: string
  onDocumentUpdate?: (doc: Partial<Document>) => void
}

function EditorShellInner({
  document: initialDoc,
  userId,
  profileId,
  onDocumentUpdate,
}: EditorShellProps) {
  const [title, setTitle] = useState(initialDoc.title)
  const [content, setContent] = useState(initialDoc.content)
  const [settings, setSettings] = useState<DocumentSettings>(initialDoc.settings)
  const [saveState, setSaveState] = useState<SaveState>('idle')
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [settingsOpen, setSettingsOpen] = useState(false)

  const deferredContent = useDeferredValue(content)
  const { scheduleSave } = useAutosave(setSaveState)
  const { sessionExpired } = useSessionGuard()

  const hasUnsavedContent = saveState === 'saving' || saveState === 'error'

  const { isFocused, containerProps } = useFocusMode({
    enabled: settings.focusMode && !sessionExpired,
    idleDelay: 1500,
  })

  // Обновляем состояние при смене документа
  useEffect(() => {
    setTitle(initialDoc.title)
    setContent(initialDoc.content)
    setSettings(initialDoc.settings)
    setSaveState('idle')
  }, [initialDoc.id])

  const handleContentChange = useCallback(
    (val: string) => {
      if (sessionExpired) return
      if (val.length > MAX_CONTENT_SIZE) return
      setContent(val)
      scheduleSave(initialDoc.id, title, val, settings)
    },
    [initialDoc.id, scheduleSave, sessionExpired, settings, title]
  )

  const handleTitleChange = useCallback(
    (val: string) => {
      if (sessionExpired) return
      const sanitized = sanitizeTitle(val)
      setTitle(sanitized)
      onDocumentUpdate?.({ title: sanitized })
      scheduleSave(initialDoc.id, sanitized, content, settings)
    },
    [content, initialDoc.id, onDocumentUpdate, scheduleSave, sessionExpired, settings]
  )

  const handleModeChange = useCallback(
    (mode: EditorMode) => {
      const next = { ...settings, editorMode: mode }
      setSettings(next)
      scheduleSave(initialDoc.id, title, content, next)
    },
    [content, initialDoc.id, scheduleSave, settings, title]
  )

  // ── Настройки применяются локально, сохраняются через API ──
  const handleSettingsChange = useCallback(
    (next: DocumentSettings) => {
      setSettings(next)
      // Сохраняем через наш API route (с авторизацией через cookie)
      scheduleSave(initialDoc.id, title, content, next)
    },
    [content, initialDoc.id, scheduleSave, title]
  )

  const handleToggleSidebar = useCallback(() => setSidebarOpen(p => !p), [])
  const handleOpenSettings = useCallback(() => setSettingsOpen(true), [])
  const handleCloseSettings = useCallback(() => setSettingsOpen(false), [])

  const editorMode = settings.editorMode
  const rootClassName = `${styles.root} ${isFocused ? styles.focusActive : ''}`.trim()

  return (
    <ThemeProvider theme={settings.theme} font={settings.font}>
      <div className={rootClassName} {...containerProps}>
        <div
          className={`${styles.focusVignette} ${isFocused ? styles.focusVignetteActive : ''}`}
          aria-hidden="true"
        />

        <div className={styles.toolbarTarget}>
          <Toolbar
            title={title}
            onTitleChange={handleTitleChange}
            editorMode={editorMode}
            onEditorModeChange={handleModeChange}
            saveState={saveState}
            sidebarOpen={sidebarOpen}
            onToggleSidebar={handleToggleSidebar}
            onOpenSettings={handleOpenSettings}
            content={content}
          />
        </div>

        <div className={styles.paneArea}>
          <AnimatePresence mode="wait">
            {editorMode === 'write' && (
              <motion.div
                key="write"
                className={styles.paneWrite}
                variants={paneVariants}
                initial="hidden"
                animate="visible"
                exit="exit"
              >
                <Editor
                  content={content}
                  onChange={handleContentChange}
                  disabled={sessionExpired}
                />
              </motion.div>
            )}

            {editorMode === 'preview' && (
              <motion.div
                key="preview"
                className={styles.panePreview}
                variants={paneVariants}
                initial="hidden"
                animate="visible"
                exit="exit"
              >
                <MarkdownPreview content={deferredContent} />
              </motion.div>
            )}

            {editorMode === 'split' && (
              <motion.div
                key="split"
                className={styles.splitContainer}
                variants={paneVariants}
                initial="hidden"
                animate="visible"
                exit="exit"
              >
                <div className={styles.paneSplitEditor}>
                  <Editor
                    content={content}
                    onChange={handleContentChange}
                    disabled={sessionExpired}
                  />
                </div>
                <div className={styles.paneSplitPreview}>
                  <MarkdownPreview content={deferredContent} />
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <SettingsPanel
          isOpen={settingsOpen}
          onClose={handleCloseSettings}
          documentId={initialDoc.id}
          userId={userId}
          profileId={profileId}
          currentSettings={settings}
          onSettingsChange={handleSettingsChange}
        />

        <AnimatePresence>
          {sessionExpired && (
            <SessionExpiredBanner hasUnsavedContent={hasUnsavedContent} />
          )}
        </AnimatePresence>
      </div>
    </ThemeProvider>
  )
}

export const EditorShell = memo(EditorShellInner)
EditorShell.displayName = 'EditorShell'