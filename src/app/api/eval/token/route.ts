import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createEvalUser } from '@/lib/auth';

const evalTokenSchema = z.object({
  diet: z.enum(['veg', 'jain', 'eggetarian', 'nonveg']).optional().default('veg'),
  allergens: z.array(z.string()).optional().default([]),
  city: z.string().optional().default('Bengaluru'),
  budget: z.number().positive().optional().default(500),
});

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const parsed = evalTokenSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid eval profile payload', details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const { token, user } = await createEvalUser(parsed.data);
    return NextResponse.json({ token, user }, { status: 201 });
  } catch (err) {
    console.error('Eval token error:', err);
    return NextResponse.json({ error: 'Failed to create eval token' }, { status: 500 });
  }
}
