'use server'

import { redirect } from 'next/navigation'
import { cookies } from 'next/headers'
import PocketBase, { ClientResponseError } from 'pocketbase'

const PB_URL = process.env.NEXT_PUBLIC_POCKETBASE_URL!

type SignInResult = { error: string }
type SignUpResult = { error: string } | { success: string }

async function saveAuthCookie(pb: PocketBase): Promise<boolean> {
  try {
    // exportToCookie возвращает строку вида:
    // "pb_auth=ENCODED_JSON; Path=/; ..."
    const fullCookie = pb.authStore.exportToCookie({
      httpOnly: false,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'Lax',
      path: '/',
    })

    // Извлекаем только значение: ENCODED_JSON
    const valuePart = fullCookie.split(';')[0] // "pb_auth=ENCODED_JSON"
    const value = valuePart.substring('pb_auth='.length)

    if (!value) {
      console.error('[saveAuthCookie] Empty value extracted')
      return false
    }

    const cookieStore = await cookies()
    cookieStore.set('pb_auth', value, {
      path: '/',
      httpOnly: false,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 60 * 60 * 24 * 30,
    })

    console.log('[saveAuthCookie] OK, value length:', value.length)
    return true
  } catch (e) {
    console.error('[saveAuthCookie] Error:', e)
    return false
  }
}

export async function signIn(formData: FormData): Promise<SignInResult> {
  const email = formData.get('email')?.toString()?.trim()
  const password = formData.get('password')?.toString()

  if (!email || !password) {
    return { error: 'Email and password required' }
  }

  const pb = new PocketBase(PB_URL)
  pb.autoCancellation(false)

  try {
    await pb.collection('users').authWithPassword(email, password)

    if (!pb.authStore.isValid || !pb.authStore.token) {
      return { error: 'Authentication failed — no token received' }
    }

    const saved = await saveAuthCookie(pb)
    if (!saved) {
      return { error: 'Failed to save session' }
    }

    console.log('[signIn] OK, userId:', pb.authStore.record?.id)
  } catch (err) {
    if (err instanceof ClientResponseError) {
      console.error('[signIn] PB error:', err.status, err.message)
      if (err.status === 403) {
        return { error: 'Account not verified. Please check your email.' }
      }
    }
    return { error: 'Invalid email or password' }
  }

  redirect('/editor')
}

export async function signUp(formData: FormData): Promise<SignUpResult> {
  const email = formData.get('email')?.toString()?.trim()
  const password = formData.get('password')?.toString()
  const displayName = formData.get('displayName')?.toString()?.trim()

  if (!email || !password || !displayName) {
    return { error: 'All fields required' }
  }

  if (password.length < 8) {
    return { error: 'Password must be at least 8 characters' }
  }

  const pb = new PocketBase(PB_URL)
  pb.autoCancellation(false)

  // Шаг 1: Создаём пользователя
  try {
    await pb.collection('users').create({
      email,
      password,
      passwordConfirm: password,
      name: displayName,
    })
    console.log('[signUp] User created')
  } catch (err) {
    if (err instanceof ClientResponseError) {
      console.error('[signUp] User create error:', err.status, err.message, JSON.stringify(err.data))

      if (err.data?.data) {
        const fields = err.data.data as Record<string, { message?: string }>
        if (fields.email?.message) {
          return { error: 'This email is already registered.' }
        }
      }
      if (err.status === 400) {
        return { error: 'This email is already registered or data is invalid.' }
      }
    }
    return { error: 'Failed to create account. Please try again.' }
  }

  // Шаг 2: Логинимся
  let userId = ''
  try {
    const authData = await pb.collection('users').authWithPassword(email, password)
    userId = authData.record.id
    console.log('[signUp] Auto-login OK, userId:', userId)
  } catch (err) {
    console.error('[signUp] Auto-login failed:', err)
    return { success: 'Account created! Please sign in.' }
  }

  // Шаг 3: Создаём профиль
  try {
    await pb.collection('profiles').create({
      user: userId,
      display_name: displayName,
      theme: 'light',
      font: 'serif',
      editor_mode: 'split',
    })
    console.log('[signUp] Profile created for userId:', userId)
  } catch (err) {
    console.error('[signUp] Profile create error:', err)
  }

  return { success: 'Account created! You can now sign in.' }
}

export async function signOut(): Promise<void> {
  const cookieStore = await cookies()
  cookieStore.delete('pb_auth')
  redirect('/auth/login')
}