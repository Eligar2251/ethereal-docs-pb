import { NextResponse, type NextRequest } from 'next/server'

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl

  // Исключаем статику и API
  if (
    pathname.startsWith('/_next') ||
    pathname.startsWith('/api') ||
    pathname.startsWith('/auth') ||
    pathname === '/favicon.ico'
  ) {
    return NextResponse.next()
  }

  // Проверяем наличие cookie (быстро, без PocketBase)
  const authCookie = request.cookies.get('pb_auth')
  const hasToken = Boolean(authCookie?.value)

  // Защита /editor
  if (!hasToken && pathname.startsWith('/editor')) {
    const loginUrl = new URL('/auth/login', request.url)
    return NextResponse.redirect(loginUrl)
  }

  // Если авторизован и идёт на /auth/login — редиректим в редактор
  if (hasToken && pathname === '/auth/login') {
    const editorUrl = new URL('/editor', request.url)
    return NextResponse.redirect(editorUrl)
  }

  return NextResponse.next()
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
}