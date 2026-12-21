import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { User } from '@prisma/client';
import { z } from 'zod';
import {
  CommerceError,
  addToCart,
  cancelOrder,
  getMenu,
  placeOrder,
  previewOrder,
  searchRestaurants,
  trackOrder,
  viewCart,
} from './commerce';

function formatToolResult(data: unknown) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
  };
}

function formatToolError(err: unknown) {
  const payload =
    err instanceof CommerceError
      ? { error: err.message, code: err.code }
      : { error: err instanceof Error ? err.message : 'Unknown error', code: 'INTERNAL_ERROR' };
  return {
    isError: true,
    content: [{ type: 'text' as const, text: JSON.stringify(payload, null, 2) }],
  };
}

export function createTwiggyMcpServer(user: User) {
  const server = new McpServer({
    name: 'twiggy-genie-mcp',
    version: '1.0.0',
  });

  server.registerTool(
    'search_restaurants',
    {
      title: 'Search Restaurants',
      description:
        'Search open Twiggy restaurants in a city with filters for cuisine, vegOnly, maxPrice, minRating, maxEtaMinutes, and keyword query. Automatically computes delivery ETA and filters out unsafe dishes.',
      inputSchema: {
        city: z.string().optional().describe('City name (defaults to user profile city)'),
        cuisine: z.string().optional().describe('Cuisine filter, e.g. South Indian, Biryani, Chinese'),
        vegOnly: z.boolean().optional().describe('Only return pure-veg restaurants'),
        maxPrice: z.number().optional().describe('Maximum dish price in INR'),
        minRating: z.number().optional().describe('Minimum restaurant rating (e.g. 4.0)'),
        maxEtaMinutes: z.number().optional().describe('Maximum delivery ETA in minutes'),
        query: z.string().optional().describe('Keyword query for restaurant, area, or dish name'),
        mealTime: z.enum(['breakfast', 'lunch', 'snack', 'dinner']).optional().describe('Meal time context; lunch/dinner excludes breakfast items like idli/dosa'),
        includeClosed: z.boolean().optional().describe('Include closed restaurants in search results'),
      },
    },
    async (args) => {
      try {
        return formatToolResult(await searchRestaurants(user, args));
      } catch (err) {
        return formatToolError(err);
      }
    }
  );

  server.registerTool(
    'get_menu',
    {
      title: 'Get Restaurant Menu',
      description:
        'Fetch the menu for a restaurant by restaurantId, with optional filters for query, spiceLevel, maxPrice, and safeOnly.',
      inputSchema: {
        restaurantId: z.string().describe('Restaurant ID'),
        query: z.string().optional().describe('Filter dishes by name or category'),
        spiceLevel: z.enum(['mild', 'medium', 'spicy', 'extra_spicy']).optional(),
        maxPrice: z.number().optional().describe('Max dish price in INR'),
        safeOnly: z.boolean().optional().describe('Only return dishes safe for user diet and allergens'),
        mealTime: z.enum(['breakfast', 'lunch', 'snack', 'dinner']).optional().describe('Meal time context; lunch/dinner excludes breakfast items'),
      },
    },
    async (args) => {
      try {
        return formatToolResult(await getMenu(user, args));
      } catch (err) {
        return formatToolError(err);
      }
    }
  );

  server.registerTool(
    'add_to_cart',
    {
      title: 'Add Dish to Cart',
      description:
        'Add a dish to the user cart. Enforces code-level guardrails: blocks closed restaurants, diet violations, and user allergens.',
      inputSchema: {
        dishId: z.string().describe('Dish ID to add'),
        quantity: z.number().int().min(1).max(20).optional().default(1),
        notes: z.string().optional().describe('Optional cooking instructions'),
        replaceCart: z.boolean().optional().describe('Set true to replace cart if switching restaurants'),
      },
    },
    async (args) => {
      try {
        return formatToolResult(await addToCart(user, args));
      } catch (err) {
        return formatToolError(err);
      }
    }
  );

  server.registerTool(
    'view_cart',
    {
      title: 'View Cart',
      description: 'View all items in the authenticated user cart, including subtotal, delivery fee, total, and ETA.',
      inputSchema: {},
    },
    async () => {
      try {
        return formatToolResult(await viewCart(user));
      } catch (err) {
        return formatToolError(err);
      }
    }
  );

  server.registerTool(
    'preview_order',
    {
      title: 'Preview Order',
      description:
        'Preview the current cart and generate a short-lived confirmationId required by place_order. Flags orders over ₹2,000.',
      inputSchema: {},
    },
    async () => {
      try {
        return formatToolResult(await previewOrder(user));
      } catch (err) {
        return formatToolError(err);
      }
    }
  );

  server.registerTool(
    'place_order',
    {
      title: 'Place Order',
      description:
        'Place the order using a valid, unexpired confirmationId returned by preview_order. Orders above ₹2,000 require confirmHighValue: true after explicit user confirmation.',
      inputSchema: {
        confirmationId: z.string().describe('Confirmation ID from preview_order'),
        confirmHighValue: z
          .boolean()
          .optional()
          .describe('Must be true after explicit user confirmation when order total exceeds ₹2,000'),
      },
    },
    async (args) => {
      try {
        return formatToolResult(await placeOrder(user, args));
      } catch (err) {
        return formatToolError(err);
      }
    }
  );

  server.registerTool(
    'track_order',
    {
      title: 'Track Order',
      description:
        'Track an order status through the simulated lifecycle: PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED.',
      inputSchema: {
        orderId: z.string().describe('Order ID'),
      },
    },
    async (args) => {
      try {
        return formatToolResult(await trackOrder(user, args));
      } catch (err) {
        return formatToolError(err);
      }
    }
  );

  server.registerTool(
    'cancel_order',
    {
      title: 'Cancel Order',
      description: 'Cancel an order if it has not yet gone OUT_FOR_DELIVERY or DELIVERED.',
      inputSchema: {
        orderId: z.string().describe('Order ID'),
        reason: z.string().optional().describe('Cancellation reason'),
      },
    },
    async (args) => {
      try {
        return formatToolResult(await cancelOrder(user, args));
      } catch (err) {
        return formatToolError(err);
      }
    }
  );

  return server;
}
