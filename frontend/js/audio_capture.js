class AudioCapture {
    constructor(options = {}) {
        this.sampleRate = options.sampleRate || 44100;
        this.channels = options.channels || 1;
        this.bufferSize = options.bufferSize || 4096;
        this.minBufferSize = options.minBufferSize || 1024;
        this.maxBufferSize = options.maxBufferSize || 8192;

        this.mediaStream = null;
        this.audioContext = null;
        this.sourceNode = null;
        this.processorNode = null;
        this.outputNode = null;
        this.gainNode = null;
        this.analyserNode = null;

        this.onAudioChunk = null;
        this.onProcessedChunk = null;
        this.onVoiceActivity = null;
        this.onBackpressure = null;

        this.isRecording = false;
        this.isPlaying = false;

        this._processedAudioQueue = [];
        this._outputSource = null;
        this._outputPlaying = false;

        this.micGain = 1.0;
        this.outputGain = 1.0;

        this._vad_threshold = 0.01;
        this._silence_count = 0;
        this._voice_count = 0;
        this._is_speaking = false;
        this._min_silence_frames = 8;
        this._min_voice_frames = 2;
        this._energy_history = [];

        this._backpressure_level = 0;
        this._send_skip_counter = 0;
        this._send_skip_interval = 0;
        this._adaptive_buffer_size = this.bufferSize;
        this._stats = {
            chunks_sent: 0,
            chunks_skipped_silence: 0,
            chunks_skipped_backpressure: 0,
            last_chunk_time: 0
        };
    }

    async requestPermission() {
        try {
            const stream = await navigator.mediaDevices.getUserMedia({
                audio: {
                    echoCancellation: true,
                    noiseSuppression: true,
                    autoGainControl: true,
                    sampleRate: this.sampleRate,
                    channelCount: this.channels,
                    latencyHint: 'interactive'
                },
                video: false
            });
            this.mediaStream = stream;
            return true;
        } catch (e) {
            console.error('[AudioCapture] Permission denied:', e);
            throw e;
        }
    }

    async start() {
        if (!this.mediaStream) {
            await this.requestPermission();
        }

        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        this.audioContext = new AudioCtx({
            sampleRate: this.sampleRate,
            latencyHint: 'interactive'
        });

        if (this.audioContext.state === 'suspended') {
            await this.audioContext.resume();
        }

        this.sourceNode = this.audioContext.createMediaStreamSource(this.mediaStream);

        this.analyserNode = this.audioContext.createAnalyser();
        this.analyserNode.fftSize = 512;
        this.analyserNode.smoothingTimeConstant = 0.2;

        this.processorNode = this.audioContext.createScriptProcessor(
            this.bufferSize,
            this.channels,
            this.channels
        );

        this.gainNode = this.audioContext.createGain();
        this.gainNode.gain.value = this.micGain;

        this.outputNode = this.audioContext.createGain();
        this.outputNode.gain.value = 0;

        this.sourceNode.connect(this.analyserNode);
        this.analyserNode.connect(this.gainNode);
        this.gainNode.connect(this.processorNode);
        this.processorNode.connect(this.outputNode);
        this.outputNode.connect(this.audioContext.destination);

        this.processorNode.onaudioprocess = (e) => {
            if (!this.isRecording) return;

            const inputBuffer = e.inputBuffer;
            const channelData = inputBuffer.getChannelData(0);

            const energy = this._calculateEnergy(channelData);
            this._updateVAD(energy);

            if (!this._is_speaking && energy < this._vad_threshold * 0.5) {
                this._stats.chunks_skipped_silence++;
                return;
            }

            if (this._backpressure_level > 0) {
                this._send_skip_counter++;
                if (this._send_skip_counter < this._send_skip_interval) {
                    this._stats.chunks_skipped_backpressure++;
                    return;
                }
                this._send_skip_counter = 0;
            }

            const chunk = new Float32Array(channelData.length);
            chunk.set(channelData);

            if (this.onAudioChunk) {
                const b64 = this._float32ToBase64(chunk);
                this.onAudioChunk({
                    data: b64,
                    sampleRate: this.sampleRate,
                    channels: this.channels,
                    samples: chunk.length,
                    timestamp: performance.now(),
                    energy: energy,
                    isVoice: this._is_speaking
                });
            }

            this._stats.chunks_sent++;
            this._stats.last_chunk_time = performance.now();
        };

        this.isRecording = true;
        this.isPlaying = true;
        this._startOutputPlayback();

        console.log('[AudioCapture] Started, sampleRate:', this.sampleRate,
                    'bufferSize:', this.bufferSize,
                    'adaptive:', this._adaptive_buffer_size);
    }

    stop() {
        this.isRecording = false;
        this.isPlaying = false;

        if (this.processorNode) {
            this.processorNode.onaudioprocess = null;
            try { this.processorNode.disconnect(); } catch (e) {}
        }
        if (this.analyserNode) try { this.analyserNode.disconnect(); } catch (e) {}
        if (this.sourceNode) try { this.sourceNode.disconnect(); } catch (e) {}
        if (this.gainNode) try { this.gainNode.disconnect(); } catch (e) {}
        if (this.outputNode) try { this.outputNode.disconnect(); } catch (e) {}

        if (this.mediaStream) {
            this.mediaStream.getTracks().forEach(t => t.stop());
            this.mediaStream = null;
        }

        if (this._outputSource) {
            try { this._outputSource.stop(); } catch (e) {}
            this._outputSource = null;
        }

        if (this.audioContext) {
            this.audioContext.close().catch(() => {});
            this.audioContext = null;
        }

        this._processedAudioQueue = [];
        this._silence_count = 0;
        this._voice_count = 0;
        this._is_speaking = false;
        console.log('[AudioCapture] Stopped');
    }

    handleBackpressure(level, queueSize, suggestedAction) {
        this._backpressure_level = level;

        if (suggestedAction === 'slow_down' || level > 0.8) {
            this._send_skip_interval = 3;
            this._adaptive_buffer_size = Math.min(this.maxBufferSize, this._adaptive_buffer_size * 2);
        } else if (level > 0.6) {
            this._send_skip_interval = 2;
            this._adaptive_buffer_size = Math.min(this.maxBufferSize, this.bufferSize * 2);
        } else if (level < 0.3) {
            this._send_skip_interval = 0;
            this._adaptive_buffer_size = this.bufferSize;
        }

        if (this.onBackpressure) {
            this.onBackpressure({
                level,
                queueSize,
                suggestedAction,
                skipInterval: this._send_skip_interval,
                adaptiveBufferSize: this._adaptive_buffer_size
            });
        }

        console.log('[AudioCapture] Backpressure level:', level.toFixed(2),
                    'skip:', this._send_skip_interval,
                    'buffer:', this._adaptive_buffer_size);
    }

    feedProcessedAudio(b64Data, metadata = {}) {
        try {
            const float32 = this._base64ToFloat32(b64Data);
            this._processedAudioQueue.push({
                data: float32,
                metadata
            });
            if (metadata && metadata.energy != null && this.onProcessedChunk) {
                this.onProcessedChunk(metadata);
            }
        } catch (e) {
            console.error('[AudioCapture] Processed audio feed error:', e);
        }
    }

    _calculateEnergy(channelData) {
        const step = Math.max(1, Math.floor(channelData.length / 128));
        let sum = 0;
        let count = 0;
        for (let i = 0; i < channelData.length; i += step) {
            const v = channelData[i];
            sum += v * v;
            count++;
        }
        return Math.sqrt(sum / count);
    }

    _updateVAD(energy) {
        this._energy_history.push(energy);
        if (this._energy_history.length > 30) {
            this._energy_history.shift();
        }

        if (energy > this._vad_threshold * 1.5) {
            this._voice_count++;
            this._silence_count = 0;
        } else if (energy < this._vad_threshold * 0.5) {
            this._silence_count++;
        }

        if (!this._is_speaking && this._voice_count >= this._min_voice_frames) {
            this._is_speaking = true;
            if (this.onVoiceActivity) {
                this.onVoiceActivity({ speaking: true, energy });
            }
        } else if (this._is_speaking && this._silence_count >= this._min_silence_frames) {
            this._is_speaking = false;
            this._voice_count = 0;
            if (this.onVoiceActivity) {
                this.onVoiceActivity({ speaking: false, energy });
            }
        }
    }

    _startOutputPlayback() {
        const playNext = () => {
            if (!this.isPlaying || !this.audioContext) return;

            let audioData = null;
            let metadata = null;

            if (this._processedAudioQueue.length > 0) {
                const item = this._processedAudioQueue.shift();
                audioData = item.data;
                metadata = item.metadata;

                if (this._processedAudioQueue.length > 30) {
                    const dropCount = this._processedAudioQueue.length - 15;
                    this._processedAudioQueue.splice(0, dropCount);
                    console.warn('[AudioCapture] Output queue overflow, dropped', dropCount, 'chunks');
                }
            } else {
                audioData = new Float32Array(Math.min(this.bufferSize, 4096));
            }

            const buffer = this.audioContext.createBuffer(
                this.channels,
                audioData.length,
                this.sampleRate
            );
            buffer.getChannelData(0).set(audioData);

            const source = this.audioContext.createBufferSource();
            source.buffer = buffer;

            const gain = this.audioContext.createGain();
            gain.gain.value = this.outputGain;

            source.connect(gain);
            gain.connect(this.audioContext.destination);

            source.onended = () => {
                setTimeout(playNext, 0);
            };

            const duration = audioData.length / this.sampleRate;
            source.start(0);
            this._outputSource = source;

            setTimeout(() => {
                try { source.disconnect(); gain.disconnect(); } catch (e) {}
            }, duration * 1000 + 100);
        };

        playNext();
    }

    setMicGain(gain) {
        this.micGain = Math.max(0, Math.min(2, gain));
        if (this.gainNode) {
            this.gainNode.gain.value = this.micGain;
        }
    }

    setOutputGain(gain) {
        this.outputGain = Math.max(0, Math.min(2, gain));
    }

    getStats() {
        return {
            ...this._stats,
            isSpeaking: this._is_speaking,
            backpressureLevel: this._backpressure_level,
            skipInterval: this._send_skip_interval,
            adaptiveBufferSize: this._adaptive_buffer_size,
            outputQueueSize: this._processedAudioQueue.length,
            energyHistory: this._energy_history.length
        };
    }

    _float32ToBase64(float32) {
        const bytes = new Uint8Array(float32.buffer);
        let binary = '';
        for (let i = 0; i < bytes.length; i++) {
            binary += String.fromCharCode(bytes[i]);
        }
        return btoa(binary);
    }

    _base64ToFloat32(b64) {
        const binary = atob(b64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
            bytes[i] = binary.charCodeAt(i);
        }
        return new Float32Array(bytes.buffer);
    }
}

window.AudioCapture = AudioCapture;
