// End-to-end MCP test: spawn the built server over stdio, list tools, and
// call each one with sample args. Run via: npx tsx scripts/test-mcp.ts
// (Build first: npm run build)
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const transport = new StdioClientTransport({
  command: "node",
  args: ["dist/index.js"],
  env: { ...process.env } as Record<string, string>,
});

const client = new Client({ name: "stayhub-mcp-test", version: "1.0.0" });
await client.connect(transport);

const { tools } = await client.listTools();
console.log(`\n✅ Server exposes ${tools.length} tools:`);
tools.forEach((t) => console.log(`   - ${t.name}`));

const expected = ["list_listings", "get_listing_detail", "get_booking_stats", "top_cities", "search_available_rooms"];
const missing = expected.filter((n) => !tools.find((t) => t.name === n));
if (missing.length) throw new Error(`Missing tools: ${missing.join(", ")}`);

const calls: Array<[string, Record<string, unknown>]> = [
  ["list_listings", { city: "Đà Lạt", limit: 2 }],
  ["get_booking_stats", {}],
  ["top_cities", { metric: "revenue", limit: 3 }],
  ["search_available_rooms", { checkIn: "2026-07-01", checkOut: "2026-07-04", limit: 2 }],
];

for (const [name, args] of calls) {
  const res = await client.callTool({ name, arguments: args });
  const text = (res.content as Array<{ type: string; text?: string }>)[0]?.text ?? "";
  console.log(`\n── ${name}(${JSON.stringify(args)}) ──`);
  console.log(text.slice(0, 220) + (text.length > 220 ? " …" : ""));
  if (res.isError) throw new Error(`Tool ${name} returned isError`);
}

await client.close();
console.log("\n✅ MCP end-to-end test passed.\n");
