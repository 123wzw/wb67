class ScriptPlayer {
    constructor(wsClient, audioCapture, avatar3d) {
        this.wsClient = wsClient;
        this.audioCapture = audioCapture;
        this.avatar3d = avatar3d;

        this.scriptId = 'script_' + Date.now();
        this.lines = [];
        this.currentLineIndex = -1;
        this.isPlaying = false;
        this.isPaused = false;

        this.voices = [];
        this.selectedVoice = null;
        this.rate = 1.0;

        this.synth = window.speechSynthesis || null;

        this.onPlayStart = null;
        this.onPlayEnd = null;
        this.onLineStart = null;
        this.onLineEnd = null;
        this.onStatusChange = null;

        this._currentUtterance = null;
        this._audioContext = null;
        this._mouthEnergyTimer = null;
        this._animationFrame = null;

        this._loadVoices();
    }

    _loadVoices() {
        if (!this.synth) return;

        const loadVoices = () => {
            this.voices = this.synth.getVoices();
            if (this.onVoicesLoaded) this.onVoicesLoaded(this.voices);

            if (this.voices.length > 0 && !this.selectedVoice) {
                const zhVoice = this.voices.find(v => v.lang && v.lang.toLowerCase().startsWith('zh'));
                this.selectedVoice = zhVoice || this.voices[0];
            }
        };

        loadVoices();
        if (this.synth.onvoiceschanged !== undefined) {
            this.synth.onvoiceschanged = loadVoices;
        }
    }

    getVoices() {
        return this.voices;
    }

    setVoice(voiceName) {
        this.selectedVoice = this.voices.find(v => v.name === voiceName) || null;
    }

    setRate(rate) {
        this.rate = rate;
    }

    addLine(text, pauseAfter = 500) {
        const line = {
            id: 'line_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
            text: text.trim(),
            pauseAfter: pauseAfter,
            addedAt: Date.now()
        };
        this.lines.push(line);
        return line;
    }

    removeLine(lineId) {
        const idx = this.lines.findIndex(l => l.id === lineId);
        if (idx > -1) {
            this.lines.splice(idx, 1);
            if (this.currentLineIndex >= this.lines.length) {
                this.currentLineIndex = this.lines.length - 1;
            }
        }
    }

    updateLine(lineId, text) {
        const line = this.lines.find(l => l.id === lineId);
        if (line) {
            line.text = text.trim();
        }
    }

    clearAll() {
        this.stop();
        this.lines = [];
        this.currentLineIndex = -1;
    }

    async playAll() {
        if (!this.synth) {
            this._setError('当前浏览器不支持 Web Speech API (speechSynthesis)');
            return;
        }

        if (this.lines.length === 0) {
            this._setError('没有可播放的台词');
            return;
        }

        this.isPlaying = true;
        this.isPaused = false;
        if (this.currentLineIndex < 0 || this.currentLineIndex >= this.lines.length - 1) {
            this.currentLineIndex = 0;
        }

        if (this.onPlayStart) this.onPlayStart();
        this._setStatus('播放中...');

        await this._playLoop();
    }

    async _playLoop() {
        while (this.isPlaying && this.currentLineIndex < this.lines.length) {
            if (this.isPaused) {
                await new Promise(resolve => setTimeout(resolve, 100));
                continue;
            }

            const line = this.lines[this.currentLineIndex];
            if (line && line.text) {
                if (this.onLineStart) this.onLineStart(this.currentLineIndex, line);
                this._setStatus(`播放中：第 ${this.currentLineIndex + 1}/${this.lines.length} 句`);

                await this._playLineWithAudioCapture(line);

                if (this.onLineEnd) this.onLineEnd(this.currentLineIndex, line);

                if (line.pauseAfter > 0 && this.isPlaying && !this.isPaused) {
                    await new Promise(resolve => setTimeout(resolve, line.pauseAfter));
                }
            }

            this.currentLineIndex++;
        }

        this.isPlaying = false;
        this._setMouthEnergy(0);
        this._setStatus('播放完成');
        if (this.onPlayEnd) this.onPlayEnd();
    }

    _playLineWithAudioCapture(line) {
        return new Promise((resolve) => {
            if (!this.audioCapture || !this.audioCapture._audioCtx) {
                this._playLineFallback(line, resolve);
                return;
            }

            const utterance = new SpeechSynthesisUtterance(line.text);
            utterance.voice = this.selectedVoice;
            utterance.rate = this.rate;
            utterance.pitch = 1.0;
            utterance.volume = 1.0;
            this._currentUtterance = utterance;

            const audioCtx = this.audioCapture._audioCtx;
            const dest = audioCtx.createMediaStreamDestination();

            utterance.onstart = () => {
                this._startMouthAnimation(line);
            };

            utterance.onend = () => {
                this._stopMouthAnimation();
                this._currentUtterance = null;
                resolve();
            };

            utterance.onerror = (e) => {
                console.warn('[ScriptPlayer] Utterance error:', e);
                this._stopMouthAnimation();
                this._currentUtterance = null;
                resolve();
            };

            try {
                if (this.synth) {
                    this.synth.speak(utterance);
                }
            } catch (e) {
                console.error('[ScriptPlayer] speak error:', e);
                resolve();
            }

            this._simulateMouthAnimation(line);
        });
    }

    _playLineFallback(line, resolve) {
        const utterance = new SpeechSynthesisUtterance(line.text);
        utterance.voice = this.selectedVoice;
        utterance.rate = this.rate;
        utterance.pitch = 1.0;
        this._currentUtterance = utterance;

        utterance.onstart = () => this._startMouthAnimation(line);
        utterance.onend = () => {
            this._stopMouthAnimation();
            this._currentUtterance = null;
            resolve();
        };
        utterance.onerror = () => {
            this._stopMouthAnimation();
            this._currentUtterance = null;
            resolve();
        };

        if (this.synth) this.synth.speak(utterance);
        this._simulateMouthAnimation(line);
    }

    _startMouthAnimation(line) {
        if (this.avatar3d) {
            this.avatar3d.setMouthOverride(true);
        }
    }

    _simulateMouthAnimation(line) {
        const textLen = (line && line.text) ? line.text.length : 10;
        const durationMs = Math.max(500, textLen * 200 / this.rate);
        const startTime = Date.now();

        const animate = () => {
            if (!this.isPlaying || this.isPaused) {
                this._animationFrame = null;
                return;
            }

            const elapsed = Date.now() - startTime;
            if (elapsed > durationMs) {
                this._setMouthEnergy(0);
                this._animationFrame = null;
                return;
            }

            const progress = elapsed / durationMs;
            const syllableRate = 5 * this.rate;
            const mouthPhase = (progress * textLen * syllableRate) % Math.PI;
            const energy = Math.max(0, Math.sin(mouthPhase)) * (0.5 + 0.5 * Math.random());
            this._setMouthEnergy(energy);

            if (this.wsClient && this.audioCapture) {
                this._sendScriptAudioChunk(line, energy);
            }

            this._animationFrame = requestAnimationFrame(animate);
        };

        this._animationFrame = requestAnimationFrame(animate);
    }

    _sendScriptAudioChunk(line, mouthEnergy) {
        if (!this.audioCapture || !this.audioCapture._audioCtx) return;

        const sampleRate = this.audioCapture._audioCtx.sampleRate || 44100;
        const bufferSize = 4096;
        const silence = new Float32Array(bufferSize);
        const amplitude = mouthEnergy * 0.5;
        for (let i = 0; i < bufferSize; i++) {
            silence[i] = (Math.random() * 2 - 1) * amplitude;
        }

        const b64 = this._floatToBase64(silence);
        this.wsClient.sendScriptChunk(
            this.scriptId,
            this.currentLineIndex,
            b64,
            line.text,
            {
                energy: mouthEnergy,
                isScript: true,
                sampleRate: sampleRate,
                samples: bufferSize
            }
        );
    }

    _floatToBase64(floatArray) {
        const int16 = new Int16Array(floatArray.length);
        for (let i = 0; i < floatArray.length; i++) {
            let s = Math.max(-1, Math.min(1, floatArray[i]));
            int16[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
        }
        const bytes = new Uint8Array(int16.buffer);
        let binary = '';
        for (let i = 0; i < bytes.length; i++) {
            binary += String.fromCharCode(bytes[i]);
        }
        return btoa(binary);
    }

    _stopMouthAnimation() {
        if (this._animationFrame) {
            cancelAnimationFrame(this._animationFrame);
            this._animationFrame = null;
        }
        this._setMouthEnergy(0);
        if (this.avatar3d) {
            this.avatar3d.setMouthOverride(false);
        }
    }

    _setMouthEnergy(energy) {
        if (this.avatar3d) {
            this.avatar3d.setScriptMouthEnergy(energy);
        }
        if (this.audioCapture && this.audioCapture.onMouthEnergy) {
            this.audioCapture.onMouthEnergy(energy);
        }
    }

    pause() {
        if (!this.isPlaying) return;
        this.isPaused = true;
        if (this.synth) this.synth.pause();
        this._setStatus('已暂停');
    }

    resume() {
        if (!this.isPlaying || !this.isPaused) return;
        this.isPaused = false;
        if (this.synth) this.synth.resume();
        this._setStatus('继续播放...');
    }

    stop() {
        this.isPlaying = false;
        this.isPaused = false;
        if (this.synth) {
            this.synth.cancel();
        }
        this._stopMouthAnimation();
        this._currentUtterance = null;
        this.currentLineIndex = -1;
        this._setStatus('已停止');
    }

    next() {
        if (this.currentLineIndex < this.lines.length - 1) {
            if (this.synth) this.synth.cancel();
        }
    }

    prev() {
        this.currentLineIndex = Math.max(0, this.currentLineIndex - 2);
        if (this.synth) this.synth.cancel();
    }

    _setError(msg) {
        this._setStatus('❌ ' + msg);
        console.error('[ScriptPlayer]', msg);
    }

    _setStatus(text) {
        if (this.onStatusChange) this.onStatusChange(text);
    }

    exportJSON() {
        return JSON.stringify({
            scriptId: this.scriptId,
            lines: this.lines,
            rate: this.rate,
            voiceName: this.selectedVoice ? this.selectedVoice.name : null,
            exportedAt: new Date().toISOString()
        }, null, 2);
    }

    importJSON(jsonStr) {
        try {
            const data = JSON.parse(jsonStr);
            if (data.lines && Array.isArray(data.lines)) {
                this.clearAll();
                this.lines = data.lines.map(l => ({
                    id: l.id || ('line_' + Date.now() + '_' + Math.random()),
                    text: l.text || '',
                    pauseAfter: l.pauseAfter || 500,
                    addedAt: Date.now()
                }));
                if (data.rate) this.rate = data.rate;
                if (data.voiceName) this.setVoice(data.voiceName);
                return true;
            }
        } catch (e) {
            console.error('[ScriptPlayer] Import failed:', e);
        }
        return false;
    }
}
