# Org-Chat ↔ OrgVN/OpenMausBot — kết nối có phân quyền theo Agent

**Trạng thái chuyển sang tài khoản thật — 2026-11-11:** Chủ sở hữu yêu cầu dừng mô phỏng và chăm sóc khách trực tiếp qua Org-Chat. Kết nối UAT `orgchat_ceo_uat` đã được **xóa khỏi OrgVN**, cửa sổ Electron UAT dừng; tất cả nhánh nạp hồ sơ tổng hợp / tự tạo key UAT trong ứng dụng chính đã bị vô hiệu hóa. Không còn Agent nào được cấp quyền vào tài khoản giả lập qua MCP.

**Chưa vận hành khách hàng thật:** hồ sơ `~/Library/Application Support/Org-Chat` lúc kiểm tra chưa tồn tại; database Deplao chính hiện có **0 accounts**. Hồ sơ `Org-Chat-QA` cũ có một phiên được lưu nhưng nguồn chưa xác minh, nên không được dùng làm production hoặc tự chép cookie. Chỉ sau khi chủ sở hữu đăng nhập tài khoản thật trong Org-Chat bản chuẩn mới tạo scoped key/cấp đúng Bot, kiểm tra đọc inbox, phê duyệt và biên nhận gửi.

MCP production có công cụ `orgchat_save_draft` để **lưu bản nháp chờ nhân viên duyệt**, cần `chat:manage` + lựa chọn cụ thể `ORG_CHAT_ALLOWED_TOOLS` + `ORG_CHAT_ENABLE_WRITES=1`. Công cụ này **không có quyền gửi tin**; `orgchat_send_text` tiếp tục yêu cầu riêng `ORG_CHAT_ENABLE_SEND=1` và API scope `chat:send`. Không bật ngầm trong production.

## Quyết định kiến trúc

- **Chủ sở hữu quyết định Agent nào quản trị Org-Chat**, tài khoản nào và được thực hiện tác vụ gì. Org-Chat không tự tạo Bot, tự chọn trưởng phòng, tự cấp quyền hoặc khởi chạy routine OrgVN.
- OrgVN giữ nguyên Team, Bot, Skill, job tree, approval và bộ máy Mausbot. Org-Chat giữ tin nhắn, CRM, Workflow, tài khoản và API.
- Một MCP server **gắn riêng với đúng một Bot ID**, sử dụng một API key **riêng** của Org-Chat với scopes và account IDs giới hạn. Không chia key giữa các Bot.
- Kết nối **local-only** `127.0.0.1`. Không dùng tunnel, gateway không rõ nguồn hoặc giao thức kết nối Deplao cũ.
- Công cụ chỉ đọc mặc định. Gửi tin/ghi CRM là tùy chọn, phải bật đồng thời quyền công cụ và API key; **không tự gửi tin**.

## Mã nguồn / cơ chế

- MCP stdio: `scripts/org-chat/orgvn-mcp.mjs`.
- Kiểm thử không chạm tài khoản thật: `node --test scripts/org-chat/orgvn-mcp.test.mjs scripts/org-chat/orgvn-binding.test.mjs` và `node --experimental-strip-types --test scripts/org-chat/p0-agent-integration.test.mjs`.
- API Org-Chat hiện có scopes `accounts:read`, `chat:read`, `crm:read`, `workflow:read`, `events:subscribe`, `crm:write`, `chat:send`. Hạn chế tài khoản bằng `account_ids`.
- OpenMausBot `server/mcp-registry.ts` hỗ trợ `bot: <bot_id>`; `mcpServerServes` chỉ cho Bot đó nạp server. **Nếu không khai báo `bot`, server MCP được dùng chung bởi các Bot**, và nếu `bot.mcpServers` chưa cấu hình, server đang bật có thể tự hiện với Bot khác. Vì vậy **không chỉ dựa vào việc tick Tool selection**.
- OpenMausBot hiện giới hạn `MAX_MCP_SERVERS=20`. Nếu cần vượt số này, phải thiết kế connector đa-Agent có danh tính đã xác thực, không chia sẻ một API key toàn quyền.

## Tạo mẫu cấu hình MCP cho đúng Bot mà chủ sở hữu chọn

Công cụ **không gán Agent, không khởi chạy MCP, không đụng cấu hình OrgVN, không xuất API key**:

```sh
cd /Users/opo/Projects/org-chat/source
node scripts/org-chat/orgvn-binding.mjs \
  --bot YOUR_BOT_ID \
  --accounts YOUR_ACCOUNT_ID \
  --tools orgchat_status,orgchat_list_accounts,orgchat_list_conversations,orgchat_list_messages
```

Đầu ra JSON theo đúng dạng `mcpServers` của OpenMausBot, với `bot` ID cụ thể, `enabled: false`, `command` và `args` chạy bridge trên máy Mac, môi trường công cụ/tài khoản giới hạn. **Không có `ORG_CHAT_API_KEY`**; người vận hành phải thêm key riêng bằng cơ chế bảo mật phù hợp của OpenMausBot rồi mới bật kết nối.

Khi bạn chủ động cấp quyền ghi/gửi cho chính Bot đó, CLI hỗ trợ `--tools orgchat_add_crm_note,orgchat_send_text --allow-writes --allow-send`. Hai cờ này chỉ mở khả năng cấu hình công cụ; **server vẫn disabled, không có key, và API Org-Chat vẫn kiểm tra `crm:write` / `chat:send` cùng danh sách tài khoản**. Không dùng cờ này nếu chưa có phê duyệt nghiệp vụ và kiểm thử gửi tin.

**Lưu ý nơi chạy:** bridge dùng URL `127.0.0.1` nên tiến trình MCP phải chạy **cùng máy** với Org-Chat hoặc một môi trường được kết nối cục bộ an toàn. Nếu OpenMausBot chạy Bot trên máy cloud khác, mẫu này không tự tạo đường hầm và cổng localhost trong cloud không phải là Mac của bạn. Cần kiểm tra `runsOn`/máy chạy thực tế trước khi bật server, không mở API ra Internet để khắc phục sai cấu hình.

`orgchat_list_workflows` chỉ trả metadata của workflow có **toàn bộ `account_ids` nằm trong danh sách Bot được phép**, bỏ các workflow chung hoặc đa tài khoản không cùng phạm vi, và **không trả `nodes`/`edges`** (có thể chứa token/URL/nội dung nhạy cảm).

Đã chạy kiểm thử native OpenMausBot về Bot binding, MCP configs và cách ẩn secret trong UI: **32/32 PASS**. Đây chưa phải kiểm thử kết nối giữa hai app bằng Agent thật.

## Quy trình kết nối một Agent do chủ sở hữu chọn

1. **Giữ nguyên** `/Applications/Deplao.app` và `/Users/opo/Projects/orgvn`; không import dữ liệu lẫn nhau.
2. Trên Org-Chat bản thường (không phải QA), sau khi nghiệm thu bảo mật P0, bật Public API **thủ công** tại cổng localhost thực tế (định hướng `9910`). API mặc định `api_enabled=0` và `api_server_autostart=0`, không tự bật trong cài đặt cầu nối.
3. Tạo **một API key mới cho đúng Agent được duyệt**, với tên nhận diện Bot, giới hạn `account_ids` **không để trống/null** và scopes tối thiểu. Ví dụ cho đọc và xem luồng sự kiện: `accounts:read,chat:read,crm:read,workflow:read,events:subscribe`. Nếu dùng quyền ghi, chỉ thêm `crm:write` hoặc `chat:send` theo tác vụ. Không chọn `admin`, không chia khóa giữa Agents, có hạn dùng và rate limit. Key chỉ hiện một lần: nhập vào ô môi trường bí mật của OpenMausBot, không dán vào Soul/Skill/log.
4. Trong **OrgVN → Plugins → MCP servers**, thêm một **Run a command** server, đặt tên khác nhau cho từng Agent, ví dụ `orgchat-support-bot`, với executable Node trên Mac và argument:
   `/Users/opo/Projects/org-chat/source/scripts/org-chat/orgvn-mcp.mjs`.
5. **Bắt buộc ràng buộc server với đúng Bot ID** bằng thuộc tính native `bot` trong cấu hình MCP của OpenMausBot (không dùng server team-global). Chỉ bật server và tool cho Bot đã chọn. Kiểm tra Bot khác **không thấy** server qua `GET /api/bots/{botId}/mcp-servers`. Đây là tiêu chí bắt buộc, không bỏ qua.
6. Môi trường tối thiểu của MCP process:
   - `ORG_CHAT_API_BASE_URL=http://127.0.0.1:9910/api/v1` (**điều chỉnh theo cổng thật**);
   - `ORG_CHAT_API_KEY=<key riêng của Bot, nhập trực tiếp trong giao diện kín>`;
   - `ORG_CHAT_ALLOWED_ACCOUNTS=<account_id thực được duyệt, cách nhau dấu phẩy>` (bắt buộc khi truy cập tài khoản/sự kiện; chặn cả khi API key bị cấp quá rộng);
   - `ORG_CHAT_ALLOWED_TOOLS=orgchat_status,orgchat_list_accounts,orgchat_list_conversations,orgchat_list_messages` (danh sách ví dụ; chủ sở hữu tự chọn).
7. Dùng tính năng MCP **Test** để lấy danh sách tool, sau đó `orgchat_status` để xác nhận API key và quyền. *Liệt kê tools chỉ chứng minh stdio hoạt động, không chứng minh API Org-Chat chạy hoặc đã cấp đúng scope*. Đừng mở API bằng tunnel chỉ để Test.
8. Lặp lại các bước trên khi chủ sở hữu cấp quyền cho Bot khác, với server và key **khác**. Thu hồi key hoặc tắt MCP server để cắt quyền của Bot.

### Công cụ MCP hiện có

| Tool | Org-Chat API | Yêu cầu scope | Trạng thái |
| --- | --- | --- | --- |
| `orgchat_status` | GET `/me` | API key hợp lệ | Mặc định |
| `orgchat_list_accounts` | GET `/accounts` | `accounts:read` | Mặc định |
| `orgchat_list_conversations` | GET `/accounts/:id/conversations` | `chat:read` | Mặc định |
| `orgchat_list_messages` | GET `/accounts/:id/conversations/:thread/messages` | `chat:read` | Mặc định |
| `orgchat_get_crm_contact` | GET `/accounts/:id/crm/contacts/:id` | `crm:read` | Mặc định |
| `orgchat_list_crm_contacts` | GET `/accounts/:id/crm/contacts` | `crm:read` | Mặc định |
| `orgchat_list_workflows` | GET `/workflows` | `workflow:read` | Mặc định |
| `orgchat_poll_events` | GET `/events?since=...` | `events:subscribe` | Mặc định, gọi khi Agent yêu cầu |
| `orgchat_add_crm_note` | POST `/accounts/:id/crm/contacts/:id/notes` | `crm:write` | Tắt |
| `orgchat_send_text` | POST `/accounts/:id/conversations/:thread/messages` | `chat:send` | Tắt, bắt buộc Idempotency-Key |

**Bật quyền ghi riêng theo Agent:** ngoài `ORG_CHAT_ALLOWED_TOOLS` chứa tool ghi cần dùng, người vận hành phải đặt `ORG_CHAT_ENABLE_WRITES=1`. Riêng gửi tin cần **thêm** `ORG_CHAT_ENABLE_SEND=1`. Tài khoản/tác vụ còn phải được API key cho phép. Đây là cổng kỹ thuật, **không thay thế phê duyệt của người dùng**; chỉ cấp quyền gửi sau khi có policy phê duyệt có kiểm chứng.

Ví dụ key cho Agent đọc CRM không có `chat:send` sẽ vẫn bị Org-Chat từ chối gửi, ngay cả khi tool được bật nhầm. Nếu key hoặc MCP chưa có `account_ids`/ `ORG_CHAT_ALLOWED_ACCOUNTS` phù hợp thì các tool tài khoản phải từ chối. `orgchat_list_accounts` và `orgchat_poll_events` còn lọc dữ liệu trả về theo danh sách cho phép.

## Những việc không được tự kích hoạt

- Không tự thêm Mausbot hay tất cả 22 Bot làm quản trị viên.
- Không dùng `DEPLAO_API_KEY`, `DEPLAO_API_BASE_URL` hoặc MCP cũ trong `/Users/opo/Projects/orgvn/integrations/deplao` cho Org-Chat. MCP cũ vẫn là cấu hình nghiên cứu Deplao, phải do chủ sở hữu tự chọn tắt/gỡ trong OrgVN.
- Không đưa session của Zalo/Facebook/Telegram ra môi trường Agent.
- Không tự tạo webhook tiếp nhận, routine/scheduler gửi tin, chạy Workflow, hay thay đổi quyền tài khoản.
- Không coi một câu trả lời của Agent là biên nhận đã gửi/đã cập nhật CRM. Đối chiếu HTTP response và job receipt.
- Registry hiện từ chối thực thi adapter đang tắt và API từ chối key bị giới hạn tài khoản thao tác tích hợp toàn hệ thống. Tuy vậy **chưa cấp `integrations:execute` cho Agents** trước khi hoàn tất kiểm thử quyền và kết nối mạng thực tế.

## Điều kiện nghiệm thu kết nối thật

1. API Org-Chat bản thường chạy tại cổng đúng, không tự khởi động/tunnel.
2. Một Bot chủ sở hữu chọn nhìn thấy MCP của mình; Bot khác không nhìn thấy (bắt buộc test native `bot` binding).
3. Key A chỉ thấy các `account_ids` đã cấp; key B không đọc được tài khoản A.
4. Key thiếu scope/đã thu hồi → tool trả lỗi và không gửi request ngoài phạm vi.
5. Gửi tin chỉ hoạt động sau chính sách phê duyệt; cùng `idempotency_key` không gửi lặp.
6. Agent không được truy cập cookie, bearer của nền tảng, SQLite Org-Chat, token 9Router.
7. Tắt/thu hồi quyền → Agent không còn gọi Org-Chat; thử khi có job đang chạy.
8. Audit khớp Bot → key → account → action → HTTP result và biên nhận OrgVN.
9. Các luồng sự kiện chỉ bật khi chủ sở hữu quyết định; chưa tự chạy tác vụ theo `message.received` ở giai đoạn này.

## Kết quả thử kết nối thực tế — 2026-11-10

- API Org-Chat thật chưa bật: `http://127.0.0.1:9910/api/v1/health` và cổng cũ `9900` đều **ECONNREFUSED**. Không thay đổi cài đặt API hoặc lấy khóa trong ứng dụng.
- Đã chạy **chính** `probeMcpServer` trong `OpenMausBot/server/mcp-probe.ts` với tiến trình MCP Org-Chat: bắt tay JSON-RPC thành công, liệt kê chính xác hai tool được chọn; không cần API key để liệt kê tool.
- Đã chạy **chính** `parseStoredMcpServer` / `mcpServerServes` trong `OpenMausBot/server/mcp-registry.ts`: cấu hình hợp lệ; Bot được gắn có quyền thấy MCP, Bot khác không được.
- Đã chạy `node --test scripts/org-chat/orgvn-connection-smoke.test.mjs`: **PASS**. Kiểm thử mở socket HTTP giả lập trên `127.0.0.1`, khởi chạy tiến trình MCP stdio thật, gọi initialize / tools/list / tools/call, xác nhận đọc status / accounts / messages giả lập bằng key giả, lọc tài khoản và chặn gửi tin. Không kết nối tài khoản hoặc DB thật.
- `npm run test:security`: **49/49 PASS** (bao gồm smoke test mới).
- **Giới hạn:** Không thể coi các test trên là bằng chứng Agent OrgVN đã xử lý hội thoại thật. Cần chủ sở hữu chọn Bot, chỉ định account, tạo key scoped và mở API Org-Chat trong môi trường test đã được kiểm soát để nghiệm thu end-to-end với backend thật.

**Kiểm thử mã đã đạt:** 49/49 test Org-Chat; 32/32 test OpenMausBot về MCP theo Bot; TypeScript Electron/renderer và Vite build đều PASS. Còn cảnh báo build về `lottie-web eval` và phân chia chunk; không được coi đây là nghiệm thu runtime.

**Chưa nghiệm thu:** kết nối runtime giữa hai app, phân quyền thực tế một Bot, phê duyệt gửi tin end-to-end, hoạt động lâu dài, xử lý dữ liệu khách hàng hay khả năng khôi phục sau restart. Đây là nền tương thích có kiểm thử giả lập, chưa phải vận hành production.
