import { NextRequest, NextResponse } from "next/server";
import { getMetorial } from "@/lib/metorial";

/**
 * GET /api/oauth/metorial/callback - Handle Metorial OAuth callback
 * Query params: oauth_session_id, session_id, state, code, error
 */
export async function GET(req: NextRequest) {
  try {
    const searchParams = req.nextUrl.searchParams;
    console.log("Metorial OAuth callback query params:", Object.fromEntries(searchParams.entries()));
    
    const sessionId = searchParams.get("oauth_session_id") || searchParams.get("session_id") || searchParams.get("state") || searchParams.get("sessionId");
    const code = searchParams.get("code");
    const error = searchParams.get("error");

    if (error) {
      const redirectUrl = new URL("/oauth/success", req.nextUrl.origin);
      redirectUrl.searchParams.set("success", "false");
      redirectUrl.searchParams.set("error", error);
      redirectUrl.searchParams.set(
        "message",
        searchParams.get("error_description") || "Metorial OAuth authentication failed"
      );
      return NextResponse.redirect(redirectUrl.toString());
    }

    if (!sessionId) {
      const redirectUrl = new URL("/oauth/success", req.nextUrl.origin);
      redirectUrl.searchParams.set("success", "false");
      redirectUrl.searchParams.set("error", "missing_session");
      redirectUrl.searchParams.set("message", "Session ID is missing from callback");
      return NextResponse.redirect(redirectUrl.toString());
    }

    console.log("Metorial OAuth callback received:");
    console.log("Session ID:", sessionId);
    console.log("Code:", code ? "present" : "missing");

    // Get the provider OAuth session to check its status
    const metorial = getMetorial();
    const session = await metorial.oauth.sessions.get(sessionId);

    console.log("OAuth Session status:", session.status);

    // Redirect to success page with session info
    const redirectUrl = new URL("/oauth/success", req.nextUrl.origin);
    redirectUrl.searchParams.set("sessionId", sessionId);
    redirectUrl.searchParams.set("status", session.status);
    redirectUrl.searchParams.set("success", session.status === "completed" ? "true" : "false");

    // Store Metorial session ID in a cookie for use in chat
    const response = NextResponse.redirect(redirectUrl.toString());
    response.cookies.set("metorial_session_id", sessionId, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 60 * 60 * 24, // 24 hours
    });

    return response;
  } catch (error: any) {
    console.error("Metorial OAuth callback error:", error);
    const redirectUrl = new URL("/oauth/success", req.nextUrl.origin);
    redirectUrl.searchParams.set("success", "false");
    redirectUrl.searchParams.set("error", error.code || "unknown_error");
    redirectUrl.searchParams.set(
      "message",
      error.message || "Failed to process Metorial OAuth callback"
    );
    return NextResponse.redirect(redirectUrl.toString());
  }
}

