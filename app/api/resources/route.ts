import { NextRequest, NextResponse } from 'next/server';
import { promises as fs } from 'fs';
import path from 'path';

const RESOURCES_FILE = path.join(process.cwd(), 'resources.txt');

interface ResourceEntry {
  timestamp: string;
  summary: string;
  url: string;
  formattedDate?: string;
}

/**
 * GET /api/resources - Fetch all resources from resources.txt
 */
export async function GET(req: NextRequest) {
  try {
    // Read resources.txt file
    const content = await fs.readFile(RESOURCES_FILE, 'utf-8').catch(() => '');
    
    if (!content.trim()) {
      return NextResponse.json({ resources: [] });
    }

    // Parse entries: format is [timestamp] summary - url
    const lines = content.split('\n');
    const resources: ResourceEntry[] = [];
    
    for (const line of lines) {
      if (!line.trim()) continue;
      
      // Match pattern: [timestamp] summary - url
      const match = line.match(/^\[([^\]]+)\]\s+(.+?)\s+-\s+(.+)$/);
      if (match) {
        const [, timestamp, summary, url] = match;
        
        // Format the date
        let formattedDate = '';
        try {
          const date = new Date(timestamp);
          formattedDate = date.toLocaleDateString('en-US', {
            year: 'numeric',
            month: 'short',
            day: 'numeric',
            hour: 'numeric',
            minute: '2-digit',
            hour12: true,
          });
        } catch (e) {
          formattedDate = timestamp;
        }
        
        resources.push({
          timestamp,
          summary: summary.trim(),
          url: url.trim(),
          formattedDate,
        });
      }
    }

    // Reverse to show newest first
    resources.reverse();

    return NextResponse.json({ resources });
  } catch (error) {
    console.error('Error reading resources:', error);
    return NextResponse.json(
      { error: 'Failed to read resources', resources: [] },
      { status: 500 }
    );
  }
}

