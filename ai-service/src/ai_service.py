import asyncio
import json
import time
import numpy as np
from collections import deque
from voice_processor import VoiceProcessor

MSG_TYPES = {
    'AUDIO_CHUNK': 'audio_chunk',
    'PROCESSED_AUDIO': 'processed_audio',
    'FACE_DATA': 'face_data',
    'AI_REGISTER': 'ai_register',
    'AI_ASSIGN': 'ai_assign',
    'AI_READY': 'ai_ready',
    'BACKPRESSURE': 'backpressure',
    'SETTINGS_UPDATE': 'settings_update',
    'SETTINGS_ACK': 'settings_ack',
    'SCRIPT_CHUNK': 'script_chunk',
    'SCRIPT_COMPLETE': 'script_complete',
    'ERROR': 'error'
}


class SmartAudioQueue:
    def __init__(self, maxsize=60):
        self._queue = deque(maxlen=maxsize)
        self._lock = asyncio.Lock()
        self._not_empty = asyncio.Event()
        self._dropped_count = 0
        self._total_received = 0

    async def put(self, item, timeout=None):
        async with self._lock:
            self._total_received += 1
            energy = item.get('metadata', {}).get('energy', 0)

            if len(self._queue) >= self._queue.maxlen:
                drop_idx = 0
                min_energy = float('inf')
                for i, existing in enumerate(self._queue):
                    e = existing.get('metadata', {}).get('energy', 0.5)
                    if e < min_energy:
                        min_energy = e
                        drop_idx = i
                        if e < 0.01:
                            break

                dropped = self._queue[drop_idx]
                self._queue.remove(dropped)
                self._dropped_count += 1

            self._queue.append(item)
            self._not_empty.set()

    async def get(self, timeout=None):
        while True:
            async with self._lock:
                if len(self._queue) > 0:
                    item = self._queue.popleft()
                    if len(self._queue) == 0:
                        self._not_empty.clear()
                    return item

            try:
                await asyncio.wait_for(self._not_empty.wait(), timeout=timeout)
            except asyncio.TimeoutError:
                raise

    def qsize(self):
        return len(self._queue)

    def get_stats(self):
        return {
            'size': len(self._queue),
            'max_size': self._queue.maxlen,
            'dropped': self._dropped_count,
            'total': self._total_received,
            'utilization': len(self._queue) / self._queue.maxlen if self._queue.maxlen > 0 else 0
        }


class AINodeService:
    def __init__(self, gateway_url="ws://localhost:3000/ws/ai", sample_rate=44100):
        self.gateway_url = gateway_url
        self.sample_rate = sample_rate
        self.voice_processor = VoiceProcessor(sample_rate=sample_rate)
        self.websocket = None
        self.session_id = None
        self.running = False

        self.processing_stats = {
            'chunks_processed': 0,
            'chunks_dropped': 0,
            'total_latency_ms': 0.0,
            'last_latency_ms': 0.0,
            'max_latency_ms': 0.0,
            'timeouts': 0,
            'thread_uses': 0
        }

        self._processing_queue = SmartAudioQueue(maxsize=60)
        self._send_queue = SmartAudioQueue(maxsize=60)
        self._ws_send_lock = asyncio.Lock()
        self._processing_thread_pool = None
        self._last_backpressure_report = 0

        self._target_latency_ms = 50.0
        self._processing_timeout_ms = 200.0
        self._stress_mode = False
        self._fast_path_ratio = 0.0

    async def connect(self):
        import websockets
        try:
            print(f"[AINodeService] Connecting to gateway: {self.gateway_url}")
            self.websocket = await websockets.connect(
                self.gateway_url,
                ping_interval=30,
                ping_timeout=20,
                max_size=10 * 1024 * 1024,
                close_timeout=10
            )
            self.running = True
            print("[AINodeService] Connected to gateway")
            await self._register()
        except Exception as e:
            print(f"[AINodeService] Connection failed: {e}")
            raise

    async def _register(self):
        register_msg = {
            'type': MSG_TYPES['AI_REGISTER'],
            'aiType': 'voice_changer',
            'capabilities': {
                'pitchShift': True,
                'formantShift': True,
                'robotVoice': True,
                'echo': True,
                'chorus': True,
                'fastPath': True,
                'backpressure': True,
                'sampleRates': [16000, 22050, 44100, 48000],
                'maxBufferSize': 16384,
                'targetLatencyMs': self._target_latency_ms
            },
            'version': '1.1.0-optimized',
            'timestamp': int(time.time() * 1000)
        }
        await self._send_raw(register_msg)
        print("[AINodeService] Registration sent (optimized version)")

    async def _send_raw(self, msg_dict):
        if self.websocket is None or self.websocket.closed:
            return False
        async with self._ws_send_lock:
            try:
                await asyncio.wait_for(
                    self.websocket.send(json.dumps(msg_dict)),
                    timeout=2.0
                )
                return True
            except Exception as e:
                print(f"[AINodeService] Send error: {e}")
                return False

    async def start(self):
        await self.connect()

        recv_task = asyncio.create_task(self._receive_loop())
        process_task = asyncio.create_task(self._processing_loop())
        send_task = asyncio.create_task(self._send_loop())
        stats_task = asyncio.create_task(self._stats_reporter())
        watchdog_task = asyncio.create_task(self._watchdog_loop())

        try:
            await asyncio.gather(recv_task, process_task, send_task, stats_task, watchdog_task)
        except asyncio.CancelledError:
            pass
        finally:
            self.running = False
            await self.disconnect()

    async def _receive_loop(self):
        try:
            async for raw_msg in self.websocket:
                try:
                    msg = json.loads(raw_msg)
                    await self._handle_message(msg)
                except json.JSONDecodeError:
                    print("[AINodeService] Invalid JSON received")
                except Exception as e:
                    print(f"[AINodeService] Message handling error: {e}")
                await asyncio.sleep(0)
        except Exception as e:
            print(f"[AINodeService] Receive loop exited: {e}")
            self.running = False

    async def _handle_message(self, msg):
        msg_type = msg.get('type', '')

        if msg_type == MSG_TYPES['AI_REGISTER']:
            status = msg.get('status', 'unknown')
            print(f"[AINodeService] Registration status: {status}")

        elif msg_type == MSG_TYPES['AI_ASSIGN']:
            self.session_id = msg.get('sessionId')
            config = msg.get('config', {})
            self.voice_processor.set_config(config)
            print(f"[AINodeService] Assigned to session: {self.session_id}")

            await self._send_raw({
                'type': MSG_TYPES['AI_READY'],
                'sessionId': self.session_id,
                'timestamp': int(time.time() * 1000)
            })

        elif msg_type == MSG_TYPES['AUDIO_CHUNK']:
            try:
                await self._processing_queue.put(msg, timeout=0.05)
            except asyncio.TimeoutError:
                self.processing_stats['chunks_dropped'] += 1

        elif msg_type == MSG_TYPES['SETTINGS_UPDATE']:
            config = msg.get('config', {})
            self.voice_processor.set_config(config)
            print(f"[AINodeService] Settings updated: {list(config.keys())}")
            await self._send_raw({
                'type': MSG_TYPES['SETTINGS_ACK'],
                'sessionId': self.session_id,
                'config': config,
                'timestamp': int(time.time() * 1000)
            })

        elif msg_type == MSG_TYPES['SCRIPT_CHUNK']:
            try:
                await self._processing_queue.put(msg, timeout=0.05)
            except asyncio.TimeoutError:
                pass

        elif msg_type == MSG_TYPES['FACE_DATA']:
            pass

        elif msg_type == MSG_TYPES['ERROR']:
            print(f"[AINodeService] Gateway error: {msg.get('message', '')}")

    async def _processing_loop(self):
        while self.running:
            try:
                msg = await asyncio.wait_for(
                    self._processing_queue.get(),
                    timeout=0.5
                )

                q_stats = self._processing_queue.get_stats()
                if q_stats['utilization'] > 0.7:
                    self._stress_mode = True
                    self._fast_path_ratio = min(1.0, (q_stats['utilization'] - 0.7) * 3.33)
                elif q_stats['utilization'] < 0.3:
                    self._stress_mode = False
                    self._fast_path_ratio = max(0.0, self._fast_path_ratio - 0.1)

                if q_stats['utilization'] > 0.6:
                    await self._report_backpressure(q_stats)

                t_start = time.perf_counter()

                audio_b64 = msg.get('data', '')
                timestamp = msg.get('timestamp', 0)

                try:
                    use_fast_path = self._stress_mode and (np.random.random() < self._fast_path_ratio)

                    result = await asyncio.wait_for(
                        self._process_in_thread(audio_b64, use_fast_path),
                        timeout=self._processing_timeout_ms / 1000.0
                    )

                    processed_b64, energy, latency_ms = result

                    self.processing_stats['chunks_processed'] += 1
                    self.processing_stats['total_latency_ms'] += latency_ms
                    self.processing_stats['last_latency_ms'] = latency_ms
                    self.processing_stats['max_latency_ms'] = max(
                        self.processing_stats['max_latency_ms'], latency_ms
                    )
                    self.processing_stats['thread_uses'] += 1

                    out_msg = {
                        'type': MSG_TYPES['PROCESSED_AUDIO'],
                        'sessionId': self.session_id or msg.get('sessionId'),
                        'data': processed_b64,
                        'timestamp': timestamp,
                        'processedAt': int(time.time() * 1000),
                        'metadata': {
                            'energy': energy,
                            'processingLatencyMs': round(latency_ms, 2),
                            'chunkSize': len(result[0]) if isinstance(result[0], (bytes, str)) else 0,
                            'fastPath': use_fast_path,
                            'queueSize': q_stats['size']
                        }
                    }

                    try:
                        await self._send_queue.put(out_msg, timeout=0.05)
                    except asyncio.TimeoutError:
                        pass

                except asyncio.TimeoutError:
                    self.processing_stats['timeouts'] += 1
                    if self.processing_stats['timeouts'] % 10 == 0:
                        print(
                            f"[AINodeService] Processing timed out {self.processing_stats['timeouts']}x, "
                            f"consider lowering sample rate or buffer size"
                        )
                    self._fast_path_ratio = min(1.0, self._fast_path_ratio + 0.1)

                except Exception as e:
                    print(f"[AINodeService] Audio processing error: {e}")

                await asyncio.sleep(0)

            except asyncio.TimeoutError:
                continue
            except asyncio.CancelledError:
                break
            except Exception as e:
                print(f"[AINodeService] Processing loop error: {e}")
                await asyncio.sleep(0.01)

    async def _process_in_thread(self, audio_b64, use_fast_path=False):
        def _do_process():
            t0 = time.perf_counter()
            try:
                audio_raw = self.voice_processor.decode_audio(audio_b64)
                if use_fast_path:
                    processed = self.voice_processor.process_fast(audio_raw)
                else:
                    processed = self.voice_processor.process_audio(audio_raw)
                processed_b64 = self.voice_processor.encode_audio(processed)
                energy = self.voice_processor.extract_energy(processed)
                t1 = time.perf_counter()
                return processed_b64, energy, (t1 - t0) * 1000
            except Exception as e:
                print(f"[AINodeService] Thread process error: {e}")
                return audio_b64, 0.0, (time.perf_counter() - t0) * 1000

        return await asyncio.to_thread(_do_process)

    async def _send_loop(self):
        while self.running:
            try:
                result = await asyncio.wait_for(
                    self._send_queue.get(),
                    timeout=0.5
                )
                await self._send_raw(result)
                await asyncio.sleep(0)
            except asyncio.TimeoutError:
                continue
            except asyncio.CancelledError:
                break
            except Exception as e:
                print(f"[AINodeService] Send loop error: {e}")
                await asyncio.sleep(0.01)

    async def _report_backpressure(self, q_stats):
        now = time.time()
        if now - self._last_backpressure_report < 0.5:
            return
        self._last_backpressure_report = now

        msg = {
            'type': MSG_TYPES['BACKPRESSURE'],
            'sessionId': self.session_id,
            'level': q_stats['utilization'],
            'queueSize': q_stats['size'],
            'maxSize': q_stats['max_size'],
            'suggestedAction': 'slow_down' if q_stats['utilization'] > 0.8 else 'normal',
            'fastPathActive': self._stress_mode,
            'fastPathRatio': self._fast_path_ratio,
            'timestamp': int(now * 1000)
        }
        await self._send_raw(msg)

    async def _watchdog_loop(self):
        interval = 2.0
        while self.running:
            try:
                await asyncio.sleep(interval)

                p_stats = self._processing_queue.get_stats()
                s_stats = self._send_queue.get_stats()

                if self.websocket and not self.websocket.closed:
                    try:
                        pong_waiter = await self.websocket.ping()
                        await asyncio.wait_for(pong_waiter, timeout=5.0)
                    except Exception:
                        print("[AINodeService] Watchdog: ping failed, connection may be stale")
            except asyncio.CancelledError:
                break
            except Exception as e:
                print(f"[AINodeService] Watchdog error: {e}")

    async def _stats_reporter(self, interval=5.0):
        while self.running:
            await asyncio.sleep(interval)
            total = self.processing_stats['chunks_processed']
            q_stats = self._processing_queue.get_stats()

            if total > 0:
                avg = self.processing_stats['total_latency_ms'] / total
                print(
                    f"[AINodeService] Stats: "
                    f"proc={total}, "
                    f"drop={self.processing_stats['chunks_dropped']}({q_stats['dropped']}), "
                    f"avg_lat={avg:.1f}ms, "
                    f"last={self.processing_stats['last_latency_ms']:.1f}ms, "
                    f"max={self.processing_stats['max_latency_ms']:.1f}ms, "
                    f"qsize={q_stats['size']}/{q_stats['max_size']}, "
                    f"stress={'Y' if self._stress_mode else 'N'}, "
                    f"fast={self._fast_path_ratio:.0%}, "
                    f"timeout={self.processing_stats['timeouts']}, "
                    f"session={self.session_id}"
                )
            else:
                q_stats = self._processing_queue.get_stats()
                print(f"[AINodeService] Idle, qsize={q_stats['size']}")

    async def disconnect(self):
        self.running = False
        if self.websocket and not self.websocket.closed:
            try:
                await asyncio.wait_for(self.websocket.close(), timeout=3.0)
            except Exception:
                pass
        print("[AINodeService] Disconnected from gateway")


async def main():
    import os
    host = os.environ.get('GATEWAY_HOST', 'localhost')
    port = os.environ.get('GATEWAY_PORT', '3000')
    url = f"ws://{host}:{port}/ws/ai"
    sr = int(os.environ.get('SAMPLE_RATE', '44100'))

    service = AINodeService(gateway_url=url, sample_rate=sr)

    while True:
        try:
            await service.start()
        except KeyboardInterrupt:
            print("\n[AINodeService] Shutting down...")
            break
        except Exception as e:
            print(f"[AINodeService] Fatal error: {e}")
            print("[AINodeService] Reconnecting in 3 seconds...")
            await asyncio.sleep(3)


if __name__ == '__main__':
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        print("\n[AINodeService] Exit")
