import { NextRequest, NextResponse } from 'next/server';
import { getMetorial } from '@/lib/metorial';

/**
 * GET /api/oauth/status - Check OAuth authentication status for services
 * Checks all active OAuth sessions to determine which services are authenticated
 */
export async function GET(req: NextRequest) {
  try {
    const { cookies } = await import("next/headers");
    const cookieStore = await cookies();
    const metorialSessionId = cookieStore.get("metorial_session_id")?.value;

    const status: { [key: string]: boolean } = {
      calendar: false,
      slack: false,
    };

    const metorial = getMetorial();
    
    // Check all active OAuth sessions, not just the one in the cookie
    try {
      // List all OAuth sessions to find active ones
      const sessionsList = await metorial.oauth.sessions.list({
        limit: 100, // Get up to 100 sessions
      });
      
      console.log(`📋 Found ${sessionsList.items?.length || 0} OAuth session(s)`);
      
      // Check each active session to see which services are authenticated
      const activeSessions = (sessionsList.items || []).filter((s: any) => 
        s.status === 'active' || s.status === 'completed'
      );
      
      console.log(`✅ Found ${activeSessions.length} active/completed session(s)`);
      
      for (const session of activeSessions) {
        try {
          // Get full session details
          const fullSession = await metorial.oauth.sessions.get(session.id);
          
          // Check the session's connection
          if (fullSession.connection) {
            const connectionName = fullSession.connection.name?.toLowerCase() || '';
            const connectionType = fullSession.connection.type?.toLowerCase() || '';
            
            console.log(`   Session ${fullSession.id}: connection=${connectionName}, type=${connectionType}`);
            
            // Check for calendar/Google
            if (connectionName.includes('calendar') || 
                connectionName.includes('google') ||
                connectionType.includes('calendar') ||
                connectionType.includes('google')) {
              status.calendar = true;
              console.log(`   ✅ Calendar authenticated via session ${fullSession.id}`);
            }
            
            // Check for Slack
            if (connectionName.includes('slack') || 
                connectionType.includes('slack')) {
              status.slack = true;
              console.log(`   ✅ Slack authenticated via session ${fullSession.id}`);
            }
          }
          
          // Also check the deployment's OAuth connection
          if (fullSession.serverDeploymentId) {
            try {
              const deployment = await metorial.servers.deployments.get(fullSession.serverDeploymentId);
              
              if (deployment.oauthConnection) {
                const connectionName = deployment.oauthConnection.name?.toLowerCase() || '';
                const connectionId = deployment.oauthConnection.id || '';
                
                console.log(`   Deployment ${fullSession.serverDeploymentId}: connection=${connectionName}, id=${connectionId}`);
                
                // Check for calendar/Google
                if (connectionName.includes('calendar') || connectionName.includes('google')) {
                  status.calendar = true;
                  console.log(`   ✅ Calendar authenticated via deployment ${fullSession.serverDeploymentId}`);
                }
                
                // Check for Slack
                if (connectionName.includes('slack')) {
                  status.slack = true;
                  console.log(`   ✅ Slack authenticated via deployment ${fullSession.serverDeploymentId}`);
                }
              }
            } catch (deploymentError) {
              console.warn(`   Could not fetch deployment ${fullSession.serverDeploymentId}:`, deploymentError);
            }
          }
        } catch (sessionError) {
          console.warn(`   Error checking session ${session.id}:`, sessionError);
        }
      }
      
      // If no active sessions found, check deployments to see what's available
      if (activeSessions.length === 0) {
        console.log('   No active sessions found, checking deployments...');
        const deploymentIds = process.env.METORIAL_SERVER_DEPLOYMENT_ID?.split(",").map(id => id.trim()) || [];
        
        for (const deploymentId of deploymentIds) {
          try {
            const deployment = await metorial.servers.deployments.get(deploymentId);
            
            if (deployment.oauthConnection) {
              const connectionName = deployment.oauthConnection.name?.toLowerCase() || '';
              console.log(`   Deployment ${deploymentId}: has OAuth connection "${connectionName}"`);
              
              // Note: This only checks if OAuth is configured, not if it's authenticated
              // We can't determine authentication status without an active session
            }
          } catch (deploymentError) {
            console.warn(`   Could not fetch deployment ${deploymentId}:`, deploymentError);
          }
        }
      }
      
    } catch (error) {
      console.error('Error listing/checking OAuth sessions:', error);
      
      // Fallback: Check the cookie session if listing fails
      if (metorialSessionId) {
        try {
          const session = await metorial.oauth.sessions.get(metorialSessionId);
          
          if (session && (session.status === 'active' || session.status === 'completed')) {
            if (session.connection) {
              const connectionName = session.connection.name?.toLowerCase() || '';
              
              if (connectionName.includes('calendar') || connectionName.includes('google')) {
                status.calendar = true;
              }
              if (connectionName.includes('slack')) {
                status.slack = true;
              }
            }
          }
        } catch (fallbackError) {
          console.error('Error checking cookie session:', fallbackError);
        }
      }
    }
    
    console.log(`📊 Final authentication status:`, status);

    return NextResponse.json({ services: status });
  } catch (error: any) {
    console.error('OAuth status check error:', error);
    return NextResponse.json(
      { 
        error: error.message || 'Failed to check OAuth status',
        services: { calendar: false, slack: false }
      },
      { status: 500 }
    );
  }
}

