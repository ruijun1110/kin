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
    console.log("OAuth Session full details:", JSON.stringify(session, null, 2));
    
    // Log which service was authenticated
    if (session.connection) {
      const connectionName = session.connection.name || 'unknown';
      const connectionType = session.connection.type || 'unknown';
      console.log(`✅ Authenticated service: ${connectionName} (type: ${connectionType})`);
      
      // Determine service type
      const serviceName = connectionName.toLowerCase();
      if (serviceName.includes('slack')) {
        console.log("🔔 Slack OAuth authentication successful");
      } else if (serviceName.includes('calendar') || serviceName.includes('google')) {
        console.log("📅 Calendar OAuth authentication successful");
      }
    }
    
    // Also check deployment connection
    if (session.serverDeploymentId) {
      try {
        const deployment = await metorial.servers.deployments.get(session.serverDeploymentId);
        if (deployment.oauthConnection) {
          console.log(`🔗 Deployment ${session.serverDeploymentId} has OAuth connection: ${deployment.oauthConnection.name}`);
        }
      } catch (deploymentError) {
        console.warn("Could not fetch deployment details:", deploymentError);
      }
    }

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

