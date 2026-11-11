import { Link } from 'react-router-dom';

export default function TermsPage() {
  return (
    <div className="min-h-screen bg-[#060a18] text-white">
      {/* Simple header */}
      <nav className="border-b border-white/5 bg-[#060a18]/80 backdrop-blur-xl sticky top-0 z-50">
        <div className="max-w-4xl mx-auto px-6 h-16 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2.5 no-underline group">
            <span aria-hidden="true" className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 font-bold text-white text-xs">OC</span>
            <span className="font-bold text-lg text-white tracking-tight">Org-Chat</span>
          </Link>
          <Link to="/" className="text-sm text-slate-400 hover:text-white transition-colors no-underline">
            ← Về trang chủ
          </Link>
        </div>
      </nav>

      <main className="max-w-4xl mx-auto px-6 py-16">
        {/* Header */}
        <div className="text-center mb-12">
          <div className="inline-block px-4 py-1.5 rounded-full text-sm font-medium text-blue-300 border border-blue-500/30 bg-blue-500/10 mb-4">
            Chính sách & Điều khoản
          </div>
          <h1 className="text-3xl md:text-4xl font-bold mb-3">
            Điều khoản sử dụng & Chính sách bảo mật
          </h1>
          <p className="text-slate-500 text-sm">
            Dự thảo nội bộ — chưa có hiệu lực phát hành chính thức
          </p>
        </div>

        <div className="space-y-8">
          {/* Section 1 */}
          <section className="glass rounded-2xl border border-white/5 p-6 md:p-8">
            <h2 className="text-xl font-bold text-white mb-4 flex items-center gap-2">
              <span className="text-blue-400">1.</span> Mục đích sử dụng hợp pháp
            </h2>
            <p className="text-slate-400 text-sm leading-relaxed mb-4">
              Org-Chat là phần mềm hỗ trợ quản lý giao tiếp trên nền tảng Zalo dành cho mục đích
              <strong className="text-white"> kinh doanh hợp pháp</strong>, chăm sóc khách hàng và tự động hoá quy trình làm việc.
              Phần mềm <strong className="text-amber-400">không được thiết kế</strong> và <strong className="text-amber-400">không khuyến khích sử dụng</strong> cho các hành vi:
            </p>
            <ul className="space-y-2 text-slate-400 text-sm">
              <li className="flex items-start gap-2"><span className="text-red-400 mt-0.5">✗</span>
                Gửi tin nhắn spam, quảng cáo không có sự đồng ý của người nhận
              </li>
              <li className="flex items-start gap-2"><span className="text-red-400 mt-0.5">✗</span>
                Thu thập thông tin cá nhân trái phép
              </li>
              <li className="flex items-start gap-2"><span className="text-red-400 mt-0.5">✗</span>
                Phát tán nội dung vi phạm pháp luật, nội dung khiêu dâm, bạo lực
              </li>
              <li className="flex items-start gap-2"><span className="text-red-400 mt-0.5">✗</span>
                Lừa đảo, gian lận, hoặc bất kỳ hành vi vi phạm pháp luật Việt Nam nào
              </li>
              <li className="flex items-start gap-2"><span className="text-red-400 mt-0.5">✗</span>
                Vi phạm Điều khoản dịch vụ của Zalo
              </li>
            </ul>
          </section>

          {/* Section 2 */}
          <section className="glass rounded-2xl border border-white/5 p-6 md:p-8">
            <h2 className="text-xl font-bold text-white mb-4 flex items-center gap-2">
              <span className="text-blue-400">2.</span> Dữ liệu người dùng & Quyền riêng tư
            </h2>
            <ul className="space-y-3 text-slate-400 text-sm">
              <li className="flex items-start gap-2">
                <span className="text-emerald-400 mt-0.5 flex-shrink-0">🔒</span>
                <span><strong className="text-white">Lưu trữ cục bộ theo mặc định</strong> trong hồ sơ Org-Chat riêng. Khi bật tích hợp Zalo, Facebook, Telegram hoặc dịch vụ khác, một phần dữ liệu có thể gửi tới nhà cung cấp được chọn.</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="text-emerald-400 mt-0.5 flex-shrink-0">🔒</span>
                <span><strong className="text-white">Tracking tác giả gốc đã bị vô hiệu hóa:</strong> tuy vậy các kết nối nhà cung cấp và module tùy chọn còn phải kiểm toán lưu lượng mạng trước khi dùng tài khoản thật.</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="text-emerald-400 mt-0.5 flex-shrink-0">🔒</span>
                <span><strong className="text-white">Bảo vệ session:</strong> thông tin đăng nhập mới chỉ được lưu khi có mã hóa hệ điều hành an toàn; dữ liệu cũ cần phương án migration có sao lưu.</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="text-emerald-400 mt-0.5 flex-shrink-0">🔒</span>
                <span><strong className="text-white">Không lưu mật khẩu:</strong> App đăng nhập qua QR Code, không bao giờ yêu cầu hoặc lưu mật khẩu Zalo.</span>
              </li>
            </ul>
          </section>

          {/* Section 3 */}
          <section className="glass rounded-2xl border border-white/5 p-6 md:p-8">
            <h2 className="text-xl font-bold text-white mb-4 flex items-center gap-2">
              <span className="text-blue-400">3.</span> Bảo mật tài khoản & Dữ liệu
            </h2>
            <p className="text-slate-400 text-sm leading-relaxed mb-4">
              Org-Chat ưu tiên lưu trữ cục bộ, nhưng giao tiếp với các nền tảng và dịch vụ ngoài khi người dùng bật kết nối. Phiên bản hiện tại chưa nghiệm thu bảo mật mạng.
            </p>
            <ul className="space-y-2 text-slate-400 text-sm">
              <li className="flex items-start gap-2"><span className="text-blue-400 mt-0.5">•</span>
                <span><strong className="text-white">Dữ liệu trong ứng dụng:</strong> Tin nhắn, danh bạ, CRM và cài đặt chủ yếu lưu trong cơ sở dữ liệu cục bộ; dịch vụ đã bật có thể nhận dữ liệu cần thiết.</span>
              </li>
              <li className="flex items-start gap-2"><span className="text-blue-400 mt-0.5">•</span>
                <span><strong className="text-white">Chặn backend tác giả gốc:</strong> Các đường tracking và chia sẻ cookie đã biết được vô hiệu hóa; việc xác minh toàn bộ lưu lượng mạng vẫn còn chờ nghiệm thu.</span>
              </li>
              <li className="flex items-start gap-2"><span className="text-blue-400 mt-0.5">•</span>
                <span><strong className="text-white">Phiên đăng nhập mới:</strong> Chỉ được lưu bằng kho mã hóa an toàn của hệ điều hành khi khả dụng. Dữ liệu phiên cũ không tự động chuyển đổi hoặc xóa.</span>
              </li>
              <li className="flex items-start gap-2"><span className="text-blue-400 mt-0.5">•</span>
                <span><strong className="text-white">Tin nhắn tự xoá trên Zalo:</strong> Khi hội thoại bật &quot;Tự xoá tin nhắn&quot;, Zalo xoá tin trên các thiết bị Zalo nhưng Org-Chat vẫn giữ bản đã lưu trên máy bạn (và trong bản sao lưu nếu có)</span>
              </li>
              <li className="flex items-start gap-2"><span className="text-blue-400 mt-0.5">•</span>
                <span><strong className="text-white">Sao lưu định kỳ:</strong> Khuyến nghị backup thư mục dữ liệu hàng tuần để phòng mất dữ liệu khi hỏng ổ cứng</span>
              </li>
            </ul>
          </section>

          {/* Section 4 */}
          <section className="glass rounded-2xl border border-white/5 p-6 md:p-8">
            <h2 className="text-xl font-bold text-white mb-4 flex items-center gap-2">
              <span className="text-blue-400">4.</span> Yêu cầu vận hành 24/7
            </h2>
            <p className="text-slate-400 text-sm leading-relaxed">
              Để các tính năng tự động hoá (Workflow, nhắn tin theo lịch, nhận tin nhắn thời gian thực) hoạt động liên tục,
              ứng dụng cần được <strong className="text-white">để chạy nền 24/7</strong> trên máy tính.
              Người dùng chịu trách nhiệm đảm bảo máy tính có nguồn điện ổn định và kết nối Internet.
              Việc tắt máy hoặc ngắt kết nối Internet sẽ làm gián đoạn các automation đang chạy.
            </p>
          </section>

          {/* Section 5 */}
          <section className="glass rounded-2xl border border-white/5 p-6 md:p-8">
            <h2 className="text-xl font-bold text-white mb-4 flex items-center gap-2">
              <span className="text-blue-400">5.</span> Tuyên bố miễn trách nhiệm
            </h2>
            <ul className="space-y-3 text-slate-400 text-sm">
              <li className="flex items-start gap-2"><span className="text-amber-400 mt-0.5 flex-shrink-0">⚠️</span>
                <span>Org-Chat là công cụ hỗ trợ. Người dùng <strong className="text-white">hoàn toàn chịu trách nhiệm</strong> về cách sử dụng phần mềm và tuân thủ pháp luật hiện hành.</span>
              </li>
              <li className="flex items-start gap-2"><span className="text-amber-400 mt-0.5 flex-shrink-0">⚠️</span>
                <span>Chúng tôi không chịu trách nhiệm nếu tài khoản Zalo của bạn bị Zalo hạn chế do sử dụng không đúng cách hoặc vi phạm điều khoản Zalo.</span>
              </li>
              <li className="flex items-start gap-2"><span className="text-amber-400 mt-0.5 flex-shrink-0">⚠️</span>
                <span>Dữ liệu lưu trên máy bạn là trách nhiệm của bạn. Hãy sao lưu định kỳ để tránh mất mát.</span>
              </li>
              <li className="flex items-start gap-2"><span className="text-amber-400 mt-0.5 flex-shrink-0">⚠️</span>
                <span>Phần mềm được cung cấp "nguyên trạng" (as-is). Chúng tôi không đảm bảo phần mềm hoạt động hoàn toàn không có lỗi trong mọi môi trường.</span>
              </li>
            </ul>
          </section>

          {/* Section 6 */}
          <section className="glass rounded-2xl border border-white/5 p-6 md:p-8">
            <h2 className="text-xl font-bold text-white mb-4 flex items-center gap-2">
              <span className="text-blue-400">6.</span> Kích hoạt & sử dụng
            </h2>
            <ul className="space-y-2 text-slate-400 text-sm">
              <li className="flex items-start gap-2"><span className="text-blue-400 mt-0.5">•</span>
                <span>Trong giai đoạn hiện tại, Org-Chat đang được mở để người dùng có thể kích hoạt và sử dụng mà không cần thao tác gia hạn thủ công trên giao diện công khai.</span>
              </li>
              <li className="flex items-start gap-2"><span className="text-blue-400 mt-0.5">•</span>
                <span>Tài khoản mới vẫn có thể được hệ thống ghi nhận dưới trạng thái <strong className="text-white">trial</strong> để phục vụ vận hành và theo dõi nội bộ.</span>
              </li>
              <li className="flex items-start gap-2"><span className="text-blue-400 mt-0.5">•</span>
                <span>Thông tin kích hoạt và trạng thái sử dụng có thể được cập nhật phục vụ mục đích hỗ trợ, đồng bộ thiết bị và theo dõi vận hành hệ thống.</span>
              </li>
              <li className="flex items-start gap-2"><span className="text-blue-400 mt-0.5">•</span>
                <span>Khi chính sách thương mại thay đổi trong tương lai, Org-Chat có thể cập nhật lại giao diện và điều khoản liên quan trước khi áp dụng công khai.</span>
              </li>
            </ul>
          </section>

          {/* Section 8 */}
          <section className="glass rounded-2xl border border-white/5 p-6 md:p-8">
            <h2 className="text-xl font-bold text-white mb-4 flex items-center gap-2">
              <span className="text-blue-400">8.</span> Liên hệ & Hỗ trợ
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="flex items-center gap-3 bg-gray-800/50 rounded-xl px-4 py-3">
                <span className="text-2xl">💬</span>
                <div>
                  <p className="text-white text-sm font-medium">Telegram hỗ trợ</p>
                  <span className="text-slate-400 text-sm">Org-Chat chưa cấu hình kênh hỗ trợ riêng</span>
                </div>
              </div>
            </div>
          </section>
        </div>
      </main>

      {/* Simple footer */}
      <footer className="border-t border-white/5 bg-[#060a18]">
        <div className="max-w-4xl mx-auto px-6 py-8 flex flex-col md:flex-row items-center justify-between gap-4 text-sm text-slate-600">
          <p>© {new Date().getFullYear()} Org-Chat. All rights reserved.</p>
          <div className="flex items-center gap-4">
            <Link to="/" className="hover:text-slate-400 transition-colors no-underline">Trang chủ</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}

