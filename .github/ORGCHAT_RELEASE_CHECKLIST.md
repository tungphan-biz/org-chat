# Org-Chat — mốc mã nguồn ổn định 14/11/2026

Phiên bản trong `package.json`: `26.11.0-orgchat.1`. Mốc mã nguồn dự kiến: `orgchat-stable-2026-11-14`.

## Mục đích

Lưu giữ phiên bản đã xác nhận khôi phục nhận tin Facebook Messenger E2EE, đồng thời đặt điều kiện kiểm thử tự động trước những lần sửa đổi tiếp theo. Đây là **mốc mã nguồn**, **không phải bộ cài đã ký/phát hành rộng rãi**.

## Kiểm tra tự động (không dùng tài khoản thật)

Workflow `.github/workflows/org-chat-channel-ci.yml` chạy khi push `main`, mở pull request, push tag `orgchat-stable-*` hoặc kích hoạt thủ công:

- **Facebook:** định tuyến tin đến, lưu trước khi phát realtime, mã hóa Signal E2EE, PN/LID và MAC libsignal.
- **Zalo:** giữ phiên đăng nhập được mã hóa; ngăn listener cũ reconnect sau khi thay phiên; kiểm thử an toàn phiên.
- **Telegram:** lưu tin nhắn theo `accountId/chatId/msgId`, tránh trùng khi phát lại và trả `failed` khi ghi database thất bại; kiểm thử an toàn phiên.
- **Ứng dụng:** biên dịch Electron TypeScript và renderer.
- **Go bridge:** unit tests, build và bắt tay RPC v2.

Chạy tại máy phát triển:

```sh
npm ci --legacy-peer-deps
npm run test:security
npm run build:electron
npm run build:renderer
cd src/bridge-e2ee
go test ./... -count=1
```

Để build Go bridge từ bản clone mới, phải tải submodule đã ghim:

```sh
git submodule update --init --recursive
```

**Giới hạn:** CI không đăng nhập Facebook/Zalo/Telegram, không gửi tin cho khách hàng và không chứng minh các máy chủ dịch vụ ngoài đang hoạt động. Không tải lên log, DB, cookies, token, mã khóa hoặc snapshot E2EE.

## Nghiệm thu thủ công trước khi phát bộ cài

- [ ] Kiểm tra tin nhắn mới đến từ ít nhất hai người gửi từng bị lỗi trên Facebook, bao gồm cả E2EE, được giải mã, lưu và hiển thị.
- [ ] Kiểm tra gửi/nhận tin, ảnh/nhãn dán và khởi động lại/reconnect của Facebook.
- [ ] Kiểm tra gửi/nhận thực tế và reconnect với tài khoản thử nghiệm Zalo.
- [ ] Kiểm tra gửi/nhận thực tế và đồng bộ lịch sử với tài khoản thử nghiệm Telegram.
- [ ] Chạy lại bộ CI trên commit dự định phát hành, xem trạng thái các job.
- [ ] Xem lại thay đổi phụ thuộc, license, quyền truy cập và phần dữ liệu trong artifact.
- [ ] Kiểm tra ký mã và notarization/đóng gói macOS; **không mở khóa các bước publish bị chặn khi chưa có rà soát bảo mật riêng**.
- [ ] Lập bản sao lưu database và trạng thái E2EE bảo mật trên chính máy vận hành; diễn tập khôi phục, không đưa vào Git.

## Chiến lược Git và rollback

Chỉ push tới `origin` của Org-Chat; không push remote `upstream` trỏ đến `babyvibe/deplao-builder`.

Tag `orgchat-stable-2026-11-14` chỉ đánh dấu commit có mã nguồn và CI; chọn định dạng **không bắt đầu bằng `v`** để tránh kích hoạt các workflow cũ tự build nhiều hệ điều hành khi push tag `v*`. Không coi việc tạo tag là đã xuất bản bộ cài.

Nếu một cập nhật tiếp theo làm hỏng luồng nhận tin, đối chiếu `orgchat-stable-2026-11-14`, tái hiện bằng kiểm thử và rollback **binary đã build được xác minh** cùng bản sao lưu trạng thái E2EE trước cập nhật. Không xóa Signal sessions/identities hoặc đăng xuất tài khoản để thử mò. Kiểm tra sự tương thích giữa schema trước và sau khi khôi phục.
