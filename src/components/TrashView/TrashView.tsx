'use client'

import { useState, useCallback, useTransition, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowLeft, RotateCcw, Trash2, Trash } from 'lucide-react'
import { createClient } from '@/lib/pocketbase/client'
import type { DocumentSummary } from '@/types/database'
import styles from './TrashView.module.css'

interface TrashViewProps {
  documents: DocumentSummary[]
  userEmail: string
  userId: string
}

function formatDate(dateStr: string): string {
  if (!dateStr) return ''
  const date = new Date(dateStr)
  if (isNaN(date.getTime())) return ''
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

interface DocCardProps {
  doc: DocumentSummary
  isPending: boolean
  onRestore: (id: string) => void
  onDelete: (id: string, title: string) => void
}

// Выносим карточку в отдельный компонент чтобы дата рендерилась только на клиенте
function DocCard({ doc, isPending, onRestore, onDelete }: DocCardProps) {
  const [dateStr, setDateStr] = useState('')

  // Форматируем дату только на клиенте — избегаем hydration mismatch
  useEffect(() => {
    setDateStr(formatDate(doc.updated_at))
  }, [doc.updated_at])

  return (
    <div className={styles.docCard}>
      <div className={styles.docInfo}>
        <p className={styles.docTitle}>
          {doc.title || 'Untitled Document'}
        </p>
        <p className={styles.docMeta}>
          {dateStr ? `Deleted · ${dateStr}` : 'Deleted'}
        </p>
      </div>
      <div className={styles.docActions}>
        <button
          type="button"
          className={`${styles.actionBtn} ${styles.restore}`}
          onClick={() => onRestore(doc.id)}
          disabled={isPending}
        >
          <RotateCcw size={13} strokeWidth={1.5} />
          Restore
        </button>
        <button
          type="button"
          className={`${styles.actionBtn} ${styles.delete}`}
          onClick={() => onDelete(doc.id, doc.title)}
          disabled={isPending}
        >
          <Trash2 size={13} strokeWidth={1.5} />
          Delete
        </button>
      </div>
    </div>
  )
}

export function TrashView({ documents: initialDocs }: TrashViewProps) {
  const [documents, setDocuments] = useState(initialDocs)
  const [isPending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const router = useRouter()

  const handleRestore = useCallback((id: string) => {
    startTransition(async () => {
      try {
        const pb = createClient()
        await pb.collection('documents').update(id, {
          is_deleted: false,
          deleted_at: '',
        })
        setDocuments(prev => prev.filter(d => d.id !== id))
        setError(null)
      } catch (err) {
        console.error('[Restore] Failed:', err)
        setError('Failed to restore document')
      }
    })
  }, [])

  const handleDelete = useCallback((id: string, title: string) => {
    if (!confirm(`Permanently delete "${title}"? This cannot be undone.`)) {
      return
    }

    startTransition(async () => {
      try {
        const pb = createClient()
        await pb.collection('documents').delete(id)
        setDocuments(prev => prev.filter(d => d.id !== id))
        setError(null)
      } catch (err) {
        console.error('[Delete] Failed:', err)
        setError('Failed to delete document')
      }
    })
  }, [])

  const handleEmptyTrash = useCallback(() => {
    if (documents.length === 0) return

    if (
      !confirm(
        `Permanently delete all ${documents.length} documents? This cannot be undone.`
      )
    ) {
      return
    }

    startTransition(async () => {
      try {
        const pb = createClient()
        await Promise.all(
          documents.map(doc => pb.collection('documents').delete(doc.id))
        )
        setDocuments([])
        setError(null)
      } catch (err) {
        console.error('[Empty trash] Failed:', err)
        setError('Failed to empty trash')
      }
    })
  }, [documents])

  return (
    <div className={styles.root}>
      <aside className={styles.sidebar}>
        <div className={styles.header}>
          <button
            type="button"
            className={styles.backBtn}
            onClick={() => router.push('/editor')}
          >
            <ArrowLeft size={14} strokeWidth={1.5} />
            Back to Editor
          </button>
        </div>
      </aside>

      <main className={styles.main}>
        <div className={styles.toolbar}>
          <h1 className={styles.toolbarTitle}>
            Trash ({documents.length})
          </h1>
          <button
            type="button"
            className={styles.emptyTrashBtn}
            onClick={handleEmptyTrash}
            disabled={isPending || documents.length === 0}
          >
            <Trash size={14} strokeWidth={1.5} />
            Empty Trash
          </button>
        </div>

        {error && (
          <div
            style={{
              padding: '8px 16px',
              background: 'rgba(220,38,38,0.08)',
              borderBottom: '1px solid rgba(220,38,38,0.2)',
              color: '#DC2626',
              fontSize: 13,
              fontFamily: 'var(--font-ui)',
            }}
          >
            {error}
          </div>
        )}

        <div className={styles.content}>
          {documents.length === 0 ? (
            <div className={styles.empty}>
              <Trash2
                size={48}
                strokeWidth={1}
                className={styles.emptyIcon}
              />
              <p className={styles.emptyTitle}>Trash is empty</p>
              <p className={styles.emptyHint}>
                Deleted documents will appear here.
              </p>
            </div>
          ) : (
            <div className={styles.list}>
              {documents.map(doc => (
                <DocCard
                  key={doc.id}
                  doc={doc}
                  isPending={isPending}
                  onRestore={handleRestore}
                  onDelete={handleDelete}
                />
              ))}
            </div>
          )}
        </div>
      </main>
    </div>
  )
}