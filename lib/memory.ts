import { promises as fs } from 'fs';
import path from 'path';
import { openai } from '@ai-sdk/openai';
import { generateText } from 'ai';

const MEMORY_FILE = path.join(process.cwd(), 'memory.txt');

/**
 * Load existing memory from file
 */
export async function loadMemory(): Promise<string> {
  try {
    const data = await fs.readFile(MEMORY_FILE, 'utf-8');
    return data.trim();
  } catch (error: any) {
    // File doesn't exist, return empty string
    if (error.code === 'ENOENT') {
      return '';
    }
    console.error('Error loading memory:', error);
    return '';
  }
}

/**
 * Extract novel information from conversation messages using OpenAI
 */
export async function extractNovelInformation(
  messages: Array<{ role: 'user' | 'assistant' | 'system'; content: any }>,
  existingMemory: string
): Promise<string | null> {
  try {
    // Format messages for analysis (last few messages that might contain new info)
    const recentMessages = messages.slice(-10).map(msg => {
      let content = '';
      
      if (typeof msg.content === 'string') {
        content = msg.content;
      } else if (Array.isArray(msg.content)) {
        // Handle array of content parts (text, image, etc.)
        content = msg.content
          .filter((part: any) => part.type === 'text')
          .map((part: any) => part.text || '')
          .join(' ');
      } else if (msg.content && typeof msg.content === 'object') {
        // Handle CoreMessage format which might have nested content
        if (Array.isArray((msg.content as any).parts)) {
          content = (msg.content as any).parts
            .filter((part: any) => part.type === 'text')
            .map((part: any) => part.text || '')
            .join(' ');
        } else if (typeof (msg.content as any).text === 'string') {
          content = (msg.content as any).text;
        }
      }
      
      return {
        role: msg.role,
        content: content.trim()
      };
    }).filter(msg => msg.content.length > 0);

    if (recentMessages.length === 0) {
      return null;
    }

    const conversationText = recentMessages
      .map(msg => `${msg.role.toUpperCase()}: ${msg.content}`)
      .join('\n\n');

    // Use OpenAI to extract novel, important information
    const systemPrompt = `You are a memory extraction system. Your job is to analyze conversation messages and extract ONLY novel, important, and factual information about the user that is not already in the existing memory.

EXISTING MEMORY:
${existingMemory || '(No existing memory)'}

CONVERSATION TO ANALYZE:
${conversationText}

INSTRUCTIONS:
1. Extract ONLY factual information about the user (name, preferences, important details, context)
2. Extract ONLY information that is NEW and NOT already in the existing memory
3. Focus on information that would be useful to remember for future conversations
4. Ignore temporary context, small talk, or information that's already in memory
5. Format your response as concise, factual bullet points
6. If there's NO new important information, respond with: "NO_NEW_INFO"

EXAMPLES OF WHAT TO EXTRACT:
- User's name, pronouns, location
- Preferences (favorite times, working hours, calendar patterns)
- Important recurring events or responsibilities
- Personal facts (occupation, hobbies, interests)
- Communication preferences (how they like to be addressed, tone)

EXAMPLES OF WHAT TO IGNORE:
- Generic responses like "okay", "thanks"
- Information already in memory
- Temporary context about specific one-time events
- Tool calls or system messages`;

    const { text } = await generateText({
      model: openai('gpt-4o'),
      system: systemPrompt,
      prompt: `Analyze the conversation and extract only novel, important information about the user that should be added to memory.`,
      maxTokens: 500,
    });

    const extractedInfo = text.trim();
    
    // Check if there's actually new info
    if (extractedInfo === 'NO_NEW_INFO' || extractedInfo.toLowerCase().includes('no new information')) {
      return null;
    }

    return extractedInfo;
  } catch (error) {
    console.error('Error extracting novel information:', error);
    return null;
  }
}

/**
 * Update memory with new information
 */
export async function updateMemory(newInfo: string, timezone?: string): Promise<void> {
  try {
    const existingMemory = await loadMemory();
    
    // Format timestamp in user's timezone if provided
    const timestamp = timezone 
      ? new Date().toLocaleString('en-US', {
          timeZone: timezone,
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: true,
        }) + ` (${timezone})`
      : new Date().toISOString();
    
    let updatedMemory = existingMemory;
    
    if (updatedMemory.trim().length > 0) {
      updatedMemory += '\n\n';
    }
    
    updatedMemory += `[${timestamp}]\n${newInfo}`;
    
    // Write updated memory to file
    await fs.writeFile(MEMORY_FILE, updatedMemory, 'utf-8');
    
    console.log('✅ Memory updated with new information');
  } catch (error) {
    console.error('Error updating memory:', error);
    throw error;
  }
}

/**
 * Clear all memory
 */
export async function clearMemory(): Promise<void> {
  try {
    await fs.unlink(MEMORY_FILE).catch(() => {
      // File doesn't exist, that's fine
    });
  } catch (error) {
    console.error('Error clearing memory:', error);
  }
}

/**
 * Get today's date in YYYY-MM-DD format
 */
function getTodayDateString(): string {
  const now = new Date();
  return now.toISOString().split('T')[0];
}

/**
 * Check if today's daily checkup exists
 */
export async function getTodaysCheckup(): Promise<{
  date: string;
  feeling: string;
  medication: boolean;
  severeSymptoms: boolean;
} | null> {
  try {
    const memory = await loadMemory();
    if (!memory) return null;
    
    const today = getTodayDateString();
    
    // Look for daily checkup section
    const checkupRegex = /DAILY CHECKUPS:\s*\n([\s\S]*?)(?=\n\n|\[|$)/;
    const match = memory.match(checkupRegex);
    
    if (!match) return null;
    
    // Parse checkups
    const checkupSection = match[1];
    const dateRegex = new RegExp(`\\[${today.replace(/[-]/g, '\\-')}\\]([\\s\\S]*?)(?=\\n\\[|$)`, 'm');
    const dateMatch = checkupSection.match(dateRegex);
    
    if (!dateMatch) return null;
    
    const checkupContent = dateMatch[1].trim();
    
    // Parse feeling, medication, and symptoms
    const feelingMatch = checkupContent.match(/Feeling:\s*(.+?)(?:\n|$)/i);
    const medicationMatch = checkupContent.match(/Medication:\s*(.+?)(?:\n|$)/i);
    const symptomsMatch = checkupContent.match(/Severe symptoms:\s*(.+?)(?:\n|$)/i);
    
    return {
      date: today,
      feeling: feelingMatch ? feelingMatch[1].trim() : '',
      medication: medicationMatch ? medicationMatch[1].trim().toLowerCase() !== 'no' && medicationMatch[1].trim().toLowerCase() !== 'false' : false,
      severeSymptoms: symptomsMatch ? symptomsMatch[1].trim().toLowerCase() !== 'no' && symptomsMatch[1].trim().toLowerCase() !== 'none' : false,
    };
  } catch (error) {
    console.error('Error getting today\'s checkup:', error);
    return null;
  }
}

/**
 * Save daily checkup for today
 */
export async function saveDailyCheckup(
  feeling: string,
  medicationTaken: boolean = false,
  severeSymptoms: string | null = null,
  timezone?: string
): Promise<void> {
  try {
    let memory = await loadMemory();
    const today = getTodayDateString();
    
    // Format timestamp in user's timezone if provided
    const timestamp = timezone 
      ? new Date().toLocaleString('en-US', {
          timeZone: timezone,
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: true,
        }) + ` (${timezone})`
      : new Date().toISOString();
    
    // Initialize checkup section if it doesn't exist
    if (!memory.includes('DAILY CHECKUPS:')) {
      if (memory.trim().length > 0) {
        memory += '\n\n';
      }
      memory += 'DAILY CHECKUPS:\n';
    }
    
    // Check if today's checkup already exists
    const todayRegex = new RegExp(`\\[${today.replace(/[-]/g, '\\-')}\\][\\s\\S]*?(?=\\n\\[|$)`, 'm');
    const todayMatch = memory.match(todayRegex);
    
    const checkupEntry = `[${today}]
Feeling: ${feeling}
Medication: ${medicationTaken ? 'Yes' : 'No'}
${severeSymptoms ? `Severe symptoms: ${severeSymptoms}` : 'Severe symptoms: No'}
[Saved: ${timestamp}]
`;
    
    if (todayMatch) {
      // Replace existing checkup for today
      memory = memory.replace(todayRegex, checkupEntry.trim());
    } else {
      // Add new checkup entry
      if (!memory.endsWith('\n') && memory.trim().length > 0) {
        memory += '\n';
      }
      
      // Find where to insert (after "DAILY CHECKUPS:" line)
      const checkupIndex = memory.indexOf('DAILY CHECKUPS:');
      if (checkupIndex !== -1) {
        const insertIndex = memory.indexOf('\n', checkupIndex) + 1;
        memory = memory.slice(0, insertIndex) + checkupEntry + memory.slice(insertIndex);
      } else {
        memory += checkupEntry;
      }
    }
    
    await fs.writeFile(MEMORY_FILE, memory, 'utf-8');
    console.log('✅ Daily checkup saved');
  } catch (error) {
    console.error('Error saving daily checkup:', error);
    throw error;
  }
}

/**
 * Check if user needs medication reminder (based on memory patterns)
 */
export async function getMedicationReminder(): Promise<string | null> {
  try {
    const memory = await loadMemory();
    if (!memory) return null;
    
    // Look for medication information in memory
    const medicationRegex = /(?:medication|meds|daily.*med|prescription).*?:\s*(.+?)(?:\n|\[|$)/i;
    const matches = memory.match(medicationRegex);
    
    if (matches && matches[1]) {
      return matches[1].trim();
    }
    
    return null;
  } catch (error) {
    console.error('Error getting medication reminder:', error);
    return null;
  }
}

