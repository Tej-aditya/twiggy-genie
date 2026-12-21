import { NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { addToCart, CommerceError } from '@/lib/commerce';
import { findAllergenConflict, isDishAllowedForDiet, safeJsonParseArray } from '@/lib/guardrails';
import { prisma } from '@/lib/prisma';

export async function GET(_req: Request, context: { params: Promise<{ code: string }> }) {
  const { code } = await context.params;
  const group = await prisma.groupOrder.findUnique({
    where: { code: code.toUpperCase() },
    include: { items: { orderBy: { createdAt: 'asc' } } },
  });

  if (!group) {
    return NextResponse.json({ error: 'Group order not found' }, { status: 404 });
  }

  const host = await prisma.user.findUnique({ where: { id: group.hostUserId } });
  if (!host) {
    return NextResponse.json({ error: 'Host not found' }, { status: 404 });
  }

  const restaurants = await prisma.restaurant.findMany({
    where: {
      city: host.city,
      isOpen: true,
      ...(group.restaurantId ? { id: group.restaurantId } : {}),
    },
    include: { dishes: { where: { isAvailable: true }, take: 15 } },
    take: 8,
  });

  const hostAllergens = safeJsonParseArray(host.allergens);
  const safeRestaurants = restaurants.map((r) => ({
    id: r.id,
    name: r.name,
    rating: r.rating,
    dishes: r.dishes
      .filter(
        (d) =>
          isDishAllowedForDiet(host.diet, d.dietType, d.isJainFriendly) &&
          findAllergenConflict(hostAllergens, safeJsonParseArray(d.allergens)).length === 0
      )
      .slice(0, 8)
      .map((d) => ({
        id: d.id,
        name: d.name,
        price: d.price,
        dietType: d.dietType,
        spiceLevel: d.spiceLevel,
      })),
  }));

  return NextResponse.json({
    code: group.code,
    status: group.status,
    hostName: host.name,
    city: host.city,
    diet: host.diet,
    allergens: hostAllergens,
    restaurantId: group.restaurantId,
    items: group.items,
    totalAmount: group.items.reduce((s, i) => s + i.price * i.quantity, 0),
    restaurants: safeRestaurants,
  });
}

export async function POST(req: Request, context: { params: Promise<{ code: string }> }) {
  const { code } = await context.params;
  const group = await prisma.groupOrder.findUnique({
    where: { code: code.toUpperCase() },
    include: { items: true },
  });
  if (!group) {
    return NextResponse.json({ error: 'Group order not found' }, { status: 404 });
  }

  const body = await req.json();

  // Host action: sync all group items into host cart
  if (body.action === 'sync_to_cart') {
    const user = await getUserFromRequest(req);
    if (!user || user.id !== group.hostUserId) {
      return NextResponse.json({ error: 'Only host can sync group order to cart' }, { status: 403 });
    }
    try {
      let latestCart = null;
      for (const item of group.items) {
        latestCart = await addToCart(user, { dishId: item.dishId, quantity: item.quantity });
      }
      return NextResponse.json({ synced: group.items.length, cart: latestCart });
    } catch (err) {
      if (err instanceof CommerceError) {
        return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
      }
      return NextResponse.json({ error: 'Failed to sync group items' }, { status: 500 });
    }
  }

  // Friend action: add a dish to group order
  const dish = await prisma.dish.findUnique({
    where: { id: String(body.dishId) },
    include: { restaurant: true },
  });
  if (!dish || !dish.restaurant.isOpen) {
    return NextResponse.json({ error: 'Dish unavailable or restaurant closed' }, { status: 400 });
  }

  const host = await prisma.user.findUnique({ where: { id: group.hostUserId } });
  if (host) {
    if (!isDishAllowedForDiet(host.diet, dish.dietType, dish.isJainFriendly)) {
      return NextResponse.json(
        { error: `Blocked: violates host dietary rule (${host.diet})` },
        { status: 400 }
      );
    }
    const conflicts = findAllergenConflict(safeJsonParseArray(host.allergens), safeJsonParseArray(dish.allergens));
    if (conflicts.length > 0) {
      return NextResponse.json(
        { error: `Blocked: contains host allergen (${conflicts.join(', ')})` },
        { status: 400 }
      );
    }
  }

  if (group.restaurantId && group.restaurantId !== dish.restaurantId) {
    return NextResponse.json(
      { error: 'Group order is locked to one restaurant. Pick a dish from the active restaurant.' },
      { status: 400 }
    );
  }

  if (!group.restaurantId) {
    await prisma.groupOrder.update({
      where: { id: group.id },
      data: { restaurantId: dish.restaurantId },
    });
  }

  const item = await prisma.groupOrderItem.create({
    data: {
      groupOrderId: group.id,
      friendName: String(body.friendName || 'Friend').slice(0, 40),
      dishId: dish.id,
      dishName: dish.name,
      price: dish.price,
      quantity: Math.max(1, Math.min(10, Number(body.quantity ?? 1))),
    },
  });

  return NextResponse.json({ item }, { status: 201 });
}
