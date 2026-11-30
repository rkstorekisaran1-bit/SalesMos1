import json
import sys
from rapidocr_onnxruntime import RapidOCR

def main():
    if len(sys.argv) < 2:
        print(json.dumps({"error": "Image path required"}))
        sys.exit(1)

    img_path = sys.argv[1]
    ocr = RapidOCR()
    result, _ = ocr(img_path)
    lines = [str(item[1]).strip() for item in (result or []) if len(item) >= 2 and str(item[1]).strip()]
    print(json.dumps({"lines": lines}, ensure_ascii=True))

if __name__ == "__main__":
    main()
