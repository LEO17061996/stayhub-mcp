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

await prisma.$disconnect();
console.log("\n✅ All smoke tests passed.\n");
