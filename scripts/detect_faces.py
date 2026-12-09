"""
Face detection on sampled frames (OpenCV YuNet). Used to find the streamer's
facecam for the stacked "stream" layout, and to aim crops at faces.

Usage: python detect_faces.py frame1.jpg frame2.jpg ...
Prints one JSON object: {"frames": [{"w":..,"h":..,"faces":[[x,y,w,h,score],...]}, ...]}
Coordinates are normalised to 0..1.
"""
import json
import os
import sys

import cv2

MODEL = os.path.join(os.path.dirname(os.path.abspath(__file__)), "models", "face_detection_yunet_2023mar.onnx")


def main():
    det = None
    out = []
    for path in sys.argv[1:]:
        img = cv2.imread(path)
        if img is None:
            out.append({"w": 0, "h": 0, "faces": []})
            continue
        h, w = img.shape[:2]
        if det is None:
            det = cv2.FaceDetectorYN.create(MODEL, "", (w, h), score_threshold=0.6, nms_threshold=0.3, top_k=50)
        det.setInputSize((w, h))
        _, faces = det.detect(img)
        found = []
        if faces is not None:
            for f in faces:
                x, y, fw, fh, score = float(f[0]), float(f[1]), float(f[2]), float(f[3]), float(f[14])
                if fw < 12 or fh < 12:
                    continue
                found.append([round(x / w, 4), round(y / h, 4), round(fw / w, 4), round(fh / h, 4), round(score, 3)])
        out.append({"w": w, "h": h, "faces": found})
    sys.stdout.write(json.dumps({"frames": out}))


if __name__ == "__main__":
    main()
