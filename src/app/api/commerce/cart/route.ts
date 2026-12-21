import { NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { CommerceError, addToCart, clearCart, updateCartItemQuantity, viewCart } from '@/lib/commerce';

export async function GET(req: Request) {
  const user = await getUserFromRequest(req);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  return NextResponse.json(await viewCart(user));
}

export async function POST(req: Request) {
  const user = await getUserFromRequest(req);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const body = await req.json();
    const cart = await addToCart(user, {
      dishId: body.dishId,
      quantity: body.quantity,
      notes: body.notes,
      replaceCart: body.replaceCart,
    });
    return NextResponse.json(cart);
  } catch (err) {
    if (err instanceof CommerceError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
    }
    return NextResponse.json({ error: 'Failed to add to cart' }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  const user = await getUserFromRequest(req);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const body = await req.json();
  const cart = await updateCartItemQuantity(user, String(body.dishId), Number(body.quantity));
  return NextResponse.json(cart);
}

export async function DELETE(req: Request) {
  const user = await getUserFromRequest(req);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  return NextResponse.json(await clearCart(user));
}
