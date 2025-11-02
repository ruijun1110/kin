import { NextRequest, NextResponse } from 'next/server';
import { loadConversationHistory, clearConversationHistory, historyToMessages } from '@/lib/conversation-history';

/**
 * GET /api/conversation-history
 * Load conversation history
 */
export async function GET(req: NextRequest) {
  try {
    const history = await loadConversationHistory();
    const messages = historyToMessages(history);
    
    return NextResponse.json({ 
      history,
      messages,
    }, { status: 200 });
  } catch (error) {
    console.error('Error loading conversation history:', error);
    return NextResponse.json(
      { error: 'Failed to load conversation history' },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/conversation-history
 * Clear conversation history
 */
export async function DELETE(req: NextRequest) {
  try {
    await clearConversationHistory();
    return NextResponse.json({ message: 'Conversation history cleared' }, { status: 200 });
  } catch (error) {
    console.error('Error clearing conversation history:', error);
    return NextResponse.json(
      { error: 'Failed to clear conversation history' },
      { status: 500 }
    );
  }
}

