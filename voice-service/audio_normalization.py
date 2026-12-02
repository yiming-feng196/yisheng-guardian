"""Decode mobile AAC/M4A locally into bounded mono PCM WAV."""
import io
import wave
from pathlib import Path
import av

MAX_INPUT = 25 * 1024 * 1024
MAX_SAMPLES = 300 * 16000


def normalize(path):
    samples = 0
    pcm = bytearray()
    try:
        with av.open(str(path)) as container:
            if len(container.streams.audio) != 1 or container.streams.video:
                raise ValueError('需要单段音频文件')
            stream = container.streams.audio[0]
            resampler = av.AudioResampler(format='s16', layout='mono', rate=16000)

            def append(frames):
                nonlocal samples
                for frame in frames:
                    samples += frame.samples
                    if samples > MAX_SAMPLES:
                        raise ValueError('录音不能超过 5 分钟')
                    pcm.extend(frame.to_ndarray().tobytes())

            for frame in container.decode(stream):
                append(resampler.resample(frame))
            append(resampler.resample(None))
    except ValueError:
        raise
    except Exception as error:
        raise ValueError('无法解码这段录音，请重新录制') from error
    if samples < 16000:
        raise ValueError('录音至少需要 1 秒')
    output = io.BytesIO()
    with wave.open(output, 'wb') as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(16000)
        wav.writeframes(pcm)
    return output.getvalue()


def register_normalization(app, audio_root):
    from flask import jsonify, request, send_file
    from threading import BoundedSemaphore
    slots = BoundedSemaphore(2)

    @app.post('/api/audio/normalize')
    def normalize_audio():
        data = request.get_json(silent=True)
        if not isinstance(data, dict) or not isinstance(data.get('audio_path'), str):
            return jsonify(message='缺少录音路径'), 400
        path = Path(data['audio_path']).resolve()
        if not path.is_relative_to(audio_root) or not path.is_file() or path.stat().st_size > MAX_INPUT:
            return jsonify(message='无效的录音文件'), 400
        if not slots.acquire(blocking=False):
            return jsonify(message='录音格式处理繁忙，请稍后重试'), 429
        try:
            response = send_file(io.BytesIO(normalize(path)), mimetype='audio/wav')
            response.headers['Cache-Control'] = 'no-store'
            return response
        except ValueError as error:
            return jsonify(message=str(error)), 422
        finally:
            slots.release()
