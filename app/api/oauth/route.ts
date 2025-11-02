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


