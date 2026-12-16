import { withAuth } from "next-auth/middleware";
import { NextResponse } from "next/server";

export default withAuth(
  function middleware() {
    return NextResponse.next();
  },
  {
    callbacks: {
      authorized: ({ token }) => !!token,
    },
    pages: {
      signIn: "/login",
    },
  }
);

export const config = {
  matcher: [
    "/dashboard/:path*",
    "/decisions/:path*",
    "/risks/:path*",
    "/automation/:path*",
    "/inbox/:path*",
    "/review/:path*",
    "/team/:path*",
    "/projects/:path*",
    "/tasks/:path*",
    "/activity/:path*",
    "/meetings/:path*",
    "/comms/:path*",
    "/calendar/:path*",
    "/contacts/:path*",
    "/documents/:path*",
    "/docs/:path*",
    "/boards/:path*",
    "/bots/:path*",
    "/study/:path*",
    "/strategy/:path*",
    "/settings/:path*",
    "/biz-dev/:path*",
    "/brand/:path*",
    "/onboarding/:path*",
    "/admin/:path*",
  ],
};