class FaceTracker {
    constructor(videoElement) {
        this.video = videoElement;
        this.onFaceData = null;
        this.onError = null;
        this.running = false;
        this.rafId = null;
        this.detector = null;
        this.modelLoaded = false;
        this.lastFaceData = this._getDefaultFaceData();
        this.useSimulation = false;
        this.simTime = 0;
    }

    _getDefaultFaceData() {
        return {
            mouthOpen: 0,
            mouthSmile: 0,
            mouthFrown: 0,
            eyeBlinkLeft: 0,
            eyeBlinkRight: 0,
            eyeWideLeft: 0,
            eyeWideRight: 0,
            browUpLeft: 0,
            browUpRight: 0,
            jawOpen: 0,
            headYaw: 0,
            headPitch: 0,
            headRoll: 0,
            timestamp: 0
        };
    }

    async init() {
        try {
            if (typeof FaceDetector !== 'undefined' && typeof FaceDetector.getSupportedModels !== 'undefined') {
                const models = await FaceDetector.getSupportedModels();
                if (models.includes('MediaPipeFaceDetector')) {
                    this.detector = FaceDetector.createDetector(
                        FaceDetector.SupportedPackages.mediapipeFaceDetector
                    );
                    this.modelLoaded = true;
                    console.log('[FaceTracker] MediaPipe FaceDetector loaded');
                }
            }
        } catch (e) {
            console.warn('[FaceTracker] MediaPipe not available, falling back to simulation:', e.message);
            this.useSimulation = true;
        }

        if (!this.modelLoaded) {
            this.useSimulation = true;
            console.log('[FaceTracker] Using simulated face data');
        }
    }

    start() {
        if (this.running) return;
        this.running = true;
        this.simTime = 0;
        this._loop();
    }

    stop() {
        this.running = false;
        if (this.rafId) {
            cancelAnimationFrame(this.rafId);
            this.rafId = null;
        }
    }

    _loop = () => {
        if (!this.running) return;
        this.simTime += 1 / 60;

        if (this.useSimulation || !this.video.readyState >= 2) {
            this.lastFaceData = this._generateSimulatedData();
        } else {
            this.lastFaceData = this._detectFromVideo();
        }

        this.lastFaceData.timestamp = performance.now();

        if (this.onFaceData) {
            this.onFaceData(this.lastFaceData);
        }

        this.rafId = requestAnimationFrame(this._loop);
    }

    _generateSimulatedData() {
        const t = this.simTime;
        const data = this._getDefaultFaceData();

        data.mouthOpen = 0.3 + 0.3 * Math.sin(t * 4) * (0.5 + 0.5 * Math.sin(t * 0.7));
        data.mouthOpen = Math.max(0, data.mouthOpen);

        data.mouthSmile = 0.3 + 0.4 * Math.sin(t * 1.3 + 1.0) * Math.sin(t * 0.3);
        data.mouthSmile = Math.max(0, Math.min(1, data.mouthSmile));

        data.mouthFrown = Math.max(0, -data.mouthSmile * 0.3);

        const blinkCycle = (t * 0.8) % 5;
        const blink = blinkCycle < 0.15 ? Math.sin(blinkCycle / 0.15 * Math.PI) : 0;
        data.eyeBlinkLeft = blink;
        data.eyeBlinkRight = blink;

        const extraBlink = (t * 1.7) % 7;
        const blink2 = extraBlink < 0.1 ? Math.sin(extraBlink / 0.1 * Math.PI) * 0.6 : 0;
        data.eyeBlinkLeft = Math.max(data.eyeBlinkLeft, blink2);
        data.eyeBlinkRight = Math.max(data.eyeBlinkRight, blink2);

        data.eyeWideLeft = Math.max(0, Math.sin(t * 2.1) * 0.4);
        data.eyeWideRight = data.eyeWideLeft;

        data.browUpLeft = 0.2 + 0.3 * Math.sin(t * 1.5 + 2);
        data.browUpLeft = Math.max(0, Math.min(1, data.browUpLeft));
        data.browUpRight = data.browUpLeft + Math.sin(t * 3.1) * 0.1;
        data.browUpRight = Math.max(0, Math.min(1, data.browUpRight));

        data.jawOpen = data.mouthOpen * 0.7;

        data.headYaw = Math.sin(t * 0.6) * 0.3 + Math.sin(t * 1.8) * 0.1;
        data.headPitch = Math.sin(t * 0.45 + 0.5) * 0.2;
        data.headRoll = Math.sin(t * 0.35) * 0.08 + Math.sin(t * 2.5) * 0.02;

        return data;
    }

    async _detectFromVideo() {
        const data = this._getDefaultFaceData();

        if (!this.detector || !this.video || this.video.videoWidth === 0) {
            return { ...data, ...this._generateSimulatedData() };
        }

        try {
            const faces = await this.detector.detect(this.video);
            if (faces && faces.length > 0) {
                const face = faces[0];
                const box = face.boundingBox;
                if (box) {
                    const cx = box.xMin + box.width / 2;
                    const cy = box.yMin + box.height / 2;
                    const vw = this.video.videoWidth;
                    const vh = this.video.videoHeight;

                    data.headYaw = ((cx - 0.5) * 2);
                    data.headPitch = ((cy - 0.5) * 2);
                    data.headRoll = Math.sin(this.simTime * 0.3) * 0.1;

                    data.headYaw = Math.max(-1, Math.min(1, data.headYaw));
                    data.headPitch = Math.max(-1, Math.min(1, data.headPitch));
                }

                if (face.keypoints) {
                    const kp = {};
                    for (const pt of face.keypoints) {
                        kp[pt.name || pt.index] = pt;
                    }

                    if (kp['mouthLowerLip'] && kp['mouthUpperLip']) {
                        const dx = kp['mouthLowerLip'].x - kp['mouthUpperLip'].x;
                        const dy = kp['mouthLowerLip'].y - kp['mouthUpperLip'].y;
                        const dist = Math.sqrt(dx * dx + dy * dy) * 10;
                        data.mouthOpen = Math.max(0, Math.min(1, (dist - 0.01) * 30));
                        data.jawOpen = data.mouthOpen * 0.6;
                    }

                    if (kp['leftEyeLower0'] && kp['leftEyeUpper0']) {
                        const dy = kp['leftEyeLower0'].y - kp['leftEyeUpper0'].y;
                        const openness = Math.max(0, dy * 15);
                        data.eyeBlinkLeft = Math.max(0, 1 - openness * 2);
                        data.eyeWideLeft = Math.max(0, (openness - 0.6) * 2.5);
                    }
                    if (kp['rightEyeLower0'] && kp['rightEyeUpper0']) {
                        const dy = kp['rightEyeLower0'].y - kp['rightEyeUpper0'].y;
                        const openness = Math.max(0, dy * 15);
                        data.eyeBlinkRight = Math.max(0, 1 - openness * 2);
                        data.eyeWideRight = Math.max(0, (openness - 0.6) * 2.5);
                    }

                    data.mouthSmile = 0.3 + 0.3 * Math.sin(this.simTime * 1.5);
                    data.browUpLeft = 0.2 + 0.3 * Math.sin(this.simTime * 1.2);
                    data.browUpRight = data.browUpLeft;
                }
            }
        } catch (e) {
        }

        const sim = this._generateSimulatedData();
        for (const k of Object.keys(sim)) {
            if (data[k] === 0 || data[k] == null) {
                data[k] = sim[k];
            }
        }

        return data;
    }
}

window.FaceTracker = FaceTracker;
