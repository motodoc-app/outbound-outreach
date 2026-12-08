import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

/**
 * Password gate for a hosted copy. Set APP_PASSWORD (and optionally APP_USER, default "admin")
 * and the browser asks for them before showing anything. Unset = open (local use).
 * /api/cron keeps its own CRON_SECRET check.
 */
export function proxy(req: NextRequest) {
  const password = process.env.APP_PASSWORD;
  if (!password) return NextResponse.next();
  const user = process.env.APP_USER || "admin";
  const header = req.headers.get("authorization") ?? "";
  if (header.startsWith("Basic ")) {
    try {
      const [u, ...rest] = atob(header.slice(6)).split(":");
      if (u === user && rest.join(":") === password) return NextResponse.next();
    } catch {
      /* fall through */
    }
  }
  return new NextResponse("Sign in required", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="Outbound", charset="UTF-8"' },
  });
}

export const config = {
  matcher: ["/((?!api/cron|_next/static|_next/image|favicon.ico).*)"],
};
