import { NextRequest, NextResponse } from "next/server";
import { getMetorial } from "@/lib/metorial";

/**
 * GET /api/oauth/metorial - Generate Metorial OAuth session URL
 * This creates a Metorial OAuth session and returns the URL to authorize
 */
export async function GET(req: NextRequest) {
  try {
    const metorial = getMetorial();
    const searchParams = req.nextUrl.searchParams;
    
    // Get serverDeploymentId from query params or env
    // Try to find a Google Calendar deployment if multiple are specified
    let serverDeploymentId = searchParams.get("serverDeploymentId");
    
    if (!serverDeploymentId) {
      const deploymentIds = process.env.METORIAL_SERVER_DEPLOYMENT_ID?.split(",").map(id => id.trim()) || [];
      console.log("Available deployment IDs:", deploymentIds);
      
      // Try each deployment to find one with OAuth configured
      // We'll test them sequentially to find one that works
      let foundDeployment = false;
      
      for (const deploymentId of deploymentIds) {
        try {
          const deployment = await metorial.servers.deployments.get(deploymentId);
          console.log(`Checking deployment ${deploymentId} (${deployment.name}): OAuth connection = ${deployment.oauthConnection ? 'configured' : 'null'}`);
          
          // If this deployment has an OAuth connection configured, use it
          if (deployment.oauthConnection) {
            serverDeploymentId = deploymentId;
            foundDeployment = true;
            console.log(`Found deployment with OAuth: ${deploymentId}`);
            break;
          }
        } catch (deploymentError: any) {
          console.warn(`Could not fetch deployment ${deploymentId}:`, deploymentError.message);
        }
      }
      
      // If none had OAuth configured, just use the first one (will likely fail)
      if (!foundDeployment && deploymentIds.length > 0) {
        serverDeploymentId = deploymentIds[0];
        console.log(`No deployment with OAuth found, using first one: ${serverDeploymentId}`);
      }
    }

    if (!serverDeploymentId) {
      return NextResponse.json(
        {
          error: "serverDeploymentId is required",
          message: "Either provide it as a query param or set METORIAL_SERVER_DEPLOYMENT_ID in your environment variables",
        },
        { status: 400 }
      );
    }

    const redirectUri = searchParams.get("redirectUri") || `${req.nextUrl.origin}/api/oauth/metorial/callback`;

    console.log("Creating Metorial OAuth session...");
    console.log("Server Deployment ID:", serverDeploymentId);
    console.log("Redirect URI:", redirectUri);

    // Create provider OAuth session using oauth.sessions.create
    const session = await metorial.oauth.sessions.create({
      serverDeploymentId,
      redirectUri,
    });

    console.log("Metorial OAuth session created:", session.id);
    console.log("Full session object:", JSON.stringify(session, null, 2));

    return NextResponse.json({
      success: true,
      session: {
        id: session.id,
        url: session.url,
        status: session.status,
        connection: session.connection,
      },
      message: "Visit the 'url' field to complete OAuth authentication",
    });
  } catch (error: any) {
    console.error("Metorial OAuth session creation error:", error);
    
    // Extract detailed error information from Metorial SDK error
    const errorDetails: any = {
      message: error.message || "Failed to create Metorial OAuth session",
    };
    
    if (error.response) {
      errorDetails.code = error.response.code;
      errorDetails.status = error.response.status;
      errorDetails.errors = error.response.errors;
      errorDetails.hint = error.response.hint;
    }
    
    // Log full error for debugging
    console.error("Full error details:", JSON.stringify(errorDetails, null, 2));
    
    return NextResponse.json(
      {
        error: errorDetails.message,
        ...errorDetails,
      },
      { status: errorDetails.status || 500 }
    );
  }
}

