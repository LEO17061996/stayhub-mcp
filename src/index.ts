#!/usr/bin/env node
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

// ============ HELPERS ============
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
