// One-shot DB verify — run via: npx tsx scripts/verify-db.ts
// Confirms .env DATABASE_URL works + grabs sample listing ID for Inspector test.
import { prisma } from "../src/db.js";

const listingCount = await prisma.listing.count();
const userCount = await prisma.user.count();
const bookingCount = await prisma.booking.count();

console.log(`✅ Connected to Neon Postgres`);
console.log(`   Listings: ${listingCount}`);
console.log(`   Users:    ${userCount}`);
console.log(`   Bookings: ${bookingCount}`);

const sample = await prisma.listing.findFirst({
  select: { id: true, title: true, city: true, pricePerNight: true, reviewCount: true },
  orderBy: { reviewCount: "desc" },
});
console.log(`\n📌 Sample listing (use this ID to test get_listing_detail in Inspector):`);
console.log(`   ID:    ${sample?.id}`);
console.log(`   Title: ${sample?.title}`);
console.log(`   City:  ${sample?.city}`);
console.log(`   Price: ${sample?.pricePerNight?.toLocaleString("vi-VN")}đ/đêm`);
console.log(`   Reviews: ${sample?.reviewCount}`);

await prisma.$disconnect();
