import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

export async function POST(req: Request) {
  const user = await getUserFromRequest(req);
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  const code = crypto.randomBytes(3).toString('hex').toUpperCase();

  const group = await prisma.groupOrder.create({
    data: {
      code,
      hostUserId: user.id,
      restaurantId: typeof body.restaurantId === 'string' ? body.restaurantId : null,
    },
  });

  return NextResponse.json({
    code: group.code,
    sharePath: `/group/${group.code}`,
  });
}
