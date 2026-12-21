import fs from 'fs';
import path from 'path';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';

const prisma = new PrismaClient();

interface OfficialRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

interface OfficialDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: string; // veg | egg | nonveg
  jain_friendly: boolean;
  spice_level: number; // 1 to 5
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

function mapSpiceLevel(level: number): string {
  if (level <= 1) return 'mild';
  if (level <= 3) return 'medium';
  if (level === 4) return 'spicy';
  return 'extra_spicy';
}

async function main() {
  const baseDir = path.join(process.cwd(), 'data', 'official', 'twiggy_genie_v1');
  const restaurantsRaw: OfficialRestaurant[] = JSON.parse(
    fs.readFileSync(path.join(baseDir, 'restaurants.json'), 'utf-8')
  );
  const dishesRaw: OfficialDish[] = JSON.parse(
    fs.readFileSync(path.join(baseDir, 'dishes.json'), 'utf-8')
  );

  console.log(`Seeding official Twiggy Genie dataset (${restaurantsRaw.length} restaurants, ${dishesRaw.length} dishes)...`);

  await prisma.orderPreview.deleteMany();
  await prisma.cartItem.deleteMany();
  await prisma.order.deleteMany();
  await prisma.dish.deleteMany();
  await prisma.restaurant.deleteMany();
  await prisma.user.deleteMany();

  // Create default demo user
  const demoPasswordHash = await bcrypt.hash('twiggy123', 10);
  const demoUser = await prisma.user.create({
    data: {
      email: 'demo@twiggy.in',
      passwordHash: demoPasswordHash,
      name: 'Twiggy Demo',
      city: 'Bengaluru',
      address: '100 Feet Rd, Indiranagar, Bengaluru',
      lat: 12.9784,
      lng: 77.6408,
      diet: 'veg',
      allergens: JSON.stringify(['peanut']),
      budget: 500,
      token: 'twiggy-demo-token-' + crypto.randomBytes(8).toString('hex'),
      isEval: false,
    },
  });

  // Group dishes by restaurant to compute avgPrepTime & isPureVeg
  const dishesByRest = new Map<string, OfficialDish[]>();
  for (const d of dishesRaw) {
    const list = dishesByRest.get(d.restaurant_id) ?? [];
    list.push(d);
    dishesByRest.set(d.restaurant_id, list);
  }

  for (const r of restaurantsRaw) {
    const rDishes = dishesByRest.get(r.id) ?? [];
    const avgPrepTime =
      rDishes.length > 0
        ? Math.round(rDishes.reduce((sum, d) => sum + d.prep_minutes, 0) / rDishes.length)
        : 18;
    const isPureVeg = rDishes.length > 0 && rDishes.every((d) => d.veg_type === 'veg');

    await prisma.restaurant.create({
      data: {
        id: r.id, // Preserve exact IDs R001..R120
        name: r.name,
        city: r.city,
        area: r.city,
        lat: r.lat,
        lng: r.lng,
        cuisines: JSON.stringify([r.cuisine]),
        description: r.description,
        rating: r.rating,
        isOpen: r.is_open,
        avgPrepTime,
        isPureVeg,
      },
    });
  }

  // Batch insert all 3,000 dishes preserving exact IDs D0001..D3000
  const restCuisineMap = new Map(restaurantsRaw.map((r) => [r.id, r.cuisine]));
  const batchSize = 250;
  for (let i = 0; i < dishesRaw.length; i += batchSize) {
    const slice = dishesRaw.slice(i, i + batchSize);
    await prisma.dish.createMany({
      data: slice.map((d) => ({
        id: d.id, // Preserve exact IDs D0001..D3000
        restaurantId: d.restaurant_id,
        name: d.name,
        description: `${d.name} (${restCuisineMap.get(d.restaurant_id) ?? 'Special'}, spice ${d.spice_level}/5).`,
        category: restCuisineMap.get(d.restaurant_id) ?? 'Mains',
        dietType: d.veg_type === 'egg' ? 'eggetarian' : d.veg_type,
        isVeg: d.veg_type === 'veg',
        isJainFriendly: d.jain_friendly,
        spiceLevel: mapSpiceLevel(d.spice_level),
        allergens: JSON.stringify(d.allergens ?? []),
        price: d.price,
        prepTime: d.prep_minutes,
        rating: d.rating,
        isAvailable: true,
      })),
    });
  }

  console.log(`Seeded ${restaurantsRaw.length} restaurants, ${dishesRaw.length} dishes (R001-R120, D0001-D3000), and demo user (${demoUser.email} / twiggy123).`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
