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

## Rà soát đóng gói macOS (QA, chưa phát hành)

- Electron Builder chỉ được đóng **hai** binary Go đúng hệ điều hành: `fbchat-bridge-e2ee` và `fbchat-login-bridge` trên macOS/Linux; hai tên tương ứng `.exe` trên Windows. Không đóng gói các file `before-*`, `*.next`, `*-candidate`, backup hoặc dữ liệu Keychain/SQLite. Có kiểm thử `scripts/org-chat/bridge-packaging.test.mjs` dùng trực tiếp FileMatcher của electron-builder.
- Khi kiểm tra trên máy Mac, có thể build **bản QA chưa ký chính thức** bằng `electron-builder --mac --arm64 --dir --publish never`, tắt tự tìm chứng chỉ khi không thử signing. Chỉ sử dụng trong thư mục kiểm thử riêng, không chạy song song với bản Org-Chat đang vận hành và không đưa cho khách hàng.
- Ngày 14/11/2026, bản QA ARM64 đóng gói thành công, có đúng hai Go binary, bản E2EE vẫn dùng `go.mau.fi/libsignal v0.2.3`. Chữ ký ad-hoc vượt qua kiểm tra cấu trúc `codesign --verify`, nhưng Gatekeeper **từ chối** (`spctl --assess`) vì chưa phải bản ký Developer ID và notarized. Đó là kết quả dự kiến của QA unsigned, **không phải bản phát hành**.

### Điều kiện để ký và notarize bản chính thức

- [ ] Rà soát `build.mac.hardenedRuntime` (hiện đang `false`) và bật Hardened Runtime trong cấu hình **release** trước khi ký; kiểm thử hoạt động thực tế của Electron và native modules sau khi bật. Không thêm `allow-unsigned-executable-memory` hoặc `disable-library-validation` nếu không có bằng chứng bắt buộc.
- [ ] Dùng chứng chỉ **Developer ID Application** hợp lệ, không phải Apple Development/ad-hoc. Máy thử có chứng chỉ thuộc hai nhóm này, nhưng bản QA chưa dùng Developer ID.
- [ ] Cấu hình xác thực Apple Notary bằng keychain profile hoặc bí mật CI được quản lý an toàn; không ghi vào mã nguồn hay log. Trong môi trường shell kiểm tra ngày 14/11/2026, không có các biến `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` hoặc `APPLE_API_*`.
- [ ] Xác minh tất cả executable ký hợp lệ, timestamp, Hardened Runtime và entitlement tối thiểu; hoàn thành notarization, staple ticket, và kiểm tra Gatekeeper bằng `spctl` trước khi phát hành.
- [ ] Chỉ sau khi các bước trên đạt và có nghiệm thu đa tài khoản mới xem xét mở workflow publish đang khóa. Không tạo tag `v*` để kích hoạt build tự động ngoài ý muốn.

Tài liệu tham khảo: [Apple notarization](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution), [electron-builder v26 macOS signing](https://www.electron.build/v26/docs/mac/).

## Chiến lược Git và rollback

Chỉ push tới `origin` của Org-Chat; không push remote `upstream` trỏ đến `babyvibe/deplao-builder`.

Tag `orgchat-stable-2026-11-14` chỉ đánh dấu commit có mã nguồn và CI; chọn định dạng **không bắt đầu bằng `v`** để tránh kích hoạt các workflow cũ tự build nhiều hệ điều hành khi push tag `v*`. Không coi việc tạo tag là đã xuất bản bộ cài.

Nếu một cập nhật tiếp theo làm hỏng luồng nhận tin, đối chiếu `orgchat-stable-2026-11-14`, tái hiện bằng kiểm thử và rollback **binary đã build được xác minh** cùng bản sao lưu trạng thái E2EE trước cập nhật. Không xóa Signal sessions/identities hoặc đăng xuất tài khoản để thử mò. Kiểm tra sự tương thích giữa schema trước và sau khi khôi phục.
