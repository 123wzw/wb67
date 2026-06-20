import numpy as np
from scipy import signal
import base64


class VoiceProcessor:
    def __init__(self, sample_rate=44100):
        self.sample_rate = sample_rate
        self.pitch_shift = 4.0
        self.formant_shift = 1.2
        self.robot_mode = False
        self.echo_enabled = True
        self.chorus_enabled = True
        self._echo_buffer = np.zeros(0, dtype=np.float64)
        self._chorus_phase = 0.0
        self._last_pitch_config = None
        self._pitch_cache = {}

        self._silence_threshold = 0.003
        self._fast_echo_buffer = np.zeros(0, dtype=np.float64)
        self._fast_chorus_phase = 0.0

    def set_config(self, config):
        if 'pitch_shift' in config:
            self.pitch_shift = float(config['pitch_shift'])
        if 'formant_shift' in config:
            self.formant_shift = float(config['formant_shift'])
        if 'robot_mode' in config:
            self.robot_mode = bool(config['robot_mode'])
        if 'echo_enabled' in config:
            self.echo_enabled = bool(config['echo_enabled'])
        if 'chorus_enabled' in config:
            self.chorus_enabled = bool(config['chorus_enabled'])

    def decode_audio(self, audio_b64):
        audio_bytes = base64.b64decode(audio_b64)
        raw = np.frombuffer(audio_bytes, dtype=np.float32)
        return raw.copy()

    def encode_audio(self, audio_data):
        audio_bytes = audio_data.astype(np.float32).tobytes()
        return base64.b64encode(audio_bytes).decode('ascii')

    def _quick_energy(self, audio):
        if len(audio) == 0:
            return 0.0
        step = max(1, len(audio) // 256)
        rms = np.sqrt(np.mean(audio[::step].astype(np.float64) ** 2))
        return float(rms)

    def process_fast(self, audio_data):
        try:
            if len(audio_data) == 0:
                return audio_data

            audio = audio_data.astype(np.float64)
            energy = self._quick_energy(audio)

            if energy < self._silence_threshold:
                audio *= max(0.0, energy / (self._silence_threshold + 1e-8))
                return audio.astype(np.float32)

            peak = np.max(np.abs(audio))
            if peak > 1e-8:
                audio = audio / peak

            audio = self._fast_pitch_shift(audio, self.pitch_shift)

            if self.robot_mode:
                audio = self._fast_robotize(audio)

            if self.echo_enabled:
                audio = self._fast_echo(audio)

            if self.chorus_enabled:
                audio = self._fast_chorus(audio)

            audio = self._fast_soft_clip(audio)

            peak_out = np.max(np.abs(audio))
            if peak_out > 1e-8:
                audio = audio / peak_out * 0.9

            return audio.astype(np.float32)

        except Exception as e:
            return audio_data.astype(np.float32)

    def process_audio(self, audio_data):
        try:
            if len(audio_data) == 0:
                return audio_data

            audio = audio_data.astype(np.float64)
            energy = self._quick_energy(audio)

            if energy < self._silence_threshold:
                audio *= max(0.0, energy / (self._silence_threshold + 1e-8))
                return audio.astype(np.float32)

            peak = np.max(np.abs(audio))
            if peak > 1e-8:
                audio = audio / peak

            audio = self._shift_pitch(audio, self.pitch_shift)
            audio = self._adjust_formants(audio, self.formant_shift)

            if self.robot_mode:
                audio = self._apply_robotize(audio)
            if self.echo_enabled:
                audio = self._apply_echo(audio)
            if self.chorus_enabled:
                audio = self._apply_chorus(audio)

            audio = self._soft_clip(audio)

            peak_out = np.max(np.abs(audio))
            if peak_out > 1e-8:
                audio = audio / peak_out * 0.95

            return audio.astype(np.float32)

        except Exception as e:
            return audio_data

    def _fast_pitch_shift(self, audio, n_semitones):
        if abs(n_semitones) < 0.01:
            return audio

        n_samples = len(audio)
        if n_samples < 32:
            return audio

        freq_ratio = 2 ** (n_semitones / 12.0)
        new_len = int(n_samples / freq_ratio)

        if new_len < 4:
            return audio

        orig_x = np.arange(n_samples)
        new_x = np.linspace(0, n_samples - 1, new_len)

        x0 = np.floor(new_x).astype(np.int32)
        x1 = np.minimum(x0 + 1, n_samples - 1)
        frac = (new_x - x0).astype(np.float64)

        shifted = audio[x0] * (1 - frac) + audio[x1] * frac

        if new_len != n_samples:
            out_x = np.linspace(0, new_len - 1, n_samples)
            ox0 = np.floor(out_x).astype(np.int32)
            ox1 = np.minimum(ox0 + 1, new_len - 1)
            ofrac = (out_x - ox0).astype(np.float64)
            output = shifted[ox0] * (1 - ofrac) + shifted[ox1] * ofrac
            return output

        return shifted

    def _shift_pitch(self, audio, n_semitones):
        if abs(n_semitones) < 0.01:
            return audio

        n_samples = len(audio)
        freq_ratio = 2 ** (n_semitones / 12.0)

        window_size = min(1024, max(256, n_samples // 8))
        hop = window_size // 4

        orig_time = np.arange(n_samples)
        new_time = np.arange(0, n_samples, 1.0 / freq_ratio)

        if len(new_time) < n_samples:
            padding = n_samples - len(new_time)
            if padding > 0:
                tail = np.linspace(new_time[-1] if len(new_time) > 0 else 0, n_samples - 1, padding)
                new_time = np.concatenate([new_time, tail])
        elif len(new_time) > n_samples:
            new_time = new_time[:n_samples]

        new_time = np.clip(new_time, 0, n_samples - 1)
        idx = np.floor(new_time).astype(np.int32)
        frac = (new_time - idx).astype(np.float64)
        idx_next = np.minimum(idx + 1, n_samples - 1)

        stretched = audio[idx] * (1 - frac) + audio[idx_next] * frac

        orig_x = np.linspace(0, 1, len(stretched), dtype=np.float64)
        target_x = np.linspace(0, 1, n_samples, dtype=np.float64)
        output = np.interp(target_x, orig_x, stretched)

        return output

    def _adjust_formants(self, audio, shift_factor):
        if abs(shift_factor - 1.0) < 0.01:
            return audio

        n = len(audio)
        if n < 32:
            return audio

        fft_size = 1 << (max(512, n * 2) - 1).bit_length()

        spectrum = np.fft.rfft(audio, fft_size)
        n_bins = len(spectrum)
        new_spectrum = np.zeros(n_bins, dtype=np.complex128)

        max_bin = n_bins - 1
        gain = 1.0 / np.sqrt(shift_factor)

        src_bins = np.arange(n_bins)
        target_bins = np.floor(src_bins * shift_factor).astype(np.int32)

        valid = target_bins <= max_bin
        src_valid = src_bins[valid]
        tgt_valid = target_bins[valid]

        for s, t in zip(src_valid, tgt_valid):
            new_spectrum[t] += spectrum[s] * gain

        output = np.fft.irfft(new_spectrum, fft_size)
        return output[:n]

    def _fast_robotize(self, audio):
        n = len(audio)
        if n < 64:
            return audio

        fft_size = 1 << (max(256, n) - 1).bit_length()
        spectrum = np.fft.rfft(audio, fft_size)
        magnitude = np.abs(spectrum)
        output = np.fft.irfft(magnitude.astype(np.complex128), fft_size)
        return output[:n]

    def _apply_robotize(self, audio):
        n = len(audio)
        if n < 32:
            return audio
        fft_size = 1 << (max(512, n) - 1).bit_length()
        spectrum = np.fft.rfft(audio, fft_size)
        magnitude = np.abs(spectrum)
        output = np.fft.irfft(magnitude.astype(np.complex128), fft_size)
        return output[:n]

    def _fast_echo(self, audio, delay_ms=120, decay=0.3):
        n = len(audio)
        delay_samples = int(self.sample_rate * delay_ms / 1000.0)
        if delay_samples <= 0:
            return audio

        output = np.zeros(n, dtype=np.float64)
        output[:] = audio

        if delay_samples < n:
            output[delay_samples:] += audio[:n - delay_samples] * decay

        if len(self._fast_echo_buffer) >= delay_samples:
            overlap = min(delay_samples, n)
            output[:overlap] += self._fast_echo_buffer[:overlap] * decay * 0.5
            self._fast_echo_buffer = np.concatenate([
                self._fast_echo_buffer[overlap:],
                audio[-delay_samples:] * decay
            ]) if n >= delay_samples else audio[-n:] * decay
        else:
            self._fast_echo_buffer = audio[-min(n, delay_samples):] * decay

        return output

    def _apply_echo(self, audio, delay_ms=150, decay=0.35):
        n = len(audio)
        delay_samples = int(self.sample_rate * delay_ms / 1000.0)
        if delay_samples <= 0:
            return audio

        output = np.zeros(n, dtype=np.float64)
        output[:] = audio

        max_taps = min(3, n // delay_samples)
        for i in range(1, max_taps + 1):
            start = delay_samples * i
            if start >= n:
                break
            end = n
            gain = decay ** i
            output[start:end] += audio[:n - start] * gain

        if len(self._echo_buffer) > 0:
            overlap = min(len(self._echo_buffer), n)
            output[:overlap] += self._echo_buffer[:overlap] * 0.2

        tail_len = min(delay_samples * 2, n)
        self._echo_buffer = audio[-tail_len:] * 0.2 if n >= tail_len else audio * 0.2

        return output

    def _fast_chorus(self, audio, depth_ms=20, rate=1.0, mix=0.35):
        n = len(audio)
        if n < 4:
            return audio

        self._fast_chorus_phase = (self._fast_chorus_phase + 0.1) % (2 * np.pi)
        lfo_val = np.sin(self._fast_chorus_phase)
        delay_samples = int((depth_ms / 1000.0 * self.sample_rate) * (0.5 + 0.5 * lfo_val))
        delay_samples = max(1, min(delay_samples, n // 2))

        delayed = np.zeros(n, dtype=np.float64)
        delayed[delay_samples:] = audio[:n - delay_samples]
        output = audio * (1 - mix) + delayed * mix

        return output

    def _apply_chorus(self, audio, depth_ms=30, rate=0.8, mix=0.4):
        n = len(audio)
        if n < 4:
            return audio

        t = np.arange(n) / self.sample_rate
        self._chorus_phase = (self._chorus_phase + 0.05) % (2 * np.pi)

        lfo = np.sin(2 * np.pi * rate * t + self._chorus_phase)
        depth_samples = depth_ms / 1000.0 * self.sample_rate
        delay_samples = depth_samples * (0.5 + 0.5 * lfo)

        idx = np.arange(n) - delay_samples
        idx_clamped = np.clip(idx, 0, n - 1)
        idx_floor = np.floor(idx_clamped).astype(np.int32)
        frac = (idx_clamped - idx_floor).astype(np.float64)
        idx_ceil = np.minimum(idx_floor + 1, n - 1)

        delayed = audio[idx_floor] * (1 - frac) + audio[idx_ceil] * frac
        output = audio * (1 - mix) + delayed * mix

        return output

    def _fast_soft_clip(self, audio, threshold=0.85):
        peak = np.max(np.abs(audio))
        if peak <= threshold:
            return audio
        scale = threshold / peak
        return audio * scale

    def _soft_clip(self, audio, threshold=0.9):
        mask = np.abs(audio) > threshold
        if not np.any(mask):
            return audio
        result = audio.copy()
        excess = np.abs(audio[mask]) - threshold
        result[mask] = np.sign(audio[mask]) * (threshold + (1 - threshold) * np.tanh(excess / (1 - threshold)))
        return result

    def extract_energy(self, audio):
        if len(audio) == 0:
            return 0.0
        rms = np.sqrt(np.mean(audio.astype(np.float64) ** 2))
        return float(min(1.0, rms * 3.0))
