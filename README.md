# stayhub-mcp

> MCP server cho StayHub — query listings, bookings, stats từ Claude Code (hoặc bất kỳ MCP client nào) bằng ngôn ngữ tự nhiên.

[StayHub](https://stayhub-alpha.vercel.app) là platform booking homestay kiểu Airbnb cho thị trường Việt Nam. Server này wrap Postgres database của StayHub thành các MCP tools để bạn có thể hỏi Claude những câu như:

- *"Top 5 thành phố nhiều booking nhất tháng này?"*
- *"Tìm phòng còn trống ở Đà Lạt cho 4 người từ 25/05 đến 28/05"*
- *"Doanh thu host @nguyenvanA tuần qua bao nhiêu?"*

## Tools

| Tool | Mô tả |
|------|------|
| `list_listings` | List listings, filter theo city + price range, sort theo rating |
| `get_listing_detail` | Chi tiết 1 listing (amenities/images parsed) + host info + 5 review mới nhất |
| `get_booking_stats` | Tổng booking, doanh thu (VND), tổng đêm + breakdown theo status; lọc theo city/status/khoảng ngày |
| `top_cities` | Xếp hạng city theo `listings` / `bookings` / `revenue` |
| `search_available_rooms` | Tìm phòng trống theo khoảng ngày (loại booking PENDING/CONFIRMED bị trùng) + lọc city/sức chứa |

Tất cả tool **read-only** — server không ghi/sửa/xóa dữ liệu, an toàn để chạy trên DB production.

## Install

```bash
git clone https://github.com/LEO17061996/stayhub-mcp
cd stayhub-mcp
npm install
cp .env.example .env       # set DATABASE_URL (same as StayHub Neon Postgres)
npm run build
```

## Sử dụng với Claude Code

Thêm vào `~/.claude.json` (hoặc `.claude/mcp_settings.json` của project):

```json
{
  "mcpServers": {
    "stayhub": {
      "command": "node",
      "args": ["/absolute/path/to/stayhub-mcp/dist/index.js"],
      "env": {
        "DATABASE_URL": "postgresql://user:pass@host/db?sslmode=require"
      }
    }
  }
}
```

Restart Claude Code → tools sẽ xuất hiện trong list MCP tools.

## Development

```bash
npm run dev   # tsx watch mode, restart khi sửa code
```

Set `MCP_DEBUG=1` để log query Prisma.

## Testing

```bash
npm test      # build + smoke test (Prisma logic) + end-to-end MCP test
```

- `scripts/verify-db.ts` — kiểm tra kết nối DATABASE_URL + đếm records
- `scripts/test-tools.ts` — smoke test logic từng tool (bypass MCP transport)
- `scripts/test-mcp.ts` — spawn server thật qua stdio, list tools + gọi từng tool qua đúng giao thức MCP

## Tech stack

- TypeScript + ES Modules
- [@modelcontextprotocol/sdk](https://github.com/modelcontextprotocol/typescript-sdk) — MCP server framework
- [Prisma](https://www.prisma.io) ORM — Postgres
- [Zod](https://zod.dev) — input validation

## License

MIT © Leo Studio
