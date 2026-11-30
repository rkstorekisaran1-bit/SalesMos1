import base64
import json
import os
import tempfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from rapidocr_onnxruntime import RapidOCR

PORT = int(os.environ.get("PORT", "7860"))
OCR_SECRET = os.environ.get("OCR_SECRET", "").strip()
MAX_BYTES = 10 * 1024 * 1024

ocr_engine = RapidOCR()


class OcrHandler(BaseHTTPRequestHandler):
    def _send_json(self, status, payload):
        body = json.dumps(payload, ensure_ascii=True).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/" or self.path == "/health":
            self._send_json(200, {"ok": True, "engine": "rapidocr_onnxruntime"})
            return
        self._send_json(404, {"error": "Not found"})

    def do_POST(self):
        if self.path != "/ocr":
            self._send_json(404, {"error": "Not found"})
            return

        if OCR_SECRET and self.headers.get("X-OCR-Secret", "") != OCR_SECRET:
            self._send_json(401, {"error": "Unauthorized"})
            return

        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            self._send_json(400, {"error": "Invalid Content-Length"})
            return

        if length <= 0 or length > MAX_BYTES:
            self._send_json(413, {"error": "Payload size invalid"})
            return

        raw = self.rfile.read(length)
        try:
            data = json.loads(raw.decode("utf-8"))
            img_b64 = str(data.get("base64", "")).strip()
            if "," in img_b64:
                img_b64 = img_b64.split(",", 1)[1]
            img_bytes = base64.b64decode(img_b64)
        except Exception:
            self._send_json(400, {"error": "Invalid JSON or base64"})
            return

        tmp_path = None
        try:
            with tempfile.NamedTemporaryFile(suffix=".png", delete=False) as tmp:
                tmp.write(img_bytes)
                tmp_path = tmp.name

            result, _ = ocr_engine(tmp_path)
            lines = [
                str(item[1]).strip()
                for item in (result or [])
                if len(item) >= 2 and str(item[1]).strip()
            ]
            self._send_json(200, {"lines": lines, "rawText": "\n".join(lines)})
        except Exception:
            self._send_json(500, {"error": "OCR processing failed"})
        finally:
            if tmp_path and os.path.exists(tmp_path):
                try:
                    os.remove(tmp_path)
                except OSError:
                    pass


if __name__ == "__main__":
    server = ThreadingHTTPServer(("0.0.0.0", PORT), OcrHandler)
    print(f"RapidOCR server listening on port {PORT}")
    server.serve_forever()
