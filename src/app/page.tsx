import { redirect } from 'next/navigation'
import { createClient } from '@/lib/pocketbase/server'

export default async function RootPage() {
  const pb = await createClient()
  
  if (pb.authStore.isValid) {
    redirect('/editor')
  } else {
    redirect('/auth/login')
  }
}