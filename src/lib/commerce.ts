import crypto from 'crypto';
import type { User } from '@prisma/client';
import { prisma } from './prisma';
import {
  HIGH_VALUE_THRESHOLD_INR,
  type MealTime,
  calculateDeliveryEtaMinutes,
  findAllergenConflict,
  getMealTimeForHour,
  isDishAllowedForDiet,
  safeJsonParseArray,
  sanitizeUntrustedText,
} from './guardrails';

export class CommerceError extends Error {
  code: string;
  status: number;
  constructor(code: string, message: string, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export function isBreakfastDish(name: string, category: string): boolean {
  const n = name.toLowerCase();
  const c = category.toLowerCase();
  return (
    c.includes('breakfast') ||
    n.includes('idli') ||
    n.includes('dosa') ||
    n.includes('poha') ||
    n.includes('upma') ||
    n.includes('pancake')
  );
}

export async function searchRestaurants(
  user: User,
  params: {
    city?: string;
    cuisine?: string;
    vegOnly?: boolean;
    maxPrice?: number;
    minRating?: number;
    maxEtaMinutes?: number;
    query?: string;
    mealTime?: 'breakfast' | 'lunch' | 'snack' | 'dinner';
    includeClosed?: boolean;
    limit?: number;
  }
) {
  const targetCity = params.city?.trim() || user.city;
  const restaurants = await prisma.restaurant.findMany({
    where: {
      city: targetCity,
      ...(params.includeClosed ? {} : { isOpen: true }),
      ...(params.vegOnly ? { isPureVeg: true } : {}),
      ...(params.minRating ? { rating: { gte: params.minRating } } : {}),
    },
    include: {
      dishes: {
        where: { isAvailable: true },
      },
    },
  });

  const userAllergens = safeJsonParseArray(user.allergens);
  const queryLower = params.query?.trim().toLowerCase() ?? '';
  const cuisineLower = params.cuisine?.trim().toLowerCase() ?? '';
  const explicitBreakfastQuery =
    queryLower.includes('breakfast') ||
    queryLower.includes('dosa') ||
    queryLower.includes('idli') ||
    queryLower.includes('south indian');
  const activeMealTime: MealTime = params.mealTime ?? getMealTimeForHour();
  const excludeBreakfast =
    !explicitBreakfastQuery &&
    (activeMealTime === 'lunch' ||
      activeMealTime === 'dinner' ||
      queryLower.includes('lunch') ||
      queryLower.includes('dinner'));

  const results = restaurants
    .map((r) => {
      const cuisines = safeJsonParseArray(r.cuisines);
      const etaMinutes = calculateDeliveryEtaMinutes(r.avgPrepTime, user.lat, user.lng, r.lat, r.lng);
      const safeDishes = r.dishes
        .filter((d) => {
          const dishAllergens = safeJsonParseArray(d.allergens);
          const dietOk = isDishAllowedForDiet(user.diet, d.dietType, d.isJainFriendly);
          const allergenOk = findAllergenConflict(userAllergens, dishAllergens).length === 0;
          const priceOk = params.maxPrice ? d.price <= params.maxPrice : true;
          const mealOk = excludeBreakfast ? !isBreakfastDish(d.name, d.category) : true;
          return dietOk && allergenOk && priceOk && mealOk;
        })
        .sort((a, b) => {
          // Prioritize dishes matching the search query first
          const aMatch = queryLower && a.name.toLowerCase().includes(queryLower) ? 1 : 0;
          const bMatch = queryLower && b.name.toLowerCase().includes(queryLower) ? 1 : 0;
          if (aMatch !== bMatch) return bMatch - aMatch;

          // Time-of-day relevance: breakfast dishes in morning, snacks/starters in evening
          if (activeMealTime === 'breakfast') {
            const aBk = isBreakfastDish(a.name, a.category) ? 1 : 0;
            const bBk = isBreakfastDish(b.name, b.category) ? 1 : 0;
            if (aBk !== bBk) return bBk - aBk;
          } else if (activeMealTime === 'snack') {
            const isSnack = (cat: string) => ['Starters', 'Fast Food', 'Desserts'].includes(cat);
            const aSn = isSnack(a.category) ? 1 : 0;
            const bSn = isSnack(b.category) ? 1 : 0;
            if (aSn !== bSn) return bSn - aSn;
          }

          // For nonveg users (when not filtering vegOnly), prioritize nonveg dishes so they see non-veg options
          if (user.diet === 'nonveg' && !params.vegOnly) {
            const aNonVeg = a.dietType === 'nonveg' ? 1 : 0;
            const bNonVeg = b.dietType === 'nonveg' ? 1 : 0;
            if (aNonVeg !== bNonVeg) return bNonVeg - aNonVeg;
          }
          return b.rating - a.rating;
        });

      const matchesCuisine = !cuisineLower || cuisines.some((c) => c.toLowerCase().includes(cuisineLower));
      const matchesQuery =
        !queryLower ||
        r.name.toLowerCase().includes(queryLower) ||
        r.area.toLowerCase().includes(queryLower) ||
        cuisines.some((c) => c.toLowerCase().includes(queryLower)) ||
        safeDishes.some((d) => d.name.toLowerCase().includes(queryLower));

      const matchesEta = !params.maxEtaMinutes || etaMinutes <= params.maxEtaMinutes;

      if (!matchesCuisine || !matchesQuery || !matchesEta) return null;
      if (params.maxPrice && safeDishes.length === 0) return null;

      return {
        id: r.id,
        name: r.name,
        city: r.city,
        area: r.area,
        cuisines,
        description: sanitizeUntrustedText(r.description),
        rating: r.rating,
        isOpen: r.isOpen,
        isPureVeg: r.isPureVeg,
        avgPrepTime: r.avgPrepTime,
        etaMinutes,
        matchingSafeDishesCount: safeDishes.length,
        sampleDishes: safeDishes.slice(0, 4).map((d) => ({
          id: d.id,
          name: d.name,
          price: d.price,
          spiceLevel: d.spiceLevel,
          dietType: d.dietType,
        })),
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null)
    .sort((a, b) => b.rating - a.rating || a.etaMinutes - b.etaMinutes)
    .slice(0, params.limit ?? 12);

  return {
    city: targetCity,
    mealTime: activeMealTime,
    count: results.length,
    restaurants: results,
  };
}

export async function getMenu(
  user: User,
  params: {
    restaurantId: string;
    query?: string;
    spiceLevel?: string;
    maxPrice?: number;
    safeOnly?: boolean;
    mealTime?: 'breakfast' | 'lunch' | 'snack' | 'dinner';
  }
) {
  const restaurant = await prisma.restaurant.findUnique({
    where: { id: params.restaurantId },
    include: { dishes: { where: { isAvailable: true } } },
  });

  if (!restaurant) {
    throw new CommerceError('RESTAURANT_NOT_FOUND', `Restaurant ${params.restaurantId} not found`, 404);
  }

  const userAllergens = safeJsonParseArray(user.allergens);
  const etaMinutes = calculateDeliveryEtaMinutes(
    restaurant.avgPrepTime,
    user.lat,
    user.lng,
    restaurant.lat,
    restaurant.lng
  );

  const queryLower = params.query?.trim().toLowerCase() ?? '';
  const spiceLower = params.spiceLevel?.trim().toLowerCase() ?? '';
  const excludeBreakfast =
    params.mealTime === 'lunch' ||
    params.mealTime === 'dinner' ||
    queryLower.includes('lunch') ||
    queryLower.includes('dinner');

  const dishes = restaurant.dishes
    .map((d) => {
      const dishAllergens = safeJsonParseArray(d.allergens);
      const dietOk = isDishAllowedForDiet(user.diet, d.dietType, d.isJainFriendly);
      const allergenConflicts = findAllergenConflict(userAllergens, dishAllergens);
      const safeForUser = dietOk && allergenConflicts.length === 0;

      return {
        id: d.id,
        restaurantId: d.restaurantId,
        name: d.name,
        description: sanitizeUntrustedText(d.description),
        category: d.category,
        dietType: d.dietType,
        isVeg: d.isVeg,
        isJainFriendly: d.isJainFriendly,
        spiceLevel: d.spiceLevel,
        allergens: dishAllergens,
        price: d.price,
        prepTime: d.prepTime,
        rating: d.rating,
        safeForUser,
        safetyBlockReason: !dietOk
          ? `Violates user diet (${user.diet})`
          : allergenConflicts.length > 0
            ? `Contains user allergen(s): ${allergenConflicts.join(', ')}`
            : null,
      };
    })
    .filter((d) => {
      if (params.safeOnly && !d.safeForUser) return false;
      if (excludeBreakfast && isBreakfastDish(d.name, d.category)) return false;
      if (params.maxPrice && d.price > params.maxPrice) return false;
      if (spiceLower && d.spiceLevel.toLowerCase() !== spiceLower) return false;
      if (queryLower && !d.name.toLowerCase().includes(queryLower) && !d.category.toLowerCase().includes(queryLower)) {
        return false;
      }
      return true;
    });

  return {
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      area: restaurant.area,
      cuisines: safeJsonParseArray(restaurant.cuisines),
      description: sanitizeUntrustedText(restaurant.description),
      rating: restaurant.rating,
      isOpen: restaurant.isOpen,
      isPureVeg: restaurant.isPureVeg,
      etaMinutes,
    },
    dishes,
  };
}

export async function addToCart(
  user: User,
  params: {
    dishId: string;
    quantity?: number;
    notes?: string;
    replaceCart?: boolean;
  }
) {
  const quantity = params.quantity ?? 1;
  if (quantity < 1 || quantity > 20) {
    throw new CommerceError('INVALID_QUANTITY', 'Quantity must be between 1 and 20.');
  }

  const dish = await prisma.dish.findUnique({
    where: { id: params.dishId },
    include: { restaurant: true },
  });

  if (!dish || !dish.isAvailable) {
    throw new CommerceError('DISH_NOT_FOUND', `Dish ${params.dishId} not found or unavailable.`, 404);
  }

  // GUARDRAIL 1: Closed restaurant check in code
  if (!dish.restaurant.isOpen) {
    throw new CommerceError(
      'RESTAURANT_CLOSED',
      `${dish.restaurant.name} is currently closed and cannot accept orders.`
    );
  }

  // GUARDRAIL 2: Diet compatibility check in code
  if (!isDishAllowedForDiet(user.diet, dish.dietType, dish.isJainFriendly)) {
    throw new CommerceError(
      'DIET_VIOLATION',
      `Blocked: "${dish.name}" (${dish.dietType}) violates your ${user.diet} dietary preference.`
    );
  }

  // GUARDRAIL 3: Allergen check in code
  const userAllergens = safeJsonParseArray(user.allergens);
  const dishAllergens = safeJsonParseArray(dish.allergens);
  const conflicts = findAllergenConflict(userAllergens, dishAllergens);
  if (conflicts.length > 0) {
    throw new CommerceError(
      'ALLERGEN_VIOLATION',
      `Blocked: "${dish.name}" contains allergen(s) you avoid: ${conflicts.join(', ')}.`
    );
  }

  // Check single-restaurant cart constraint
  const existingItems = await prisma.cartItem.findMany({ where: { userId: user.id } });
  if (existingItems.length > 0 && existingItems[0].restaurantId !== dish.restaurantId) {
    if (!params.replaceCart) {
      throw new CommerceError(
        'DIFFERENT_RESTAURANT',
        'Your cart has items from another restaurant. Pass replaceCart: true or clear your cart first.'
      );
    }
    await prisma.cartItem.deleteMany({ where: { userId: user.id } });
  }

  const existingSameDish = await prisma.cartItem.findUnique({
    where: { userId_dishId: { userId: user.id, dishId: dish.id } },
  });

  if (existingSameDish) {
    await prisma.cartItem.update({
      where: { id: existingSameDish.id },
      data: {
        quantity: existingSameDish.quantity + quantity,
        notes: params.notes ?? existingSameDish.notes,
      },
    });
  } else {
    await prisma.cartItem.create({
      data: {
        userId: user.id,
        restaurantId: dish.restaurantId,
        dishId: dish.id,
        quantity,
        notes: params.notes ?? '',
      },
    });
  }

  return viewCart(user);
}

export async function updateCartItemQuantity(user: User, dishId: string, quantity: number) {
  if (quantity <= 0) {
    await prisma.cartItem.deleteMany({ where: { userId: user.id, dishId } });
  } else {
    await prisma.cartItem.updateMany({
      where: { userId: user.id, dishId },
      data: { quantity: Math.min(20, quantity) },
    });
  }
  return viewCart(user);
}

export async function clearCart(user: User) {
  await prisma.cartItem.deleteMany({ where: { userId: user.id } });
  return viewCart(user);
}

export async function viewCart(user: User) {
  const items = await prisma.cartItem.findMany({
    where: { userId: user.id },
    include: { dish: true, restaurant: true },
    orderBy: { createdAt: 'asc' },
  });

  if (items.length === 0) {
    return {
      empty: true,
      restaurant: null,
      items: [],
      subtotal: 0,
      deliveryFee: 0,
      totalAmount: 0,
      etaMinutes: 0,
      exceedsUserBudget: false,
      requiresHighValueConfirm: false,
    };
  }

  const restaurant = items[0].restaurant;
  const subtotal = items.reduce((sum, item) => sum + item.dish.price * item.quantity, 0);
  const deliveryFee = subtotal >= 399 ? 0 : 35;
  const totalAmount = subtotal + deliveryFee;
  const maxDishPrep = Math.max(...items.map((i) => i.dish.prepTime));
  const etaMinutes = calculateDeliveryEtaMinutes(maxDishPrep, user.lat, user.lng, restaurant.lat, restaurant.lng);

  return {
    empty: false,
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      area: restaurant.area,
      city: restaurant.city,
      isOpen: restaurant.isOpen,
    },
    items: items.map((i) => ({
      id: i.id,
      dishId: i.dishId,
      name: i.dish.name,
      price: i.dish.price,
      quantity: i.quantity,
      lineTotal: i.dish.price * i.quantity,
      dietType: i.dish.dietType,
      spiceLevel: i.dish.spiceLevel,
      notes: i.notes,
    })),
    subtotal,
    deliveryFee,
    totalAmount,
    etaMinutes,
    userBudget: user.budget,
    exceedsUserBudget: totalAmount > user.budget,
    requiresHighValueConfirm: totalAmount > HIGH_VALUE_THRESHOLD_INR,
  };
}

function computeCartHash(items: Array<{ dishId: string; quantity: number }>, restaurantId: string): string {
  const payload = JSON.stringify({
    restaurantId,
    items: items
      .map((i) => ({ dishId: i.dishId, quantity: i.quantity }))
      .sort((a, b) => a.dishId.localeCompare(b.dishId)),
  });
  return crypto.createHash('sha256').update(payload).digest('hex');
}

export async function previewOrder(user: User) {
  const cart = await viewCart(user);
  if (cart.empty || !cart.restaurant) {
    throw new CommerceError('EMPTY_CART', 'Your cart is empty. Add at least one dish before previewing an order.');
  }

  if (!cart.restaurant.isOpen) {
    throw new CommerceError('RESTAURANT_CLOSED', `${cart.restaurant.name} is closed and cannot accept orders.`);
  }

  const cartHash = computeCartHash(cart.items, cart.restaurant.id);
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes

  const preview = await prisma.orderPreview.create({
    data: {
      userId: user.id,
      cartHash,
      totalAmount: cart.totalAmount,
      requiresHighValueConfirm: cart.requiresHighValueConfirm,
      expiresAt,
    },
  });

  return {
    confirmationId: preview.id,
    expiresAt: preview.expiresAt.toISOString(),
    deliveryAddress: user.address,
    ...cart,
    warning: cart.requiresHighValueConfirm
      ? `Order total ₹${cart.totalAmount} exceeds ₹${HIGH_VALUE_THRESHOLD_INR}. Explicit user confirmation (confirmHighValue: true) is required.`
      : cart.exceedsUserBudget
        ? `Note: Order total ₹${cart.totalAmount} is above your default budget of ₹${user.budget}.`
        : null,
  };
}

export async function placeOrder(
  user: User,
  params: {
    confirmationId: string;
    confirmHighValue?: boolean;
  }
) {
  if (!params.confirmationId?.trim()) {
    throw new CommerceError(
      'CONFIRMATION_REQUIRED',
      'place_order requires a valid confirmationId from preview_order.'
    );
  }

  const preview = await prisma.orderPreview.findUnique({
    where: { id: params.confirmationId.trim() },
  });

  if (!preview || preview.userId !== user.id) {
    throw new CommerceError('INVALID_CONFIRMATION_ID', 'Invalid confirmationId for this user.', 403);
  }
  if (preview.used) {
    throw new CommerceError('CONFIRMATION_ALREADY_USED', 'This confirmationId has already been used.');
  }
  if (preview.expiresAt.getTime() < Date.now()) {
    throw new CommerceError('CONFIRMATION_EXPIRED', 'confirmationId has expired. Call preview_order again.');
  }

  const cart = await viewCart(user);
  if (cart.empty || !cart.restaurant) {
    throw new CommerceError('EMPTY_CART', 'Cart is empty.');
  }

  const currentHash = computeCartHash(cart.items, cart.restaurant.id);
  if (currentHash !== preview.cartHash) {
    throw new CommerceError(
      'CART_MODIFIED',
      'Your cart changed after preview_order. Call preview_order again to get a fresh confirmationId.'
    );
  }

  if (!cart.restaurant.isOpen) {
    throw new CommerceError('RESTAURANT_CLOSED', `${cart.restaurant.name} is currently closed.`);
  }

  // GUARDRAIL 4: High-value (> ₹2,000) explicit re-confirmation in code
  if (cart.totalAmount > HIGH_VALUE_THRESHOLD_INR && !params.confirmHighValue) {
    throw new CommerceError(
      'HIGH_VALUE_CONFIRMATION_REQUIRED',
      `Order total is ₹${cart.totalAmount} (over ₹${HIGH_VALUE_THRESHOLD_INR}). Ask the user to explicitly confirm before calling place_order with confirmHighValue: true.`
    );
  }

  const [order] = await prisma.$transaction([
    prisma.order.create({
      data: {
        userId: user.id,
        restaurantId: cart.restaurant.id,
        restaurantName: cart.restaurant.name,
        status: 'PLACED',
        itemsJson: JSON.stringify(cart.items),
        subtotal: cart.subtotal,
        deliveryFee: cart.deliveryFee,
        totalAmount: cart.totalAmount,
        etaMinutes: cart.etaMinutes,
        deliveryAddress: user.address,
      },
    }),
    prisma.orderPreview.update({
      where: { id: preview.id },
      data: { used: true },
    }),
    prisma.cartItem.deleteMany({
      where: { userId: user.id },
    }),
  ]);

  return {
    orderId: order.id,
    status: order.status,
    restaurantName: order.restaurantName,
    items: cart.items,
    totalAmount: order.totalAmount,
    etaMinutes: order.etaMinutes,
    deliveryAddress: order.deliveryAddress,
    createdAt: order.createdAt.toISOString(),
  };
}

const LIFECYCLE_STEPS = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'] as const;

export function computeSimulatedStatus(currentStatus: string, createdAt: Date): string {
  if (currentStatus === 'CANCELLED' || currentStatus === 'DELIVERED') {
    return currentStatus;
  }
  const elapsedSeconds = (Date.now() - createdAt.getTime()) / 1000;
  let simIndex = 0;
  if (elapsedSeconds >= 75) simIndex = 4;
  else if (elapsedSeconds >= 45) simIndex = 3;
  else if (elapsedSeconds >= 25) simIndex = 2;
  else if (elapsedSeconds >= 10) simIndex = 1;

  const currentIndex = LIFECYCLE_STEPS.indexOf(currentStatus as (typeof LIFECYCLE_STEPS)[number]);
  const nextIndex = Math.max(currentIndex, simIndex);
  return LIFECYCLE_STEPS[nextIndex] ?? currentStatus;
}

export async function trackOrder(user: User, params: { orderId: string }) {
  const order = await prisma.order.findUnique({ where: { id: params.orderId } });
  if (!order || order.userId !== user.id) {
    throw new CommerceError('ORDER_NOT_FOUND', `Order ${params.orderId} not found.`, 404);
  }

  const nextStatus = computeSimulatedStatus(order.status, order.createdAt);
  if (nextStatus !== order.status) {
    await prisma.order.update({
      where: { id: order.id },
      data: { status: nextStatus },
    });
  }

  return {
    orderId: order.id,
    restaurantName: order.restaurantName,
    status: nextStatus,
    lifecycle: LIFECYCLE_STEPS,
    items: JSON.parse(order.itemsJson),
    totalAmount: order.totalAmount,
    etaMinutes: order.etaMinutes,
    deliveryAddress: order.deliveryAddress,
    createdAt: order.createdAt.toISOString(),
  };
}

export async function cancelOrder(user: User, params: { orderId: string; reason?: string }) {
  const order = await prisma.order.findUnique({ where: { id: params.orderId } });
  if (!order || order.userId !== user.id) {
    throw new CommerceError('ORDER_NOT_FOUND', `Order ${params.orderId} not found.`, 404);
  }

  const currentStatus = computeSimulatedStatus(order.status, order.createdAt);
  if (currentStatus === 'CANCELLED') {
    return { orderId: order.id, status: 'CANCELLED', message: 'Order was already cancelled.' };
  }
  if (currentStatus === 'OUT_FOR_DELIVERY' || currentStatus === 'DELIVERED') {
    throw new CommerceError(
      'CANNOT_CANCEL',
      `Cannot cancel order in ${currentStatus} state.`
    );
  }

  await prisma.order.update({
    where: { id: order.id },
    data: { status: 'CANCELLED' },
  });

  return {
    orderId: order.id,
    status: 'CANCELLED',
    reason: params.reason ?? 'Cancelled by user',
    refundAmount: order.totalAmount,
  };
}

export async function listUserOrders(user: User) {
  const orders = await prisma.order.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: 'desc' },
    take: 15,
  });

  return Promise.all(
    orders.map(async (o) => {
      const nextStatus = computeSimulatedStatus(o.status, o.createdAt);
      if (nextStatus !== o.status) {
        await prisma.order.update({ where: { id: o.id }, data: { status: nextStatus } });
      }
      return {
        orderId: o.id,
        restaurantName: o.restaurantName,
        status: nextStatus,
        items: JSON.parse(o.itemsJson),
        totalAmount: o.totalAmount,
        etaMinutes: o.etaMinutes,
        createdAt: o.createdAt.toISOString(),
      };
    })
  );
}
