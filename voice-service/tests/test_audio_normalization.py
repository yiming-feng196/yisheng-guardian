import io
import sys
import tempfile
import unittest
import wave
from pathlib import Path
from unittest.mock import patch
import av
import numpy as np
from flask import Flask

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from audio_normalization import normalize, register_normalization


class AudioNormalizationTest(unittest.TestCase):
    def encode(self, path, seconds=2, container_format='adts'):
        with av.open(str(path), 'w', format=container_format) as container:
            stream = container.add_stream('aac', rate=16000)
            stream.layout = 'mono'
            values = (np.sin(np.arange(round(16000*seconds))*2*np.pi*440/16000)*0.2).astype('float32').reshape(1,-1)
            frame = av.AudioFrame.from_ndarray(values, format='fltp', layout='mono')
            frame.sample_rate = 16000
            for packet in stream.encode(frame): container.mux(packet)
            for packet in stream.encode(None): container.mux(packet)

    def test_actual_aac_and_m4a_decode_to_mono_pcm(self):
        with tempfile.TemporaryDirectory() as directory:
            for fmt, suffix in [('adts','aac'),('mp4','m4a')]:
                path=Path(directory)/('recording.'+suffix)
                self.encode(path, container_format=fmt)
                with wave.open(io.BytesIO(normalize(path))) as wav:
                    self.assertEqual((wav.getframerate(),wav.getnchannels(),wav.getsampwidth()),(16000,1,2))
                    self.assertTrue(1.9 < wav.getnframes()/16000 < 2.2)

    def test_fake_short_and_overlong_recordings_are_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            path=Path(directory)/'recording.aac'
            path.write_bytes(b'not a recording')
            with self.assertRaises(ValueError): normalize(path)
            self.encode(path, seconds=.1)
            with self.assertRaisesRegex(ValueError,'至少需要'): normalize(path)
            self.encode(path, seconds=2)
            with patch('audio_normalization.MAX_SAMPLES',16000):
                with self.assertRaisesRegex(ValueError,'不能超过'): normalize(path)

    def test_endpoint_restricts_paths_and_returns_real_wave(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory).resolve();path=root/'recording.aac';self.encode(path)
            app=Flask(__name__);register_normalization(app,root);client=app.test_client()
            self.assertEqual(client.post('/api/audio/normalize',json={'audio_path':__file__}).status_code,400)
            result=client.post('/api/audio/normalize',json={'audio_path':str(path)})
            self.assertEqual(result.status_code,200)
            self.assertEqual(result.data[:4],b'RIFF')
            self.assertEqual(result.headers['Cache-Control'],'no-store')

if __name__=='__main__': unittest.main()
