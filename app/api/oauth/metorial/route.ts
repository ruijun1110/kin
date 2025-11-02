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
    // Get service type (calendar or slack) from query params
    // Get connectionId from query params or env (for direct connection-based OAuth)
    const serviceType = searchParams.get("service")?.toLowerCase();
    const forceLogin = searchParams.get("force_login") === "true";
    let serverDeploymentId = searchParams.get("serverDeploymentId");
    let connectionId: string | undefined = searchParams.get("connectionId") || undefined;
    
    // Note: We'll clear the cookie in the response instead of here
    
    // Check for connectionId in environment variables (service-specific)
    if (!connectionId) {
      if (serviceType === 'slack') {
        connectionId = process.env.METORIAL_SLACK_CONNECTION_ID || undefined;
      } else if (serviceType === 'calendar') {
        connectionId = process.env.METORIAL_CALENDAR_CONNECTION_ID || undefined;
      }
    }
    
    // If connectionId is provided, use it directly (preferred method)
    if (connectionId) {
      // For Slack, delete any existing Slack OAuth sessions to force fresh login
      if (serviceType === 'slack') {
        try {
          const existingSessions = await metorial.oauth.sessions.list({
            limit: 50,
          });
          
          for (const existingSession of existingSessions.items || []) {
            try {
              const fullSession = await metorial.oauth.sessions.get(existingSession.id);
              
              if (fullSession.connection && fullSession.connection.id === connectionId) {
                // Delete this Slack session to force fresh authentication
                try {
                  await metorial.oauth.sessions.delete(existingSession.id);
                  console.log(`🗑️ Deleted existing Slack OAuth session: ${existingSession.id} to force fresh login`);
                } catch (deleteError) {
                  console.warn(`⚠️ Could not delete Slack session ${existingSession.id}:`, deleteError);
                }
              }
            } catch (sessionError) {
              // Continue silently
            }
          }
        } catch (listError) {
          // Continue silently - we'll still create a new session
        }
      }
      
      const redirectUri = searchParams.get("redirectUri") || `${req.nextUrl.origin}/api/oauth/metorial/callback`;
      
      try {
        const session = await metorial.oauth.sessions.create({
          connectionId,
          redirectUri,
        });
        
        // For Slack, modify the OAuth URL to force fresh login
        let oauthUrl = session.url;
        if (serviceType === 'slack' && oauthUrl) {
          try {
            const url = new URL(oauthUrl);
            // Add team= parameter to force Slack workspace selection (prevents auto-login to previous workspace)
            url.searchParams.set('team', '');
            // Also try adding state parameter to ensure fresh flow
            const timestamp = Date.now();
            url.searchParams.set('state', `slack_${timestamp}`);
            oauthUrl = url.toString();
            console.log(`🔒 Modified Slack OAuth URL to force workspace selection`);
          } catch (urlError) {
            console.warn('⚠️ Could not modify OAuth URL:', urlError);
            // Continue with original URL if modification fails
          }
        }
        
        const response = NextResponse.json({
          success: true,
          session: {
            id: session.id,
            url: oauthUrl,
            status: session.status,
            connection: session.connection,
          },
          message: "Visit the 'url' field to complete OAuth authentication",
        });
        
        // For Slack with force_login, clear the cookie in the response
        if (serviceType === 'slack' && forceLogin) {
          response.cookies.delete("metorial_session_id");
        }
        
        return response;
      } catch (error: any) {
        console.error("Metorial OAuth session creation error:", error);
        return NextResponse.json(
          {
            error: error.message || "Failed to create Metorial OAuth session",
          },
          { status: error.response?.status || 500 }
        );
      }
    }
    
    if (!serverDeploymentId && !connectionId) {
      const deploymentIds = process.env.METORIAL_SERVER_DEPLOYMENT_ID?.split(",").map(id => id.trim()) || [];
      
      // For Slack, always delete existing sessions to force fresh login
      // For Calendar, we can reuse existing sessions
      let foundDeployment = false;
      
      if (serviceType === 'slack' && !connectionId) {
        try {
          const existingSessions = await metorial.oauth.sessions.list({
            limit: 50,
          });
          
          const slackSessions = (existingSessions.items || []).filter((s: any) => {
            // We'll check after getting full session details
            return s.status === 'active' || s.status === 'completed' || s.status === 'opened';
          });
          
          // Delete existing Slack sessions to force fresh login
          for (const existingSession of slackSessions) {
            try {
              const fullSession = await metorial.oauth.sessions.get(existingSession.id);
              
              if (fullSession.connection) {
                const connectionName = fullSession.connection.name?.toLowerCase() || '';
                const connectionType = fullSession.connection.type?.toLowerCase() || '';
                
                // Check if this is a Slack session
                if ((connectionName.includes('slack') || connectionType.includes('slack')) && fullSession.connection.id) {
                  // Delete this Slack session to force fresh authentication
                  try {
                    await metorial.oauth.sessions.delete(existingSession.id);
                    console.log(`🗑️ Deleted existing Slack OAuth session: ${existingSession.id} to force fresh login`);
                  } catch (deleteError) {
                    console.warn(`⚠️ Could not delete Slack session ${existingSession.id}:`, deleteError);
                  }
                  // Use the connectionId from this session but delete it to force re-auth
                  if (!connectionId) {
                    connectionId = fullSession.connection.id;
                    foundDeployment = true;
                  }
                }
              }
            } catch (sessionError) {
              // Continue silently
            }
          }
        } catch (listError) {
          // Continue silently
        }
      } else if (serviceType === 'calendar' && !connectionId) {
        // For Calendar, we can reuse existing sessions (optional)
        try {
          const existingSessions = await metorial.oauth.sessions.list({
            limit: 50,
          });
          
          const activeSessions = (existingSessions.items || []).filter((s: any) => 
            s.status === 'active' || s.status === 'completed'
          );
          
          for (const existingSession of activeSessions) {
            try {
              const fullSession = await metorial.oauth.sessions.get(existingSession.id);
              
              if (fullSession.connection) {
                const connectionName = fullSession.connection.name?.toLowerCase() || '';
                const connectionType = fullSession.connection.type?.toLowerCase() || '';
                
                // Check if this is a Calendar session
                if ((connectionName.includes('calendar') || connectionName.includes('google') || 
                     connectionType.includes('calendar') || connectionType.includes('google')) && 
                    fullSession.connection.id) {
                  connectionId = fullSession.connection.id;
                  foundDeployment = true;
                  break;
                }
              }
            } catch (sessionError) {
              // Continue silently
            }
          }
        } catch (listError) {
          // Continue silently
        }
      }
      
      // If we still don't have a connectionId, try each deployment to find one with the right OAuth connection
      if (!connectionId && !foundDeployment) {
        for (const deploymentId of deploymentIds) {
        try {
          const deployment = await metorial.servers.deployments.get(deploymentId);
          const connectionName = deployment.oauthConnection?.name?.toLowerCase() || '';
          const connectionType = deployment.oauthConnection?.type?.toLowerCase() || '';
          const deploymentConnectionId = deployment.oauthConnection?.id || '';
          
          if (deployment.oauthConnection) {
            // If service type is specified, match it
            if (serviceType === 'slack') {
              // Look for Slack connection - check connection name and type
              const isSlackConnection = 
                connectionName.includes('slack') || 
                connectionType.includes('slack');
              
              if (isSlackConnection) {
                // Prefer using connectionId directly for Slack
                if (deploymentConnectionId) {
                  connectionId = deploymentConnectionId;
                  foundDeployment = true;
                  break;
                } else {
                  serverDeploymentId = deploymentId;
                  foundDeployment = true;
                  break;
                }
              }
            } else if (serviceType === 'calendar') {
              // Look for Calendar/Google connection
              if (connectionName.includes('calendar') || 
                  connectionName.includes('google') ||
                  connectionType.includes('calendar') ||
                  connectionType.includes('google')) {
                serverDeploymentId = deploymentId;
                foundDeployment = true;
                break;
              }
            } else {
              // Auto-detect: prefer Calendar first, then Slack
              if (connectionName.includes('calendar') || 
                  connectionName.includes('google') ||
                  connectionType.includes('calendar') ||
                  connectionType.includes('google')) {
                serverDeploymentId = deploymentId;
                foundDeployment = true;
                break;
              }
            }
          }
        } catch (deploymentError: any) {
          console.warn(`⚠️  Could not fetch deployment ${deploymentId}`);
        }
      }
      }
      
      // If service type was specified but not found, return helpful error
      if (!connectionId && !serverDeploymentId && serviceType) {
        return NextResponse.json(
          {
            error: `No deployment found with ${serviceType} OAuth connection`,
            message: `Could not find a Metorial deployment configured for ${serviceType}. Please ensure you have a deployment with ${serviceType} OAuth configured, or provide a connectionId via METORIAL_${serviceType.toUpperCase()}_CONNECTION_ID environment variable.`,
            serviceType,
            availableDeployments: deploymentIds,
          },
          { status: 404 }
        );
      }
    }

    // If we have connectionId, we don't need serverDeploymentId
    if (!serverDeploymentId && !connectionId) {
      return NextResponse.json(
        {
          error: "serverDeploymentId or connectionId is required",
          message: "Either provide it as a query param or set METORIAL_SERVER_DEPLOYMENT_ID in your environment variables, or provide a connectionId via METORIAL_SLACK_CONNECTION_ID for Slack",
        },
        { status: 400 }
      );
    }

    const redirectUri = searchParams.get("redirectUri") || `${req.nextUrl.origin}/api/oauth/metorial/callback`;

    // Create provider OAuth session using oauth.sessions.create
    // Prefer connectionId if available, otherwise use serverDeploymentId
    const session = await metorial.oauth.sessions.create({
      ...(connectionId ? { connectionId } : { serverDeploymentId }),
      redirectUri,
    });

    // For Slack, modify the OAuth URL to force fresh login
    let oauthUrl = session.url;
    if (serviceType === 'slack' && oauthUrl) {
      try {
        const url = new URL(oauthUrl);
        // Add team= parameter to force Slack workspace selection (prevents auto-login to previous workspace)
        url.searchParams.set('team', '');
        // Also try adding state parameter to ensure fresh flow
        const timestamp = Date.now();
        url.searchParams.set('state', `slack_${timestamp}`);
        oauthUrl = url.toString();
        console.log(`🔒 Modified Slack OAuth URL to force workspace selection`);
      } catch (urlError) {
        console.warn('⚠️ Could not modify OAuth URL:', urlError);
        // Continue with original URL if modification fails
      }
    }

    const response = NextResponse.json({
      success: true,
      session: {
        id: session.id,
        url: oauthUrl,
        status: session.status,
        connection: session.connection,
      },
      message: "Visit the 'url' field to complete OAuth authentication",
    });
    
    // For Slack with force_login, clear the cookie in the response
    if (serviceType === 'slack' && forceLogin) {
      response.cookies.delete("metorial_session_id");
    }
    
    return response;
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

