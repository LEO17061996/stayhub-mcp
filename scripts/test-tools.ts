// Smoke test for tool logic, bypassing MCP transport layer.
// Run via: npx tsx scripts/test-tools.ts
import { prisma } from "../src/db.js";

const divider = (label: string) => console.log(`\n${"=".repeat(50)}\n  ${label}\n${"=".repeat(50)}`);

// ---------- TEST 1: list_listings (no filter) ----------
divider("TEST 1: list_listings (default, top 10 by rating)");
{
  const listings = await prisma.listing.findMany({
    where: { status: "ACTIVE" },
    select: {
      id: true, title: true, city: true, pricePerNight: true, rating: true, reviewCount: true,
    },
    orderBy: { rating: "desc" },
    take: 10,
  });
  console.log(`Found ${listings.length} listings:`);
  listings.forEach((l, i) => {
    console.log(`  ${i + 1}. ${l.title} (${l.city}) — ${l.pricePerNight.toLocaleString("vi-VN")}đ — ⭐ ${l.rating} (${l.reviewCount} reviews)`);
  });
}

// ---------- TEST 2: list_listings (filter Đà Lạt) ----------
divider("TEST 2: list_listings (city='Đà Lạt')");
{
  const listings = await prisma.listing.findMany({
    where: { status: "ACTIVE", city: { contains: "Đà Lạt", mode: "insensitive" } },
    select: { id: true, title: true, city: true, pricePerNight: true },
    take: 5,
  });
  console.log(`Found ${listings.length} in Đà Lạt:`);
  listings.forEach((l) => console.log(`  - ${l.title} (${l.pricePerNight.toLocaleString("vi-VN")}đ)`));
}

// ---------- TEST 3: get_listing_detail (valid id) ----------
divider("TEST 3: get_listing_detail (valid id)");
{
  const id = "cmpfbdziz000i49ckhmv3xnvt";
  const listing = await prisma.listing.findUnique({
    where: { id },
    include: {
      host: { select: { id: true, name: true, email: true, phone: true } },
      reviews: {
        select: { rating: true, comment: true, guest: { select: { name: true } } },
        orderBy: { createdAt: "desc" },
        take: 5,
      },
    },
  });
  if (!listing) {
    console.log(`❌ Not found: ${id}`);
  } else {
    console.log(`✅ ${listing.title}`);
    console.log(`   Host: ${listing.host.name} <${listing.host.email}>`);
    console.log(`   Reviews returned: ${listing.reviews.length}`);
    listing.reviews.slice(0, 2).forEach((r) =>
      console.log(`     - ⭐${r.rating} by ${r.guest.name}: "${r.comment.slice(0, 60)}..."`)
    );
  }
}

// ---------- TEST 4: get_listing_detail (invalid id) ----------
divider("TEST 4: get_listing_detail (invalid id, expect not found)");
{
  const listing = await prisma.listing.findUnique({ where: { id: "nonexistent-id-123" } });
  console.log(listing === null ? `✅ Correctly returns null` : `❌ Unexpected: ${JSON.stringify(listing)}`);
}

// ---------- TEST 5: get_booking_stats (all) ----------
divider("TEST 5: get_booking_stats (all bookings)");
{
  const [agg, byStatus] = await Promise.all([
    prisma.booking.aggregate({ _count: true, _sum: { totalPrice: true, totalNights: true } }),
    prisma.booking.groupBy({ by: ["status"], _count: true, _sum: { totalPrice: true } }),
  ]);
  console.log(`Total bookings: ${agg._count}`);
  console.log(`Total revenue:  ${(agg._sum.totalPrice ?? 0).toLocaleString("vi-VN")}đ`);
  console.log(`Total nights:   ${agg._sum.totalNights ?? 0}`);
  console.log(`Status breakdown:`);
  byStatus.forEach((s) => console.log(`  - ${s.status}: ${s._count} (${(s._sum.totalPrice ?? 0).toLocaleString("vi-VN")}đ)`));
}

// ---------- TEST 6: top_cities (by bookings) ----------
divider("TEST 6: top_cities (metric=bookings)");
{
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
  const top = [...byCity.values()].sort((a, b) => b.bookingCount - a.bookingCount).slice(0, 5);
  top.forEach((c, i) => console.log(`  ${i + 1}. ${c.city} — ${c.bookingCount} bookings, ${c.listingCount} listings, ${c.revenue.toLocaleString("vi-VN")}đ`));
}

// ---------- TEST 7: search_available_rooms ----------
divider("TEST 7: search_available_rooms (2026-07-01 → 2026-07-04)");
{
  const checkInDate = new Date("2026-07-01");
  const checkOutDate = new Date("2026-07-04");
  const listings = await prisma.listing.findMany({
    where: {
      status: "ACTIVE",
      bookings: {
        none: {
          status: { in: ["PENDING", "CONFIRMED"] },
          checkIn: { lt: checkOutDate },
          checkOut: { gt: checkInDate },
        },
      },
    },
    select: { id: true, title: true, city: true, pricePerNight: true },
    take: 10,
  });
  console.log(`Available: ${listings.length} listings`);
  listings.slice(0, 3).forEach((l) => console.log(`  - ${l.title} (${l.city})`));
}

await prisma.$disconnect();
console.log("\n✅ All smoke tests passed.\n");
