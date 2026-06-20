class VTuberApp {
    constructor() {
        this.wsClient = null;
        this.audioCapture = null;
        this.videoCapture = null;
        this.faceTracker = null;
        this.avatar = null;
        this.scriptPlayer = null;

        this.isRunning = false;
        this.faceDataSendTimer = null;
        this.statsTimer = null;

        this.elements = {};
        this.config = {
            sampleRate: 44100,
            bufferSize: 4096,
            faceDataSendIntervalMs: 50,
            pitchShift: 4.0,
            formantShift: 1.2,
            echoLevel: 0.3,
            chorusLevel: 0.0,
            robotMode: false
        };

        this.PRESETS = {
            girl: { pitchShift: 5, formantShift: 1.3, echoLevel: 0.25, chorusLevel: 0.1, robotMode: false },
            boy: { pitchShift: -3, formantShift: 0.85, echoLevel: 0.15, chorusLevel: 0.0, robotMode: false },
            robot: { pitchShift: 0, formantShift: 1.0, echoLevel: 0.4, chorusLevel: 0.3, robotMode: true },
            demon: { pitchShift: -6, formantShift: 0.7, echoLevel: 0.5, chorusLevel: 0.2, robotMode: false },
            singer: { pitchShift: 2, formantShift: 1.1, echoLevel: 0.35, chorusLevel: 0.4, robotMode: false }
        };

        this._cacheElements();
        this._bindUIEvents();
        this._refreshVoiceSelect();
    }

    _cacheElements() {
        this.el = (id) => document.getElementById(id);
        this.elements = {
            btnStart: this.el('btnStart'),
            btnStop: this.el('btnStop'),
            btnSettings: this.el('btnSettings'),
            btnScript: this.el('btnScript'),

            videoPreview: this.el('videoPreview'),
            canvas3d: this.el('canvas3d'),

            statusConnection: this.el('statusConnection'),
            statusAI: this.el('statusAI'),
            statusAudio: this.el('statusAudio'),
            statusVideo: this.el('statusVideo'),

            audioLevelInput: this.el('audioLevelInput'),
            audioLevelOutput: this.el('audioLevelOutput'),
            mouthEnergy: this.el('mouthEnergy'),

            audioChunksSent: this.el('audioChunksSent'),
            audioChunksReceived: this.el('audioChunksReceived'),
            latency: this.el('latency'),
            uptime: this.el('uptime'),

            settingsPanel: this.el('settingsPanel'),
            pitchSlider: this.el('pitchSlider'),
            pitchValue: this.el('pitchValue'),
            formantSlider: this.el('formantSlider'),
            formantValue: this.el('formantValue'),
            echoSlider: this.el('echoSlider'),
            echoValue: this.el('echoValue'),
            chorusSlider: this.el('chorusSlider'),
            chorusValue: this.el('chorusValue'),
            robotCheckbox: this.el('robotCheckbox'),
            micGainSlider: this.el('micGainSlider'),
            micGainValue: this.el('micGainValue'),
            outputGainSlider: this.el('outputGainSlider'),
            outputGainValue: this.el('outputGainValue'),
            btnCloseSettings: this.el('btnCloseSettings'),
            btnCloseSettings2: this.el('btnCloseSettings2'),

            scriptPanel: this.el('scriptPanel'),
            btnCloseScript: this.el('btnCloseScript'),
            scriptVoiceSelect: this.el('scriptVoiceSelect'),
            scriptRateSlider: this.el('scriptRateSlider'),
            scriptRateValue: this.el('scriptRateValue'),
            btnImportScript: this.el('btnImportScript'),
            btnExportScript: this.el('btnExportScript'),
            btnClearScript: this.el('btnClearScript'),
            newLineInput: this.el('newLineInput'),
            btnAddLine: this.el('btnAddLine'),
            scriptLinesContainer: this.el('scriptLinesContainer'),
            scriptStatus: this.el('scriptStatus'),
            btnScriptPlay: this.el('btnScriptPlay'),
            btnScriptPause: this.el('btnScriptPause'),
            btnScriptStop: this.el('btnScriptStop'),
            btnScriptPrev: this.el('btnScriptPrev'),
            btnScriptNext: this.el('btnScriptNext'),

            sessionId: this.el('sessionId'),
            logsContainer: this.el('logsContainer')
        };
    }

    _bindUIEvents() {
        this.elements.btnStart.addEventListener('click', () => this.start());
        this.elements.btnStop.addEventListener('click', () => this.stop());
        this.elements.btnSettings.addEventListener('click', () => this._toggleSettings());
        this.elements.btnScript.addEventListener('click', () => this._toggleScript());
        this.elements.btnCloseSettings.addEventListener('click', () => this._hideSettings());
        this.elements.btnCloseSettings2.addEventListener('click', () => this._hideSettings());
        this.elements.btnCloseScript.addEventListener('click', () => this._hideScript());

        this._bindSliderWithLabel(this.elements.pitchSlider, this.elements.pitchValue, (v) => `${v} semitones`, (v) => this._applySetting('pitchShift', parseFloat(v)));
        this._bindSliderWithLabel(this.elements.formantSlider, this.elements.formantValue, (v) => `${v}x`, (v) => this._applySetting('formantShift', parseFloat(v)));
        this._bindSliderWithLabel(this.elements.echoSlider, this.elements.echoValue, (v) => `${Math.round(v * 100)}%`, (v) => this._applySetting('echoLevel', parseFloat(v)));
        this._bindSliderWithLabel(this.elements.chorusSlider, this.elements.chorusValue, (v) => `${Math.round(v * 100)}%`, (v) => this._applySetting('chorusLevel', parseFloat(v)));

        this.elements.robotCheckbox.addEventListener('change', (e) => {
            this._applySetting('robotMode', e.target.checked);
        });

        this._bindSliderWithLabel(this.elements.micGainSlider, this.elements.micGainValue, (v) => `${Math.round(v * 100)}%`, (v) => {
            if (this.audioCapture) this.audioCapture.setMicGain(parseFloat(v));
        });
        this._bindSliderWithLabel(this.elements.outputGainSlider, this.elements.outputGainValue, (v) => `${Math.round(v * 100)}%`, (v) => {
            if (this.audioCapture) this.audioCapture.setOutputGain(parseFloat(v));
        });

        document.querySelectorAll('.preset-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const presetName = btn.dataset.preset;
                this._applyPreset(presetName);
            });
        });

        this.elements.scriptRateSlider.addEventListener('input', (e) => {
            const v = parseFloat(e.target.value);
            this.elements.scriptRateValue.textContent = `${v.toFixed(1)}x`;
            if (this.scriptPlayer) this.scriptPlayer.setRate(v);
        });

        this.elements.scriptVoiceSelect.addEventListener('change', (e) => {
            if (this.scriptPlayer) this.scriptPlayer.setVoice(e.target.value);
        });

        this.elements.btnAddLine.addEventListener('click', () => this._addScriptLine());
        this.elements.newLineInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                this._addScriptLine();
            }
        });

        this.elements.btnScriptPlay.addEventListener('click', () => this.scriptPlayer && this.scriptPlayer.playAll());
        this.elements.btnScriptPause.addEventListener('click', () => this._togglePauseScript());
        this.elements.btnScriptStop.addEventListener('click', () => this.scriptPlayer && this.scriptPlayer.stop());
        this.elements.btnScriptPrev.addEventListener('click', () => this.scriptPlayer && this.scriptPlayer.prev());
        this.elements.btnScriptNext.addEventListener('click', () => this.scriptPlayer && this.scriptPlayer.next());

        this.elements.btnClearScript.addEventListener('click', () => this._clearScriptLines());
        this.elements.btnImportScript.addEventListener('click', () => this._importScript());
        this.elements.btnExportScript.addEventListener('click', () => this._exportScript());

        window.addEventListener('beforeunload', () => this.stop());
    }

    _bindSliderWithLabel(slider, labelEl, labelFormatter, onChange) {
        const update = () => {
            if (labelEl) labelEl.textContent = labelFormatter(slider.value);
            if (onChange) onChange(slider.value);
        };
        slider.addEventListener('input', update);
        update();
    }

    _applySetting(key, value) {
        this.config[key] = value;
        if (this.wsClient && this.wsClient.isConnected() && this.wsClient.aiReady) {
            const configMap = {
                pitchShift: 'pitch_shift',
                formantShift: 'formant_shift',
                echoLevel: 'echo_level',
                chorusLevel: 'chorus_level',
                robotMode: 'robot_mode'
            };
            const remoteKey = configMap[key];
            if (remoteKey) {
                this.wsClient.sendSettings({ [remoteKey]: value });
            }
        }
    }

    _applyPreset(name) {
        const preset = this.PRESETS[name];
        if (!preset) return;

        this.config = { ...this.config, ...preset };

        if (this.elements.pitchSlider) this.elements.pitchSlider.value = preset.pitchShift;
        if (this.elements.pitchValue) this.elements.pitchValue.textContent = `${preset.pitchShift} semitones`;
        if (this.elements.formantSlider) this.elements.formantSlider.value = preset.formantShift;
        if (this.elements.formantValue) this.elements.formantValue.textContent = `${preset.formantShift}x`;
        if (this.elements.echoSlider) this.elements.echoSlider.value = preset.echoLevel;
        if (this.elements.echoValue) this.elements.echoValue.textContent = `${Math.round(preset.echoLevel * 100)}%`;
        if (this.elements.chorusSlider) this.elements.chorusSlider.value = preset.chorusLevel;
        if (this.elements.chorusValue) this.elements.chorusValue.textContent = `${Math.round(preset.chorusLevel * 100)}%`;
        if (this.elements.robotCheckbox) this.elements.robotCheckbox.checked = preset.robotMode;

        this._log(`Applied preset: ${name}`);

        if (this.wsClient && this.wsClient.isConnected() && this.wsClient.aiReady) {
            this.wsClient.sendSettings({
                pitch_shift: preset.pitchShift,
                formant_shift: preset.formantShift,
                echo_level: preset.echoLevel,
                chorus_level: preset.chorusLevel,
                robot_mode: preset.robotMode
            });
        }
    }

    _refreshVoiceSelect() {
        if (!this.elements.scriptVoiceSelect) return;
        setTimeout(() => {
            if (!this.scriptPlayer) return;
            const voices = this.scriptPlayer.getVoices();
            this.elements.scriptVoiceSelect.innerHTML = '';
            voices.forEach(v => {
                const opt = document.createElement('option');
                opt.value = v.name;
                opt.textContent = `${v.name} (${v.lang || 'unknown'})${v.default ? ' [默认]' : ''}`;
                this.elements.scriptVoiceSelect.appendChild(opt);
            });
            if (this.scriptPlayer.selectedVoice) {
                this.elements.scriptVoiceSelect.value = this.scriptPlayer.selectedVoice.name;
            }
        }, 500);
    }

    async start() {
        if (this.isRunning) return;
        this._log('Starting VTuber system...');

        try {
            this._setButtonState(true);

            this._updateStatus('statusConnection', 'connecting', 'Connecting...');
            this._updateStatus('statusAudio', 'pending', 'Initializing...');
            this._updateStatus('statusVideo', 'pending', 'Initializing...');
            this._updateStatus('statusAI', 'pending', 'Waiting...');

            this.avatar = new Avatar3D(this.elements.canvas3d);

            const wsUrl = `${location.host}/ws/frontend`;
            this.wsClient = new WSClient(wsUrl);
            this._bindWSEvents();
            await this.wsClient.connect();

            this.scriptPlayer = new ScriptPlayer(this.wsClient, null, this.avatar);
            this.scriptPlayer.onStatusChange = (text) => this._setScriptStatus(text);
            this.scriptPlayer.onLineStart = (idx) => this._highlightScriptLine(idx);
            this.scriptPlayer.onPlayStart = () => this._setScriptButtons(true);
            this.scriptPlayer.onPlayEnd = () => {
                this._setScriptButtons(false);
                this._clearScriptHighlight();
            };
            this.scriptPlayer.onVoicesLoaded = () => this._refreshVoiceSelect();
            this._refreshVoiceSelect();

            this.videoCapture = new VideoCapture(this.elements.videoPreview, {
                width: 640, height: 480, fps: 30
            });
            this._updateStatus('statusVideo', 'loading', 'Requesting camera...');
            await this.videoCapture.start();
            this._updateStatus('statusVideo', 'active', 'Camera active');

            this.faceTracker = new FaceTracker(this.elements.videoPreview);
            await this.faceTracker.init();
            this._bindFaceTrackerEvents();
            this.faceTracker.start();

            this.audioCapture = new AudioCapture({
                sampleRate: this.config.sampleRate,
                bufferSize: this.config.bufferSize
            });
            this.scriptPlayer.audioCapture = this.audioCapture;
            this._updateStatus('statusAudio', 'loading', 'Requesting mic...');
            await this.audioCapture.start();
            this._bindAudioEvents();
            this._updateStatus('statusAudio', 'active', 'Microphone active');

            this._startFaceDataSender();
            this._startStatsReporter();

            this.isRunning = true;
            this._log('System started successfully');

        } catch (e) {
            console.error(e);
            this._log(`ERROR: ${e.message}`);
            this._updateStatus('statusConnection', 'error', e.message);
            await this.stop();
        }
    }

    async stop() {
        this._log('Stopping system...');
        this.isRunning = false;

        if (this.scriptPlayer) {
            this.scriptPlayer.stop();
        }
        if (this.faceDataSendTimer) {
            clearInterval(this.faceDataSendTimer);
            this.faceDataSendTimer = null;
        }
        if (this.statsTimer) {
            clearInterval(this.statsTimer);
            this.statsTimer = null;
        }

        if (this.faceTracker) {
            this.faceTracker.stop();
            this.faceTracker = null;
        }
        if (this.audioCapture) {
            this.audioCapture.stop();
            this.audioCapture = null;
        }
        if (this.videoCapture) {
            this.videoCapture.stop();
            this.videoCapture = null;
        }
        if (this.wsClient) {
            this.wsClient.disconnect();
            this.wsClient = null;
        }
        if (this.avatar) {
            this.avatar.dispose();
            this.avatar = null;
        }

        this._updateStatus('statusConnection', 'inactive', 'Disconnected');
        this._updateStatus('statusAI', 'inactive', 'Offline');
        this._updateStatus('statusAudio', 'inactive', 'Stopped');
        this._updateStatus('statusVideo', 'inactive', 'Stopped');

        this.elements.sessionId.textContent = '-';
        this._setButtonState(false);
        this._log('System stopped');
    }

    _bindWSEvents() {
        this.wsClient.onOpen = () => {
            this._updateStatus('statusConnection', 'active', 'Connected');
        };
        this.wsClient.onClose = () => {
            this._updateStatus('statusConnection', 'connecting', 'Reconnecting...');
            this._updateStatus('statusAI', 'pending', 'Waiting...');
        };
        this.wsClient.onSessionAck = (msg) => {
            this.elements.sessionId.textContent = msg.sessionId;
        };
        this.wsClient.onAIReady = () => {
            this._updateStatus('statusAI', 'active', 'AI processing');
            this._log('AI node connected and ready');
            this.wsClient.sendSettings({
                pitch_shift: this.config.pitchShift,
                formant_shift: this.config.formantShift,
                echo_level: this.config.echoLevel,
                chorus_level: this.config.chorusLevel,
                robot_mode: this.config.robotMode
            });
        };
        this.wsClient.onBackpressure = (info) => {
            if (this.audioCapture) {
                this.audioCapture.handleBackpressure(
                    info.level,
                    info.queueSize,
                    info.suggestedAction
                );
            }
            const levelPct = Math.round(info.level * 100);
            let statusText = `Backpressure ${levelPct}%`;
            if (info.fastPathActive) {
                statusText += ` (fast mode ${Math.round(info.fastPathRatio * 100)}%)`;
            }
            if (info.level > 0.7) {
                this._updateStatus('statusAI', 'loading', statusText);
            } else if (info.level > 0.4) {
                this._updateStatus('statusAI', 'pending', statusText);
            } else {
                this._updateStatus('statusAI', 'active', 'AI processing');
            }
        };
        this.wsClient.onSettingsAck = (config) => {
            this._log(`Settings applied: ${Object.keys(config).join(', ')}`);
        };
        this.wsClient.onScriptComplete = (scriptId, lineIndex) => {
            this._log(`Script line ${lineIndex + 1} processed`);
        };
        this.wsClient.onProcessedAudio = (data, metadata) => {
            if (this.audioCapture) {
                this.audioCapture.feedProcessedAudio(data, metadata);
            }
            if (metadata && metadata.processingLatencyMs != null) {
                this.elements.latency.textContent = `${metadata.processingLatencyMs.toFixed(1)}ms`;
            }
        };
    }

    _bindAudioEvents() {
        this.audioCapture.onAudioChunk = (chunk) => {
            if (this.wsClient && this.wsClient.aiReady) {
                this.wsClient.sendAudioChunk(chunk.data, {
                    sampleRate: chunk.sampleRate,
                    channels: chunk.channels,
                    samples: chunk.samples,
                    timestamp: chunk.timestamp
                });
            }
            const level = this._calcAudioLevelFromB64(chunk.data);
            this._setLevelBar(this.elements.audioLevelInput, level);
        };

        this.audioCapture.onProcessedChunk = (metadata) => {
            if (metadata && metadata.energy != null) {
                this._setLevelBar(this.elements.audioLevelOutput, metadata.energy);
                this._setLevelBar(this.elements.mouthEnergy, metadata.energy, '#ff6b9d');
                if (this.avatar && !this.avatar._mouthOverride) {
                    this.avatar.setEnergy(metadata.energy);
                }
            }
        };

        this.audioCapture.onMouthEnergy = (energy) => {
            this._setLevelBar(this.elements.mouthEnergy, energy, '#ff6b9d');
        };
    }

    _bindFaceTrackerEvents() {
        this.faceTracker.onFaceData = (data) => {
            if (this.avatar) {
                this.avatar.setBlendShapes(data);
            }
        };
    }

    _startFaceDataSender() {
        this.faceDataSendTimer = setInterval(() => {
            if (!this.wsClient || !this.faceTracker) return;
            const fd = this.faceTracker.lastFaceData;
            if (fd) {
                this.wsClient.sendFaceData(fd);
            }
        }, this.config.faceDataSendIntervalMs);
    }

    _startStatsReporter() {
        this.statsTimer = setInterval(() => {
            if (!this.wsClient) return;
            const s = this.wsClient.getStats();
            this.elements.audioChunksSent.textContent = s.audioChunksSent;
            this.elements.audioChunksReceived.textContent = s.audioChunksReceived;
            this.elements.uptime.textContent = this._formatDuration(s.uptimeMs);
        }, 1000);
    }

    _calcAudioLevelFromB64(b64) {
        try {
            const binary = atob(b64);
            const bytes = new Uint8Array(binary.length);
            for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
            const f32 = new Float32Array(bytes.buffer);
            let sum = 0;
            for (let i = 0; i < f32.length; i += 16) {
                const v = f32[i];
                sum += v * v;
            }
            const rms = Math.sqrt(sum / (f32.length / 16));
            return Math.min(1, rms * 4);
        } catch (e) {
            return 0;
        }
    }

    _setLevelBar(element, value, color = null) {
        if (!element) return;
        const pct = Math.max(0, Math.min(100, value * 100));
        element.style.width = `${pct}%`;
        if (color) {
            element.style.backgroundColor = color;
        }
    }

    _updateStatus(elName, state, text) {
        const el = this.elements[elName];
        if (!el) return;
        el.textContent = text;
        el.classList.remove('status-active', 'status-inactive', 'status-connecting',
            'status-pending', 'status-loading', 'status-error');
        el.classList.add(`status-${state}`);
    }

    _setButtonState(running) {
        this.elements.btnStart.disabled = running;
        this.elements.btnStop.disabled = !running;
        this.elements.btnStart.classList.toggle('btn-primary', !running);
        this.elements.btnStart.classList.toggle('btn-disabled', running);
    }

    _toggleSettings() {
        const panel = this.elements.settingsPanel;
        panel.style.display = panel.style.display === 'flex' ? 'none' : 'flex';
    }

    _hideSettings() {
        this.elements.settingsPanel.style.display = 'none';
    }

    _toggleScript() {
        const panel = this.elements.scriptPanel;
        panel.style.display = panel.style.display === 'flex' ? 'none' : 'flex';
    }

    _hideScript() {
        this.elements.scriptPanel.style.display = 'none';
    }

    _addScriptLine() {
        const text = this.elements.newLineInput.value.trim();
        if (!text) return;

        const line = this.scriptPlayer ? this.scriptPlayer.addLine(text) : { id: Date.now(), text, pauseAfter: 500 };
        this._renderScriptLine(line);
        this.elements.newLineInput.value = '';
    }

    _renderScriptLine(line) {
        const div = document.createElement('div');
        div.className = 'script-line';
        div.dataset.lineId = line.id;
        div.innerHTML = `
            <div class="script-line-index"></div>
            <textarea class="script-line-text" rows="1">${this._escapeHtml(line.text)}</textarea>
            <div class="script-line-pause">
                <label>停顿</label>
                <input type="number" class="script-line-pause-input" value="${line.pauseAfter}" min="0" step="100">
                <span>ms</span>
            </div>
            <div class="script-line-actions">
                <button class="script-line-btn script-line-play">▶</button>
                <button class="script-line-btn script-line-del">🗑</button>
            </div>
        `;

        const textArea = div.querySelector('.script-line-text');
        textArea.addEventListener('input', () => {
            textArea.style.height = 'auto';
            textArea.style.height = textArea.scrollHeight + 'px';
            if (this.scriptPlayer) this.scriptPlayer.updateLine(line.id, textArea.value);
        });
        setTimeout(() => {
            textArea.style.height = 'auto';
            textArea.style.height = textArea.scrollHeight + 'px';
        }, 0);

        div.querySelector('.script-line-pause-input').addEventListener('change', (e) => {
            const ms = parseInt(e.target.value) || 0;
            if (this.scriptPlayer) {
                const found = this.scriptPlayer.lines.find(l => l.id === line.id);
                if (found) found.pauseAfter = ms;
            }
        });

        div.querySelector('.script-line-del').addEventListener('click', () => {
            if (this.scriptPlayer) this.scriptPlayer.removeLine(line.id);
            div.remove();
            this._renumberScriptLines();
        });

        div.querySelector('.script-line-play').addEventListener('click', () => {
            this._playSingleLine(line);
        });

        this.elements.scriptLinesContainer.appendChild(div);
        this._renumberScriptLines();
    }

    _playSingleLine(line) {
        if (!this.scriptPlayer) return;
        const idx = this.scriptPlayer.lines.findIndex(l => l.id === line.id);
        if (idx === -1) return;
        this.scriptPlayer.currentLineIndex = idx;
        this.scriptPlayer.playAll();
    }

    _renumberScriptLines() {
        const children = this.elements.scriptLinesContainer.querySelectorAll('.script-line');
        children.forEach((el, i) => {
            const idxEl = el.querySelector('.script-line-index');
            if (idxEl) idxEl.textContent = `${i + 1}.`;
        });
    }

    _highlightScriptLine(idx) {
        const children = this.elements.scriptLinesContainer.querySelectorAll('.script-line');
        children.forEach((el, i) => {
            el.classList.toggle('script-line-active', i === idx);
            el.classList.toggle('script-line-done', i < idx);
        });
        if (children[idx]) {
            children[idx].scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
    }

    _clearScriptHighlight() {
        this.elements.scriptLinesContainer.querySelectorAll('.script-line').forEach(el => {
            el.classList.remove('script-line-active', 'script-line-done');
        });
    }

    _clearScriptLines() {
        if (this.scriptPlayer) this.scriptPlayer.clearAll();
        this.elements.scriptLinesContainer.innerHTML = '';
    }

    _setScriptButtons(playing) {
        this.elements.btnScriptPause.disabled = !playing;
    }

    _togglePauseScript() {
        if (!this.scriptPlayer) return;
        if (this.scriptPlayer.isPaused) {
            this.scriptPlayer.resume();
            this.elements.btnScriptPause.textContent = '⏸ 暂停';
        } else {
            this.scriptPlayer.pause();
            this.elements.btnScriptPause.textContent = '▶ 继续';
        }
    }

    _setScriptStatus(text) {
        this.elements.scriptStatus.textContent = text;
    }

    _importScript() {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.json,.txt';
        input.onchange = async (e) => {
            const file = e.target.files[0];
            if (!file) return;
            const text = await file.text();
            if (file.name.endsWith('.json')) {
                if (this.scriptPlayer && this.scriptPlayer.importJSON(text)) {
                    this.elements.scriptLinesContainer.innerHTML = '';
                    this.scriptPlayer.lines.forEach(l => this._renderScriptLine(l));
                    this.elements.scriptRateSlider.value = this.scriptPlayer.rate;
                    this.elements.scriptRateValue.textContent = `${this.scriptPlayer.rate.toFixed(1)}x`;
                    this._log(`Script imported: ${this.scriptPlayer.lines.length} lines`);
                }
            } else {
                const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
                this.elements.scriptLinesContainer.innerHTML = '';
                if (this.scriptPlayer) this.scriptPlayer.clearAll();
                lines.forEach(t => {
                    const line = this.scriptPlayer ? this.scriptPlayer.addLine(t) : { id: Date.now() + Math.random(), text: t, pauseAfter: 500 };
                    this._renderScriptLine(line);
                });
                this._log(`Text imported: ${lines.length} lines`);
            }
        };
        input.click();
    }

    _exportScript() {
        if (!this.scriptPlayer) return;
        const data = this.scriptPlayer.exportJSON();
        const blob = new Blob([data], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `script_${Date.now()}.json`;
        a.click();
        URL.revokeObjectURL(url);
    }

    _escapeHtml(str) {
        const div = document.createElement('div');
        div.textContent = str;
        return div.innerHTML;
    }

    _formatDuration(ms) {
        const s = Math.floor(ms / 1000);
        const h = Math.floor(s / 3600);
        const m = Math.floor((s % 3600) / 60);
        const sec = s % 60;
        if (h > 0) return `${h}:${m.toString().padStart(2, '0')}:${sec.toString().padStart(2, '0')}`;
        return `${m.toString().padStart(2, '0')}:${sec.toString().padStart(2, '0')}`;
    }

    _log(message) {
        const time = new Date().toLocaleTimeString();
        const line = document.createElement('div');
        line.className = 'log-line';
        line.innerHTML = `<span class="log-time">[${time}]</span> <span class="log-msg">${message}</span>`;
        this.elements.logsContainer.appendChild(line);
        this.elements.logsContainer.scrollTop = this.elements.logsContainer.scrollHeight;

        while (this.elements.logsContainer.children.length > 100) {
            this.elements.logsContainer.removeChild(this.elements.logsContainer.firstChild);
        }
    }
}

document.addEventListener('DOMContentLoaded', () => {
    window.vtuberApp = new VTuberApp();
});
