import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { getCityCoords, getUserFromRequest, normalizeCity, serializeUserProfile } from '@/lib/auth';

export async function GET(req: Request) {
  const user = await getUserFromRequest(req);
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  return NextResponse.json({ user: serializeUserProfile(user), token: user.token });
}

const updateProfileSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  city: z.string().optional(),
  address: z.string().min(3).optional(),
  diet: z.enum(['veg', 'jain', 'eggetarian', 'nonveg']).optional(),
  allergens: z.array(z.string()).optional(),
  budget: z.number().int().positive().optional(),
});

export async function PATCH(req: Request) {
  const user = await getUserFromRequest(req);
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const body = await req.json();
  const parsed = updateProfileSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid profile update', details: parsed.error.flatten() }, { status: 400 });
  }

  const nextCity = parsed.data.city ? normalizeCity(parsed.data.city) : user.city;
  const coords = parsed.data.city ? getCityCoords(nextCity) : { lat: user.lat, lng: user.lng, defaultAddress: user.address };

  const updated = await prisma.user.update({
    where: { id: user.id },
    data: {
      ...(parsed.data.name ? { name: parsed.data.name.trim() } : {}),
      city: nextCity,
      lat: coords.lat,
      lng: coords.lng,
      address: parsed.data.address?.trim() ?? (parsed.data.city ? coords.defaultAddress : user.address),
      ...(parsed.data.diet ? { diet: parsed.data.diet } : {}),
      ...(parsed.data.allergens ? { allergens: JSON.stringify(parsed.data.allergens.map((a) => a.toLowerCase())) } : {}),
      ...(parsed.data.budget ? { budget: parsed.data.budget } : {}),
    },
  });

  return NextResponse.json({ user: serializeUserProfile(updated) });
}
