class VideoCapture {
    constructor(videoElement, options = {}) {
        this.video = videoElement;
        this.width = options.width || 640;
        this.height = options.height || 480;
        this.fps = options.fps || 30;
        this.facingMode = options.facingMode || 'user';

        this.mediaStream = null;
        this.isRunning = false;
    }

    async requestPermission() {
        try {
            const stream = await navigator.mediaDevices.getUserMedia({
                video: {
                    width: { ideal: this.width },
                    height: { ideal: this.height },
                    frameRate: { ideal: this.fps },
                    facingMode: this.facingMode
                },
                audio: false
            });
            return stream;
        } catch (e) {
            console.error('[VideoCapture] Permission denied:', e);
            throw e;
        }
    }

    async start() {
        if (!this.mediaStream) {
            this.mediaStream = await this.requestPermission();
        }

        this.video.srcObject = this.mediaStream;
        this.video.setAttribute('playsinline', true);
        this.video.setAttribute('autoplay', true);
        this.video.setAttribute('muted', true);

        try {
            await this.video.play();
        } catch (e) {
            console.warn('[VideoCapture] Auto play prevented:', e);
        }

        this.isRunning = true;
        console.log('[VideoCapture] Started');
    }

    stop() {
        this.isRunning = false;
        if (this.mediaStream) {
            this.mediaStream.getTracks().forEach(t => t.stop());
            this.mediaStream = null;
        }
        if (this.video) {
            this.video.srcObject = null;
            this.video.pause();
        }
        console.log('[VideoCapture] Stopped');
    }

    getStream() {
        return this.mediaStream;
    }

    getVideoElement() {
        return this.video;
    }

    static async listDevices() {
        try {
            const devices = await navigator.mediaDevices.enumerateDevices();
            return devices.filter(d => d.kind === 'videoinput');
        } catch (e) {
            return [];
        }
    }
}

window.VideoCapture = VideoCapture;
