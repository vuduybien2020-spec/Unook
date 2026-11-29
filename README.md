# UNO Tết Online — TikTok LIVE

Web game UNO multiplayer tối đa 6 người/phòng, giao diện responsive cho Android.

## Chạy thử
1. Cài Node.js 18+.
2. Giải nén dự án.
3. Chạy `npm install`
4. Chạy `npm start`
5. Mở `http://localhost:3000`

## Đưa lên Railway
- Tạo project mới từ GitHub hoặc deploy thư mục này.
- Railway tự nhận `npm start`.
- Thêm biến môi trường `GIFT_WEBHOOK_TOKEN` (một chuỗi bí mật dài, tự tạo).
- Dùng domain Railway cấp để chia sẻ link.

## Luồng chơi
- Chủ LIVE tạo phòng; người chơi quét QR hoặc mở link và nhập mã phòng.
- Phòng nhận tối đa 6 người; chủ LIVE bấm BẮT ĐẦU khi đủ người.
- Mỗi người nhận 7 lá. Máy chủ kiểm tra lượt và bài hợp lệ.
- Bài đặc biệt: Cấm lượt, Đảo chiều, +2, Đổi màu, Đổi màu +4.
- Người chơi còn 1 lá bấm UNO. Người khác có thể bắt lỗi nếu họ chưa hô UNO.
- Hệ thống tự xác định người thắng.

## TikTok LIVE gift webhook
Endpoint: `POST /webhook/tiktok-gift`
Header: `x-gift-token: <GIFT_WEBHOOK_TOKEN>`
JSON:
```json
{
  "roomCode": "ABCDE",
  "username": "viewer_name",
  "giftName": "Rose"
}
```
Mọi loại quà đều được đưa vào hàng chờ, không lọc tên quà hay ngưỡng xu. Chủ LIVE xem hàng chờ trong giao diện và gửi lời mời người xem quét QR tham gia. Cần một nhà cung cấp/bridge sự kiện TikTok LIVE có quyền truy cập gift event để gọi endpoint này; TikTok không tự gọi endpoint này chỉ bằng cách deploy web game.

## Lưu ý phiên bản
Đây là bản MVP chạy được cho một server Node.js. Dùng HTTPS/domain công khai khi phát LIVE. Với môi trường production lớn hơn, nên bổ sung xác thực host, lưu trạng thái phòng, xử lý reconnect/resume, giới hạn tần suất và kiểm thử luật UNO theo bộ luật bạn chọn. Không dùng tiền cược hoặc quy đổi điểm thành tiền.


## Cập nhật giao diện và tương tác (bản cập nhật)
- Chọn avatar 12 con giáp khi tạo/tham gia phòng (emoji dự phòng, không cần tệp ảnh).
- Thanh công cụ biểu tượng: nhạc, âm thanh, pháo hoa, đặt lại điểm, bảng xếp hạng, trang chủ.
- Pháo hoa được phát tới tất cả người trong phòng qua Socket.IO.
- Chat nhanh gồm 5 câu; tin nhắn gần nhất hiện dưới avatar khoảng 3 giây.
- Đĩa trang trí bánh chưng/mứt dạng biểu tượng trên bàn; câu “Tết này chơi gì? UNO!!!”.
- QR và link mời được tải ngay sau khi tạo/tham gia phòng.
- Điểm thắng được cộng và chủ phòng có thể đặt lại điểm.

Lưu ý: ZIP nguồn người dùng gửi chỉ chứa package.json, server.js, README.md và public/index.html. Không có bộ ảnh chibi 12 con giáp, GIF chim én, ảnh đĩa bánh chưng/mứt hoặc tệp MP3. Bản cập nhật này dùng emoji/CSS dự phòng cho các hình trang trí; nút nhạc là nút giao diện nhưng chưa phát nhạc nền cho đến khi có tệp âm thanh.
