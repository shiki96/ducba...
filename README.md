# 📸 Đức Bà Snap — App Chụp, Chỉnh Ảnh & Giao Khách Qua QR (Tối ưu cho Samsung Galaxy A73)

Ứng dụng di động giúp thợ ảnh tại Nhà Thờ Đức Bà (và chụp dạo / sự kiện) kết nối máy ảnh **không dây (Wi-Fi FTP)** hoặc **có dây (USB-C OTG / Hot Folder)**, **làm mịn da + chỉnh màu theo bộ lọc Nhà Thờ Đức Bà bằng GPU WebGL2 siêu mượt 120Hz**, đẩy lên màn hình cho khách **tim ❤️ chọn ảnh**, và **quét QR tải ảnh ngay qua Wi-Fi Hotspot** (không tốn 4G, không cần cloud).

---

## 🚀 Cách chạy mượt nhất trực tiếp trên Samsung A73 (Không cần máy tính)

1. Cài **Termux** (tải từ F-Droid hoặc GitHub) trên Samsung A73.
2. Copy thư mục `ducba-snap` vào bộ nhớ điện thoại (ví dụ `/sdcard/ducba-snap` hoặc `~/ducba-snap`), mở Termux và chạy:
   ```bash
   bash scripts/start-termux.sh
   ```
3. Bật **Điểm phát Wi-Fi (Mobile Hotspot)** trên Samsung A73.
4. Mở Chrome trên Samsung A73 vào `http://localhost:3456` → bấm **"Cài đặt ứng dụng / Thêm vào Màn hình chính"** để dùng như app độc lập mượt 120Hz!

---

## 💻 Cách chạy thử trên Windows (hoặc dùng Laptop làm trạm trung gian)

```bash
npm run build
npm start
```
- Mở `http://localhost:3456` trên máy tính hoặc mở địa chỉ IP LAN (in ra ở terminal) trên Samsung A73.
- Nếu cắm máy ảnh vào laptop Windows bằng cáp USB (chế độ PTP/MTP), chạy thêm:
  ```powershell
  powershell -ExecutionPolicy Bypass -File scripts/tether-windows-wia.ps1
  ```

---

## 📡 Kết nối Máy Ảnh (Sony / Canon / Fujifilm / Nikon)

### 1. Không dây qua Wi-Fi FTP (Khuyên dùng)
- Cho máy ảnh kết nối vào **Hotspot của Samsung A73**.
- Trong menu máy ảnh, bật **FTP Auto Transfer**:
  - **Host/IP**: IP Hotspot hiện trong mục **Máy ảnh** của app (thường là `192.168.43.1`)
  - **Port**: `2121`
  - **Passive Mode (PASV)**: `ON`
  - **User**: `camera` · **Pass**: `1234`
- Bật **"Tự động áp màu & đẩy khách ngay khi chụp"** nếu muốn ảnh chụp xong tự mịn da + áp màu Đức Bà rồi nhảy thẳng sang điện thoại khách!

### 2. Có dây qua USB-C OTG / Đầu đọc thẻ nhớ
- Cắm cáp USB-C OTG hoặc đầu đọc thẻ vào Samsung A73 → bấm nút **USB/Máy** hoặc bật **Theo dõi thư mục DCIM** ngay trong tab **Có dây**.
- Nếu muốn đóng gói file `.apk` cài riêng với plugin **USB-C PTP/MTP Native**, xem hướng dẫn tại [android-native/README-ANDROID.md](android-native/README-ANDROID.md).

---

## 🎨 Bộ lọc tích hợp sẵn
- **Đức Bà Nắng Sớm**: Tôn đỏ gạch Nhà Thờ Đức Bà, da hồng hào sáng tự nhiên.
- **Đức Bà Nắng Chiều**: Vàng mật ong hoàng hôn, glow dịu.
- **Đức Bà Film 90s**: Vibe Kodak Portra Sài Gòn cổ điển, hạt film mịn.
- **Sài Gòn Trong Trẻo**: Sáng trong, trời xanh da mịn.
- **Bưu Điện & Gạch Cổ**: Trầm ấm điện ảnh, nổi khối gạch.
- **Sài Gòn Đen Trắng** & **Lưu Bộ Lọc Riêng** do bạn tự chỉnh.
