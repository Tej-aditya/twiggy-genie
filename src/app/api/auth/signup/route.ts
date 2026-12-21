import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { getCityCoords, normalizeCity, serializeUserProfile } from '@/lib/auth';

const signupSchema = z.object({
  email: z.string().email(),
  password: z.string().min(4),
  name: z.string().min(1).max(80),
  city: z.string().optional().default('Bengaluru'),
  address: z.string().optional(),
  diet: z.enum(['veg', 'jain', 'eggetarian', 'nonveg']).optional().default('veg'),
  allergens: z.array(z.string()).optional().default([]),
  budget: z.number().int().positive().optional().default(500),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = signupSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid input', details: parsed.error.flatten() }, { status: 400 });
    }

    const existing = await prisma.user.findUnique({ where: { email: parsed.data.email.toLowerCase() } });
    if (existing) {
      return NextResponse.json({ error: 'Email already registered' }, { status: 409 });
    }

    const city = normalizeCity(parsed.data.city);
    const coords = getCityCoords(city);
    const passwordHash = await bcrypt.hash(parsed.data.password, 10);
    const token = `twiggy-${crypto.randomBytes(16).toString('hex')}`;

    const user = await prisma.user.create({
      data: {
        email: parsed.data.email.toLowerCase(),
        passwordHash,
        name: parsed.data.name.trim(),
        city,
        address: parsed.data.address?.trim() || coords.defaultAddress,
        lat: coords.lat,
        lng: coords.lng,
        diet: parsed.data.diet,
        allergens: JSON.stringify(parsed.data.allergens.map((a) => a.toLowerCase())),
        budget: parsed.data.budget,
        token,
      },
    });

    const res = NextResponse.json({ user: serializeUserProfile(user), token: user.token }, { status: 201 });
    res.cookies.set('twiggy_token', user.token, { httpOnly: true, sameSite: 'lax', path: '/' });
    return res;
  } catch (err) {
    console.error('Signup error:', err);
    return NextResponse.json({ error: 'Signup failed' }, { status: 500 });
  }
}
