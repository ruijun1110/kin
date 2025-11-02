import { NextRequest, NextResponse } from "next/server";
import { getMetorial } from "@/lib/metorial";

/**
 * GET /api/oauth - List all OAuth sessions
 */
export async function GET(req: NextRequest) {
  try {
    const metorial = getMetorial();
    const searchParams = req.nextUrl.searchParams;
    
    const limit = searchParams.get("limit");
    const after = searchParams.get("after");
    const before = searchParams.get("before");
    const cursor = searchParams.get("cursor");
    const order = searchParams.get("order");

    const result = await metorial.oauth.sessions.list({
      ...(limit && { limit: parseInt(limit) }),
      ...(after && { after }),
      ...(before && { before }),
      ...(cursor && { cursor }),
      ...(order && { order: order as any }),
    });

    return NextResponse.json({
      items: result.items,
      object: result.object,
    });
  } catch (error: any) {
    console.error("OAuth list error:", error);
    return NextResponse.json(
      {
        error: error.message || "Failed to list OAuth sessions",
      },
      { status: 500 }
    );
  }
}

/**
 * POST /api/oauth - Create a new OAuth session
 * Body: { serverDeploymentId?: string, connectionId?: string, redirectUri?: string, metadata?: string }
 */
export async function POST(req: NextRequest) {
  try {
    const metorial = getMetorial();
    const body = await req.json();
    
    const { serverDeploymentId, connectionId, redirectUri, metadata } = body;

    if (!serverDeploymentId && !connectionId) {
      return NextResponse.json(
        {
          error: "Either serverDeploymentId or connectionId is required",
        },
        { status: 400 }
      );
    }

    const session = await metorial.oauth.sessions.create({
      ...(serverDeploymentId && { serverDeploymentId }),
      ...(connectionId && { connectionId }),
      ...(redirectUri && { redirectUri }),
      ...(metadata && { metadata }),
    });

    return NextResponse.json(session);
  } catch (error: any) {
    console.error("OAuth session creation error:", error);
    return NextResponse.json(
      {
        error: error.message || "Failed to create OAuth session",
      },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/oauth - Delete all OAuth sessions
 * Query params: ?confirm=true (required for safety)
 */
export async function DELETE(req: NextRequest) {
  try {
    const searchParams = req.nextUrl.searchParams;
    const confirm = searchParams.get("confirm");

    if (confirm !== "true") {
      return NextResponse.json(
        {
          error: "Confirmation required. Add ?confirm=true to the URL",
          message: "To delete all OAuth sessions, use: DELETE /api/oauth?confirm=true",
        },
        { status: 400 }
      );
    }

    const metorial = getMetorial();
    
    // First, get all sessions (handle pagination)
    const allSessions: any[] = [];
    let cursor: string | undefined = undefined;
    let hasMore = true;

    console.log("Fetching all OAuth sessions...");
    
    while (hasMore) {
      const result = await metorial.oauth.sessions.list({
        ...(cursor && { cursor }),
        limit: 100, // Get in batches
      });

      if (result.items && result.items.length > 0) {
        allSessions.push(...result.items);
      }

      // Check if there are more pages
      cursor = result.cursor;
      hasMore = !!cursor && result.items.length > 0;
    }

    console.log(`Found ${allSessions.length} OAuth sessions to delete`);

    // Delete all sessions
    const deleted: string[] = [];
    const failed: Array<{ id: string; error: string }> = [];

    for (const session of allSessions) {
      try {
        await metorial.oauth.sessions.delete(session.id);
        deleted.push(session.id);
        console.log(`Deleted session: ${session.id}`);
      } catch (error: any) {
        const errorMessage = error.message || "Unknown error";
        failed.push({ id: session.id, error: errorMessage });
        console.error(`Failed to delete session ${session.id}:`, errorMessage);
      }
    }

    return NextResponse.json({
      success: true,
      message: `Deleted ${deleted.length} of ${allSessions.length} sessions`,
      deleted: deleted.length,
      total: allSessions.length,
      failed: failed.length,
      deletedSessionIds: deleted,
      ...(failed.length > 0 && { failedSessions: failed }),
    });
  } catch (error: any) {
    console.error("Delete all OAuth sessions error:", error);
    return NextResponse.json(
      {
        error: error.message || "Failed to delete OAuth sessions",
      },
      { status: 500 }
    );
  }
}


