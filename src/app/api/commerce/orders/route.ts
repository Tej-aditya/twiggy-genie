import { NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { CommerceError, listUserOrders, placeOrder, previewOrder } from '@/lib/commerce';

export async function GET(req: Request) {
  const user = await getUserFromRequest(req);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  return NextResponse.json({ orders: await listUserOrders(user) });
}

export async function POST(req: Request) {
  const user = await getUserFromRequest(req);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const body = await req.json();
    if (body.action === 'preview') {
      return NextResponse.json(await previewOrder(user));
    }
    const order = await placeOrder(user, {
      confirmationId: body.confirmationId,
      confirmHighValue: body.confirmHighValue,
    });
    return NextResponse.json(order, { status: 201 });
  } catch (err) {
    if (err instanceof CommerceError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
    }
    return NextResponse.json({ error: 'Failed to process order' }, { status: 500 });
  }
}
