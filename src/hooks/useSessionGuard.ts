import { useEffect, useState, useRef } from 'react'
import { createClient } from '@/lib/pocketbase/client'

interface UseSessionGuardReturn {
  sessionExpired: boolean
  sessionChecked: boolean
}

export function useSessionGuard(): UseSessionGuardReturn {
  const [sessionExpired, setSessionExpired] = useState(false)
  const [sessionChecked, setSessionChecked] = useState(false)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    const pb = createClient()

    // Проверяем через небольшую задержку — после initAuth
    const timer = setTimeout(() => {
      if (!mountedRef.current) return
      setSessionExpired(!pb.authStore.isValid)
      setSessionChecked(true)
    }, 100)

    const unsub = pb.authStore.onChange(() => {
      if (!mountedRef.current) return
      // Оборачиваем в setTimeout чтобы не вызывать setState во время рендера
      setTimeout(() => {
        if (!mountedRef.current) return
        setSessionExpired(!pb.authStore.isValid)
      }, 0)
    })

    return () => {
      mountedRef.current = false
      clearTimeout(timer)
      unsub()
    }
  }, [])

  return { sessionExpired, sessionChecked }
}