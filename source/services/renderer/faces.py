"""Optional offline framing hints. Return only the largest face box per frame."""
import json
import sys
import cv2
import numpy as np

cv2.setNumThreads(1)
cascade = cv2.CascadeClassifier(cv2.data.haarcascades + 'haarcascade_frontalface_default.xml')
frames = np.fromfile(sys.argv[1], dtype=np.uint8).reshape(-1, 284, 160)
def detect(frame):
    boxes = cascade.detectMultiScale(cv2.equalizeHist(frame), 1.12, 5, minSize=(48, 48))
    if len(boxes):
        x, y, w, h = map(int, max(boxes, key=lambda b: b[2]))
        return [round((x+w/2)/160, 3), round((y+h/2)/284, 3), round(w/160, 3)]
print(json.dumps([detect(frame) for frame in frames]))
