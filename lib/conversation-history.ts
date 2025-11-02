import { promises as fs } from 'fs';
import path from 'path';

const CONVERSATION_FILE = path.join(process.cwd(), 'conversations.json');

export interface ConversationMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: string;
}

/**
 * Load conversation history from file
 */
export async function loadConversationHistory(): Promise<ConversationMessage[]> {
  try {
    const data = await fs.readFile(CONVERSATION_FILE, 'utf-8');
    const history = JSON.parse(data);
    return Array.isArray(history) ? history : [];
  } catch (error: any) {
    // File doesn't exist or is invalid, return empty array
    if (error.code === 'ENOENT') {
      return [];
    }
    console.error('Error loading conversation history:', error);
    return [];
  }
}

/**
 * Save a new message to conversation history
 */
export async function saveMessage(role: 'user' | 'assistant', content: string): Promise<void> {
  try {
    const history = await loadConversationHistory();
    
    const newMessage: ConversationMessage = {
      role,
      content,
      timestamp: new Date().toISOString(),
    };
    
    history.push(newMessage);
    
    // Write to file (creates if doesn't exist)
    await fs.writeFile(CONVERSATION_FILE, JSON.stringify(history, null, 2), 'utf-8');
    
    // Also append to a human-readable text file
    const textFile = path.join(process.cwd(), 'conversations.txt');
    const textEntry = `[${newMessage.timestamp}] ${role.toUpperCase()}: ${content}\n\n`;
    await fs.appendFile(textFile, textEntry, 'utf-8');
  } catch (error) {
    console.error('Error saving conversation message:', error);
    // Don't throw - conversation should continue even if save fails
  }
}

/**
 * Clear conversation history
 */
export async function clearConversationHistory(): Promise<void> {
  try {
    await fs.unlink(CONVERSATION_FILE).catch(() => {
      // File doesn't exist, that's fine
    });
    
    const textFile = path.join(process.cwd(), 'conversations.txt');
    await fs.unlink(textFile).catch(() => {
      // File doesn't exist, that's fine
    });
  } catch (error) {
    console.error('Error clearing conversation history:', error);
  }
}

/**
 * Convert conversation history to AI SDK message format
 */
export function historyToMessages(history: ConversationMessage[]): Array<{ role: 'user' | 'assistant' | 'system'; content: string }> {
  return history.map(msg => ({
    role: msg.role,
    content: msg.content,
  }));
}

