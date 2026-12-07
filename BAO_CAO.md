# Báo cáo thực hành Lab 6

Ngày thực hành: 07/12/2026. Họ tên, MSSV: người học bổ sung.

## Kết quả thực tế

- Sample API có đủ GET danh sách/chi tiết, POST, PUT, DELETE, search và debug.
- Newman: 5/5 requests, 12/12 assertions thành công. Xem `newman-report.json` và `pipeline.log`.
- ZAP 2.17.1: hoàn tất spider, active scan và passive scan; 9 loại cảnh báo, 36 bản ghi theo URL. Có Reflected XSS và DOM Based XSS mức High. DOM Based XSS là kết quả scanner cần xác minh thêm, không thay thế bằng chứng khai thác thủ công.
- SonarQube 9.9.8: phân tích thành công, 0 bugs, 0 vulnerabilities, 0 code smells, 2 security hotspots, 0% duplication; Quality Gate OK. Hotspots: CORS mở rộng và lộ fingerprint Express. Xem các file `sonar-*.json`.
- CI: chạy đủ 4 stages, exit code 0; dòng cuối `pipeline.log` xác nhận hoàn tất. Quality Gate OK không có nghĩa API không có lỗ hổng.

## Bảng so sánh

| Tiêu chí | Postman/Newman | OWASP ZAP | SonarQube |
|---|---|---|---|
| Loại | Functional test | DAST | SAST |
| Chạy ứng dụng | Có | Có | Không cần chạy ứng dụng |
| Cần source code | Không | Không | Có |
| Phát hiện | Sai status/contract/logic API | Lỗ hổng runtime, XSS, headers | Pattern mã nguồn và hotspots |
| Vị trí CI | Sau khi API sẵn sàng | Trên môi trường test đã triển khai | Sớm trong CI |
| Tự động hóa | Newman CLI | ZAP API | SonarScanner |
| Kết quả lần chạy | 12 assertions pass, 0 fail | 9 loại cảnh báo | 2 hotspots, 0 bugs/code smells/vulnerabilities |

## Cảnh báo ZAP

| Loại | Mức độ | Số bản ghi |
|---|---|---:|
| Cross Site Scripting (Reflected) | High | 1 |
| Cross Site Scripting (DOM Based) | High | 1 |
| Content Security Policy Header Not Set | Medium | 1 |
| Cross-Domain Misconfiguration | Medium | 7 |
| CSP: Failure to Define Directive with No Fallback | Medium | 2 |
| Missing Anti-clickjacking Header | Medium | 1 |
| Server Leaks Information via X-Powered-By | Low | 7 |
| X-Content-Type-Options Header Missing | Low | 4 |
| User Agent Fuzzer | Informational | 12 |

## Giải thích và khuyến nghị

`/api/search` chèn trực tiếp query vào HTML, tạo Reflected XSS. Dùng JSON hoặc escape HTML theo ngữ cảnh. PUT cho phép mass assignment: chỉ cho phép cập nhật name, age, grade và kiểm tra kiểu/ràng buộc. `/api/debug` trả biến môi trường: loại bỏ khỏi môi trường triển khai. Khi chạy CI, tiến trình API chỉ nhận môi trường tối thiểu, không kế thừa token SonarQube. Cần giới hạn CORS, bổ sung security headers và validation.

Sample dùng mảng trong RAM, không có câu SQL, vì vậy không kết luận có SQL Injection. Không có cookie nên không mặc định báo Cookie No HttpOnly. Các con số trong hướng dẫn chỉ là minh họa; phân tích thực tế có thể không có bugs/code smells.

API JSON không có liên kết nên spider từ `/` không tự tìm mọi endpoint. CI seed từng URL trước khi scan. ZAP trong Docker dùng `host.docker.internal:3000` để truy cập API trên Windows. SonarQube dùng cổng 9001, ZAP dùng 8090 để tránh dịch vụ Lab7.

## Cách chạy lại

1. Chạy `npm ci` trong thư mục này.
2. Khởi động container `lab6-sonarqube-isolated` và `lab6-zap`; đợi SonarQube UP.
3. Tạo token SonarQube mới và đặt biến môi trường `SONAR_TOKEN`. Không ghi token vào mã nguồn hoặc nộp bài.
4. Nếu scanner npm lỗi đường dẫn có dấu cách trên Windows, đặt `SONAR_SCANNER_JAR` tới file JAR SonarScanner đã tải trong thư mục `.sonar/native-sonar-scanner` của tài khoản Windows.
5. Chạy `node ci-test.cjs` hoặc `bash ci-test.sh`. CI tự khởi động và dừng API; cổng 3000 cần trống.

SonarQube: http://127.0.0.1:9001/dashboard?id=devops-lab6 . Tài khoản local ban đầu admin/admin; giao diện yêu cầu người dùng đổi mật khẩu ở lần đăng nhập đầu. Báo cáo API đã xuất đầy đủ nhưng chưa có ảnh dashboard/issues vì bước đổi mật khẩu này chưa hoàn tất. ZAP chạy headless, báo cáo HTML thay cho ảnh tab Alerts. Chưa tạo ảnh minh chứng Newman/bảng so sánh. Không có ảnh chụp giả.

Source có lỗ hổng có chủ đích để học. Không triển khai API này lên Internet. Pipeline hiện báo lỗi khi công cụ/test thất bại; không chặn chỉ vì phát hiện lỗ hổng trên sample cố ý có lỗi. Cần thêm security gate cho ứng dụng thực.

## Trạng thái máy

Docker đã được khởi động lại để sửa lỗi `no route to host` sau khi người dùng đồng ý. Jenkins, SonarQube, Nexus của Lab7 đã được khởi động lại. API mẫu được CI dừng sau khi hoàn tất. Các container và image Lab6 còn trên máy để xem kết quả/chạy lại.
