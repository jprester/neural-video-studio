"""CPU review aid. YuNet scores detection, not identity or perceptual quality."""
import json
import sys
import cv2
import numpy as np


def shape(points):
    """Nose and mouth corners in a coordinate system fixed to the eyes."""
    eyes = points[1] - points[0]
    scale = eyes @ eyes
    if scale < 9:
        return None
    x, y = eyes
    return (points[2:] - points[0]) @ np.array([[x, -y], [y, x]]) / scale


def check(video, model, count, padded):
    cap = cv2.VideoCapture(video)
    det = cv2.FaceDetectorYN.create(model, "", (384, 384), 0.6)
    rows, history = [], []
    try:
        for i in range(count):
            ok, frame = cap.read()
            if not ok:
                raise ValueError(f"{video} stopped at frame {i}")
            if padded:
                frame = frame[16:702]
            # Both test shots keep the lead in the central 30% of the frame.
            frame = cv2.resize(frame, (1280, 704), interpolation=cv2.INTER_AREA)
            top = 0 if count == 46 else 48
            _, faces = det.detect(frame[top:top + 384, 448:832].copy())
            score = jitter = None
            if faces is not None and len(faces) == 1:
                face = faces[0]
                score = float(face[-1])
                current = shape(face[4:14].reshape(5, 2))
            else:
                current = None
            history = (history + [current])[-3:]
            if len(history) == 3 and all(h is not None for h in history):
                a, b, c = history
                # Centered second difference. Do not bridge missing frames.
                rows[-1]["jitter"] = float(np.linalg.norm(a - 2*b + c, axis=1).mean())
            rows.append(dict(frame=i, confidence=score, jitter=jitter,
                             detections=0 if faces is None else len(faces)))
    finally:
        cap.release()
    return rows


if __name__ == "__main__":
    video, model, length, mode = sys.argv[1:]
    print(json.dumps(check(video, model, int(length), mode == "padded"), allow_nan=False))
