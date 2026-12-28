import { NextResponse, type NextRequest } from 'next/server';

// Only a convenience redirect: the API checks the session on every request.
// A stale cookie gets through here and is bounced to /login by the dashboard layout.
export function middleware(req: NextRequest) {
  if (!req.cookies.has('wp_session')) {
    const url = new URL('/login', req.url);
    if (req.nextUrl.pathname !== '/') url.searchParams.set('next', req.nextUrl.pathname);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: [
    '/((?!login|register|forgot-password|reset-password|verify-email|invitations|unsubscribe|two-factor-reset|link-google|api|_next|favicon.ico|icon.svg).*)',
  ],
};
