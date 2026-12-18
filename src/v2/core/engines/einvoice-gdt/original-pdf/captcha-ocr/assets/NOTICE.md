# ddddocr-common-old.onnx

- Nguồn: file `common_old.onnx` trong gói Python `ddddocr` 1.6.1 (https://github.com/sml2h3/ddddocr).
- Giấy phép: MIT, Copyright (c) sml2h3.
- SHA-256: `b8f2ad9cbc1f2e3922a6cb9459e30824e7e2467f3fb4fd61420640e34ea0bf68`.
- Dùng cho `DigitCaptchaOcrService` đọc captcha 4 chữ số của cổng tra cứu VinFast. Chỉ giữ chỉ số của 10 chữ số trong bộ ký tự (`captcha-image.helper.ts`), không cần file charset.
- Nest copy file này vào `dist/` qua `nest-cli.json` (`**/*.onnx`).
