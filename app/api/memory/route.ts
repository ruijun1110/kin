import { NextRequest, NextResponse } from 'next/server';
import { loadMemory, clearMemory } from '@/lib/memory';

/**
 * GET /api/memory
 * Load current memory
 */
export async function GET(req: NextRequest) {
  try {
    const memory = await loadMemory();
    return NextResponse.json({ 
      memory,
    }, { status: 200 });
  } catch (error) {
    console.error('Error loading memory:', error);
    return NextResponse.json(
      { error: 'Failed to load memory' },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/memory
 * Clear all memory
 */
export async function DELETE(req: NextRequest) {
  try {
    await clearMemory();
    return NextResponse.json({ message: 'Memory cleared' }, { status: 200 });
  } catch (error) {
    console.error('Error clearing memory:', error);
    return NextResponse.json(
      { error: 'Failed to clear memory' },
      { status: 500 }
    );
  }
}

