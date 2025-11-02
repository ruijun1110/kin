import { NextRequest, NextResponse } from "next/server";
import { getMetorial } from "@/lib/metorial";

/**
 * GET /api/oauth/[sessionId] - Get a specific OAuth session
 */
export async function GET(
  req: NextRequest,
  { params }: { params: { sessionId: string } }
) {
  try {
    const metorial = getMetorial();
    const { sessionId } = params;

    if (!sessionId) {
      return NextResponse.json(
        {
          error: "Session ID is required",
        },
        { status: 400 }
      );
    }

    const session = await metorial.oauth.sessions.get(sessionId);

    return NextResponse.json(session);
  } catch (error: any) {
    console.error("OAuth session get error:", error);
    return NextResponse.json(
      {
        error: error.message || "Failed to get OAuth session",
      },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/oauth/[sessionId] - Delete an OAuth session
 */
export async function DELETE(
  req: NextRequest,
  { params }: { params: { sessionId: string } }
) {
  try {
    const metorial = getMetorial();
    const { sessionId } = params;

    if (!sessionId) {
      return NextResponse.json(
        {
          error: "Session ID is required",
        },
        { status: 400 }
      );
    }

    const result = await metorial.oauth.sessions.delete(sessionId);

    return NextResponse.json(result);
  } catch (error: any) {
    console.error("OAuth session delete error:", error);
    return NextResponse.json(
      {
        error: error.message || "Failed to delete OAuth session",
      },
      { status: 500 }
    );
  }
}


