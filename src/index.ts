#!/usr/bin/env node
// Load .env BEFORE importing db.ts so PrismaClient sees DATABASE_URL.
// (When Claude Desktop / Inspector spawn `node dist/index.js`, env vars
//  pass via config — but for local dev we want .env fallback.)
import "dotenv/config";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { prisma } from "./db.js";

const server = new McpServer({
  name: "stayhub-mcp",
  version: "0.1.0",
});

// ============ TOOL: list_listings ============
server.tool(
  "list_listings",
  "List StayHub homestay listings, optionally filtered by city and price range. Returns id, title, city, pricePerNight, rating, reviewCount.",
  {
    city: z.string().optional().describe("Filter by city name (e.g., 'Đà Lạt', 'Hà Nội'). Case-insensitive partial match."),
    minPrice: z.number().int().optional().describe("Minimum price per night in VND"),
    maxPrice: z.number().int().optional().describe("Maximum price per night in VND"),
    limit: z.number().int().min(1).max(50).default(10).describe("Max results (1-50, default 10)"),
  },
  async ({ city, minPrice, maxPrice, limit }) => {
    try {
      const listings = await prisma.listing.findMany({
        where: {
          status: "ACTIVE",
          ...(city && { city: { contains: city, mode: "insensitive" } }),
          ...(minPrice !== undefined && { pricePerNight: { gte: minPrice } }),
          ...(maxPrice !== undefined && { pricePerNight: { ...(minPrice !== undefined ? { gte: minPrice } : {}), lte: maxPrice } }),
        },
        select: {
          id: true,
          title: true,
          city: true,
          district: true,
          type: true,
          pricePerNight: true,
          maxGuests: true,
          bedrooms: true,
          rating: true,
          reviewCount: true,
        },
        orderBy: { rating: "desc" },
        take: limit,
      });

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({ count: listings.length, listings }, null, 2),
          },
        ],
      };
    } catch (err) {
      return {
        content: [{ type: "text", text: `Error: ${(err as Error).message}` }],
        isError: true,
      };
    }
  }
);

// ============ TOOL: get_listing_detail ============
server.tool(
  "get_listing_detail",
  "Get full detail of one StayHub listing by ID. Returns all listing fields (with amenities + images parsed from JSON), host info (name, email, phone, avatar), and the 5 most recent reviews with guest name and rating.",
  {
    listingId: z.string().min(1).describe("Listing ID (cuid format, e.g., 'clxyz123abc')"),
  },
  async ({ listingId }) => {
    try {
      const listing = await prisma.listing.findUnique({
        where: { id: listingId },
        include: {
          host: {
            select: { id: true, name: true, email: true, phone: true, avatar: true },
          },
          reviews: {
            select: {
              id: true,
              rating: true,
              comment: true,
              createdAt: true,
              guest: { select: { name: true, avatar: true } },
            },
            orderBy: { createdAt: "desc" },
            take: 5,
          },
        },
      });

      if (!listing) {
        return {
          content: [{ type: "text", text: `Listing not found: ${listingId}` }],
          isError: true,
        };
      }

      // Parse JSON string columns into arrays for cleaner client output
      const parsed = {
        ...listing,
        amenities: safeJsonParse(listing.amenities, []),
        images: safeJsonParse(listing.images, []),
      };

      return {
        content: [{ type: "text", text: JSON.stringify(parsed, null, 2) }],
      };
    } catch (err) {
      return {
        content: [{ type: "text", text: `Error: ${(err as Error).message}` }],
        isError: true,
      };
    }
  }
);

// ============ TOOL: get_booking_stats ============
server.tool(
  "get_booking_stats",
  "Aggregate booking statistics for StayHub: total bookings, total revenue (VND), total nights, and a per-status breakdown. Optionally filter by city and a check-in date range.",
  {
    city: z.string().optional().describe("Filter by listing city (case-insensitive partial match)"),
    status: z.enum(["PENDING", "CONFIRMED", "CANCELLED", "COMPLETED"]).optional().describe("Filter by booking status"),
    from: z.string().optional().describe("Only bookings with checkIn on/after this date (ISO, e.g. '2026-01-01')"),
    to: z.string().optional().describe("Only bookings with checkIn on/before this date (ISO, e.g. '2026-12-31')"),
  },
  async ({ city, status, from, to }) => {
    try {
      const fromDate = from ? parseDate(from, "from") : undefined;
      const toDate = to ? parseDate(to, "to") : undefined;

      const where = {
        ...(city && { listing: { city: { contains: city, mode: "insensitive" as const } } }),
        ...(status && { status }),
        ...((fromDate || toDate) && {
          checkIn: { ...(fromDate && { gte: fromDate }), ...(toDate && { lte: toDate }) },
        }),
      };

      const [agg, byStatus] = await Promise.all([
        prisma.booking.aggregate({ where, _count: true, _sum: { totalPrice: true, totalNights: true } }),
        prisma.booking.groupBy({ by: ["status"], where, _count: true, _sum: { totalPrice: true } }),
      ]);

      const result = {
        totalBookings: agg._count,
        totalRevenue: agg._sum.totalPrice ?? 0,
        totalNights: agg._sum.totalNights ?? 0,
        statusBreakdown: byStatus.map((s) => ({
          status: s.status,
          count: s._count,
          revenue: s._sum.totalPrice ?? 0,
        })),
      };

      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
    } catch (err) {
      return { content: [{ type: "text", text: `Error: ${(err as Error).message}` }], isError: true };
    }
  }
);

// ============ TOOL: top_cities ============
server.tool(
  "top_cities",
  "Rank StayHub cities by a chosen metric. Returns each city with its listingCount, bookingCount, and revenue (VND, excluding CANCELLED), sorted by the requested metric.",
  {
    metric: z.enum(["listings", "bookings", "revenue"]).default("bookings").describe("Metric to sort by"),
    limit: z.number().int().min(1).max(20).default(5).describe("Max cities to return (1-20, default 5)"),
  },
  async ({ metric, limit }) => {
    try {
      const [listings, bookings] = await Promise.all([
        prisma.listing.findMany({ select: { city: true } }),
        prisma.booking.findMany({ select: { status: true, totalPrice: true, listing: { select: { city: true } } } }),
      ]);

      const byCity = new Map<string, { city: string; listingCount: number; bookingCount: number; revenue: number }>();
      const row = (c: string) => {
        if (!byCity.has(c)) byCity.set(c, { city: c, listingCount: 0, bookingCount: 0, revenue: 0 });
        return byCity.get(c)!;
      };
      for (const l of listings) row(l.city).listingCount++;
      for (const b of bookings) {
        const r = row(b.listing.city);
        r.bookingCount++;
        if (b.status !== "CANCELLED") r.revenue += b.totalPrice;
      }

      const key = metric === "listings" ? "listingCount" : metric === "revenue" ? "revenue" : "bookingCount";
      const cities = [...byCity.values()].sort((a, b) => b[key] - a[key]).slice(0, limit);

      return { content: [{ type: "text", text: JSON.stringify({ metric, count: cities.length, cities }, null, 2) }] };
    } catch (err) {
      return { content: [{ type: "text", text: `Error: ${(err as Error).message}` }], isError: true };
    }
  }
);

// ============ TOOL: search_available_rooms ============
server.tool(
  "search_available_rooms",
  "Find StayHub listings available for a given date range (no overlapping PENDING/CONFIRMED booking). Optionally filter by city and minimum guest capacity.",
  {
    checkIn: z.string().describe("Check-in date (ISO, e.g. '2026-07-01')"),
    checkOut: z.string().describe("Check-out date (ISO, e.g. '2026-07-04'), must be after checkIn"),
    city: z.string().optional().describe("Filter by city (case-insensitive partial match)"),
    guests: z.number().int().min(1).optional().describe("Minimum guest capacity required"),
    limit: z.number().int().min(1).max(50).default(10).describe("Max results (1-50, default 10)"),
  },
  async ({ checkIn, checkOut, city, guests, limit }) => {
    try {
      const checkInDate = parseDate(checkIn, "checkIn");
      const checkOutDate = parseDate(checkOut, "checkOut");
      if (checkOutDate <= checkInDate) {
        throw new Error("checkOut must be after checkIn");
      }

      const listings = await prisma.listing.findMany({
        where: {
          status: "ACTIVE",
          ...(city && { city: { contains: city, mode: "insensitive" } }),
          ...(guests !== undefined && { maxGuests: { gte: guests } }),
          // exclude listings that have a blocking booking overlapping the range
          bookings: {
            none: {
              status: { in: ["PENDING", "CONFIRMED"] },
              checkIn: { lt: checkOutDate },
              checkOut: { gt: checkInDate },
            },
          },
        },
        select: {
          id: true, title: true, city: true, district: true, type: true,
          pricePerNight: true, maxGuests: true, bedrooms: true, rating: true, reviewCount: true,
        },
        orderBy: { rating: "desc" },
        take: limit,
      });

      const nights = Math.round((checkOutDate.getTime() - checkInDate.getTime()) / 86_400_000);
      const result = {
        checkIn, checkOut, nights, count: listings.length,
        listings: listings.map((l) => ({ ...l, estimatedTotal: l.pricePerNight * nights })),
      };

      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
    } catch (err) {
      return { content: [{ type: "text", text: `Error: ${(err as Error).message}` }], isError: true };
    }
  }
);

// ============ HELPERS ============
function parseDate(raw: string, field: string): Date {
  const d = new Date(raw);
  if (isNaN(d.getTime())) {
    throw new Error(`Invalid ${field} date: "${raw}" (use ISO format like 2026-07-01)`);
  }
  return d;
}

function safeJsonParse<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

// ============ STARTUP ============
const transport = new StdioServerTransport();
await server.connect(transport);
console.error("[stayhub-mcp] server started on stdio transport");
