class Avatar3D {
    constructor(container) {
        this.container = container;
        this.scene = null;
        this.camera = null;
        this.renderer = null;
        this.avatar = null;
        this.head = null;
        this.leftEye = null;
        this.rightEye = null;
        this.mouth = null;
        this.hair = null;
        this.body = null;
        this.leftArm = null;
        this.rightArm = null;

        this.blendShapes = {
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
            headRoll: 0
        };

        this.targetBlendShapes = { ...this.blendShapes };
        this.energy = 0;
        this.targetEnergy = 0;
        this.time = 0;
        this.initialized = false;
        this.clock = new THREE.Clock();

        this._mouthOverride = false;
        this._scriptMouthEnergy = 0;

        this._init();
    }

    _init() {
        const width = this.container.clientWidth;
        const height = this.container.clientHeight;

        this.scene = new THREE.Scene();
        this.scene.background = new THREE.Color(0x1a1a2e);

        this.camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 1000);
        this.camera.position.set(0, 1.6, 3.2);
        this.camera.lookAt(0, 1.5, 0);

        this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
        this.renderer.setPixelRatio(window.devicePixelRatio);
        this.renderer.setSize(width, height);
        this.renderer.shadowMap.enabled = true;
        this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        this.container.appendChild(this.renderer.domElement);

        this._setupLights();
        this._createAvatar();
        this._addBackground();

        window.addEventListener('resize', () => this._onResize());

        this.initialized = true;
        this._animate();
    }

    _setupLights() {
        const ambient = new THREE.AmbientLight(0xffffff, 0.5);
        this.scene.add(ambient);

        const keyLight = new THREE.DirectionalLight(0xffffff, 1.2);
        keyLight.position.set(3, 5, 3);
        keyLight.castShadow = true;
        keyLight.shadow.mapSize.width = 1024;
        keyLight.shadow.mapSize.height = 1024;
        keyLight.shadow.camera.near = 0.5;
        keyLight.shadow.camera.far = 50;
        keyLight.shadow.camera.left = -5;
        keyLight.shadow.camera.right = 5;
        keyLight.shadow.camera.top = 5;
        keyLight.shadow.camera.bottom = -5;
        this.scene.add(keyLight);

        const fillLight = new THREE.DirectionalLight(0xaaccff, 0.6);
        fillLight.position.set(-3, 2, -2);
        this.scene.add(fillLight);

        const rimLight = new THREE.DirectionalLight(0xff66aa, 0.4);
        rimLight.position.set(0, 4, -4);
        this.scene.add(rimLight);
    }

    _createAvatar() {
        this.avatar = new THREE.Group();
        this.avatar.position.y = -0.5;
        this.scene.add(this.avatar);

        this._createBody();
        this._createHead();
        this._createHair();
        this._createLimbs();

        this.avatar.traverse(obj => {
            if (obj.isMesh) {
                obj.castShadow = true;
                obj.receiveShadow = true;
            }
        });
    }

    _createBody() {
        const bodyGroup = new THREE.Group();
        bodyGroup.position.y = 0.5;
        this.avatar.add(bodyGroup);

        const torsoMat = new THREE.MeshStandardMaterial({
            color: 0x4a90d9,
            roughness: 0.6,
            metalness: 0.1
        });

        const torso = new THREE.Mesh(
            new THREE.CapsuleGeometry(0.28, 0.55, 8, 16),
            torsoMat
        );
        torso.position.y = 0.5;
        bodyGroup.add(torso);

        const collarMat = new THREE.MeshStandardMaterial({
            color: 0xffffff,
            roughness: 0.4
        });
        const collar = new THREE.Mesh(
            new THREE.TorusGeometry(0.18, 0.035, 12, 32),
            collarMat
        );
        collar.position.y = 0.92;
        collar.rotation.x = Math.PI / 2;
        bodyGroup.add(collar);

        const ribbonMat = new THREE.MeshStandardMaterial({
            color: 0xff4466,
            roughness: 0.3,
            metalness: 0.2
        });
        const ribbon = new THREE.Mesh(
            new THREE.BoxGeometry(0.18, 0.06, 0.02),
            ribbonMat
        );
        ribbon.position.set(0, 0.85, 0.26);
        bodyGroup.add(ribbon);

        const ribbonKnot = new THREE.Mesh(
            new THREE.SphereGeometry(0.035, 12, 12),
            ribbonMat
        );
        ribbonKnot.position.set(0, 0.85, 0.28);
        bodyGroup.add(ribbonKnot);

        this.body = bodyGroup;
    }

    _createHead() {
        this.head = new THREE.Group();
        this.head.position.y = 1.55;
        this.avatar.add(this.head);

        const skinMat = new THREE.MeshStandardMaterial({
            color: 0xffe0c8,
            roughness: 0.5,
            metalness: 0.0
        });

        const headMesh = new THREE.Mesh(
            new THREE.SphereGeometry(0.25, 48, 48),
            skinMat
        );
        headMesh.scale.set(1, 1.08, 1);
        this.head.add(headMesh);

        const faceGroup = new THREE.Group();
        this.head.add(faceGroup);

        this._createEyes(faceGroup);
        this._createBrows(faceGroup);
        this._createNose(faceGroup);
        this._createMouth(faceGroup);
        this._createCheeks(faceGroup);
    }

    _createEyes(parent) {
        const eyeWhiteMat = new THREE.MeshStandardMaterial({
            color: 0xffffff,
            roughness: 0.2,
            metalness: 0.0
        });
        const irisMat = new THREE.MeshStandardMaterial({
            color: 0x3d7a5e,
            roughness: 0.1,
            metalness: 0.3
        });
        const pupilMat = new THREE.MeshStandardMaterial({
            color: 0x1a1a1a,
            roughness: 0.0,
            metalness: 0.5
        });
        const highlightMat = new THREE.MeshBasicMaterial({
            color: 0xffffff
        });

        this.leftEye = new THREE.Group();
        this.leftEye.position.set(-0.09, 0.04, 0.22);
        parent.add(this.leftEye);

        this.rightEye = new THREE.Group();
        this.rightEye.position.set(0.09, 0.04, 0.22);
        parent.add(this.rightEye);

        for (const eye of [this.leftEye, this.rightEye]) {
            const white = new THREE.Mesh(
                new THREE.SphereGeometry(0.05, 24, 24),
                eyeWhiteMat
            );
            white.scale.z = 0.4;
            eye.add(white);

            const iris = new THREE.Mesh(
                new THREE.SphereGeometry(0.03, 16, 16),
                irisMat
            );
            iris.position.z = 0.022;
            iris.scale.z = 0.3;
            eye.add(iris);

            const pupil = new THREE.Mesh(
                new THREE.SphereGeometry(0.015, 12, 12),
                pupilMat
            );
            pupil.position.z = 0.03;
            pupil.scale.z = 0.2;
            eye.add(pupil);

            const highlight = new THREE.Mesh(
                new THREE.SphereGeometry(0.008, 8, 8),
                highlightMat
            );
            highlight.position.set(0.008, 0.008, 0.035);
            eye.add(highlight);
        }
    }

    _createBrows(parent) {
        const browMat = new THREE.MeshStandardMaterial({
            color: 0x4a3728,
            roughness: 0.7
        });

        const leftBrow = new THREE.Mesh(
            new THREE.BoxGeometry(0.08, 0.012, 0.005),
            browMat
        );
        leftBrow.position.set(-0.09, 0.125, 0.24);
        leftBrow.rotation.z = 0.1;
        leftBrow.userData.originalY = leftBrow.position.y;
        leftBrow.userData.originalRot = leftBrow.rotation.z;
        this.head.userData.leftBrow = leftBrow;
        parent.add(leftBrow);

        const rightBrow = new THREE.Mesh(
            new THREE.BoxGeometry(0.08, 0.012, 0.005),
            browMat
        );
        rightBrow.position.set(0.09, 0.125, 0.24);
        rightBrow.rotation.z = -0.1;
        rightBrow.userData.originalY = rightBrow.position.y;
        rightBrow.userData.originalRot = rightBrow.rotation.z;
        this.head.userData.rightBrow = rightBrow;
        parent.add(rightBrow);
    }

    _createNose(parent) {
        const noseMat = new THREE.MeshStandardMaterial({
            color: 0xf5d4b8,
            roughness: 0.6
        });

        const nose = new THREE.Mesh(
            new THREE.ConeGeometry(0.02, 0.07, 12),
            noseMat
        );
        nose.position.set(0, -0.02, 0.28);
        nose.rotation.x = -Math.PI / 2;
        parent.add(nose);
    }

    _createMouth(parent) {
        const mouthGroup = new THREE.Group();
        mouthGroup.position.set(0, -0.12, 0.26);
        parent.add(mouthGroup);

        const lipMat = new THREE.MeshStandardMaterial({
            color: 0xe57373,
            roughness: 0.4,
            metalness: 0.1
        });
        const innerMouthMat = new THREE.MeshStandardMaterial({
            color: 0x8b2d3a,
            roughness: 0.8
        });

        const upperLip = new THREE.Mesh(
            new THREE.SphereGeometry(0.055, 16, 12, 0, Math.PI),
            lipMat
        );
        upperLip.scale.set(1, 0.25, 0.15);
        upperLip.rotation.z = Math.PI;
        upperLip.position.y = 0.005;
        upperLip.userData.originalScaleY = 0.25;
        mouthGroup.add(upperLip);

        const lowerLip = new THREE.Mesh(
            new THREE.SphereGeometry(0.055, 16, 12, 0, Math.PI),
            lipMat
        );
        lowerLip.scale.set(1, 0.3, 0.15);
        lowerLip.position.y = -0.012;
        lowerLip.userData.originalScaleY = 0.3;
        lowerLip.userData.originalY = -0.012;
        mouthGroup.add(lowerLip);

        const teeth = new THREE.Mesh(
            new THREE.BoxGeometry(0.08, 0.015, 0.02),
            new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.2 })
        );
        teeth.position.set(0, -0.01, 0.005);
        teeth.visible = false;
        mouthGroup.add(teeth);

        const mouthInterior = new THREE.Mesh(
            new THREE.BoxGeometry(0.07, 0.06, 0.01),
            innerMouthMat
        );
        mouthInterior.position.set(0, -0.025, -0.005);
        mouthInterior.visible = false;
        mouthGroup.add(mouthInterior);

        this.mouth = {
            group: mouthGroup,
            upperLip,
            lowerLip,
            teeth,
            interior: mouthInterior,
            userData: {
                originalSmileUpper: 0.25,
                originalSmileLower: 0.3
            }
        };
    }

    _createCheeks(parent) {
        const blushMat = new THREE.MeshStandardMaterial({
            color: 0xff9999,
            roughness: 0.8,
            transparent: true,
            opacity: 0.4
        });

        const leftBlush = new THREE.Mesh(
            new THREE.SphereGeometry(0.04, 16, 16),
            blushMat
        );
        leftBlush.position.set(-0.16, -0.05, 0.2);
        leftBlush.scale.z = 0.3;
        parent.add(leftBlush);

        const rightBlush = new THREE.Mesh(
            new THREE.SphereGeometry(0.04, 16, 16),
            blushMat
        );
        rightBlush.position.set(0.16, -0.05, 0.2);
        rightBlush.scale.z = 0.3;
        parent.add(rightBlush);
    }

    _createHair() {
        this.hair = new THREE.Group();
        this.hair.position.y = 1.55;
        this.avatar.add(this.hair);

        const hairMat = new THREE.MeshStandardMaterial({
            color: 0x8b6f4e,
            roughness: 0.8,
            metalness: 0.0
        });

        const mainHair = new THREE.Mesh(
            new THREE.SphereGeometry(0.27, 32, 32),
            hairMat
        );
        mainHair.scale.set(1.02, 1.0, 1.02);
        mainHair.position.y = 0.03;
        mainHair.scale.y = 0.95;
        this.hair.add(mainHair);

        const bangsGeo = new THREE.SphereGeometry(0.26, 32, 32);
        const bangs = new THREE.Mesh(bangsGeo, hairMat);
        bangs.position.set(0, -0.02, 0.12);
        bangs.scale.set(1, 0.45, 0.4);
        this.hair.add(bangs);

        const sideLeft = new THREE.Mesh(
            new THREE.CapsuleGeometry(0.04, 0.3, 6, 12),
            hairMat
        );
        sideLeft.position.set(-0.28, -0.15, 0.05);
        sideLeft.rotation.z = 0.15;
        this.hair.add(sideLeft);

        const sideRight = new THREE.Mesh(
            new THREE.CapsuleGeometry(0.04, 0.3, 6, 12),
            hairMat
        );
        sideRight.position.set(0.28, -0.15, 0.05);
        sideRight.rotation.z = -0.15;
        this.hair.add(sideRight);

        const back = new THREE.Mesh(
            new THREE.CapsuleGeometry(0.18, 0.35, 8, 16),
            hairMat
        );
        back.position.set(0, -0.2, -0.12);
        back.rotation.x = 0.2;
        this.hair.add(back);

        const ahoge = new THREE.Mesh(
            new THREE.CapsuleGeometry(0.015, 0.15, 4, 8),
            hairMat
        );
        ahoge.position.set(0, 0.3, 0);
        ahoge.rotation.z = 0.2;
        ahoge.userData.originalRotZ = 0.2;
        this.hair.add(ahoge);
        this.hair.userData.ahoge = ahoge;
    }

    _createLimbs() {
        const sleeveMat = new THREE.MeshStandardMaterial({
            color: 0x4a90d9,
            roughness: 0.6
        });
        const skinMat = new THREE.MeshStandardMaterial({
            color: 0xffe0c8,
            roughness: 0.5
        });

        this.leftArm = new THREE.Group();
        this.leftArm.position.set(-0.38, 1.1, 0);
        this.avatar.add(this.leftArm);

        const leftUpper = new THREE.Mesh(
            new THREE.CapsuleGeometry(0.06, 0.25, 6, 12),
            sleeveMat
        );
        leftUpper.position.y = -0.15;
        leftUpper.rotation.z = 0.3;
        this.leftArm.add(leftUpper);

        const leftForearm = new THREE.Group();
        leftForearm.position.set(-0.08, -0.35, 0);
        this.leftArm.add(leftForearm);

        const leftForearmMesh = new THREE.Mesh(
            new THREE.CapsuleGeometry(0.055, 0.2, 6, 12),
            sleeveMat
        );
        leftForearmMesh.position.y = -0.1;
        leftForearm.add(leftForearmMesh);

        const leftHand = new THREE.Mesh(
            new THREE.SphereGeometry(0.055, 16, 16),
            skinMat
        );
        leftHand.position.y = -0.25;
        leftForearm.add(leftHand);

        this.rightArm = new THREE.Group();
        this.rightArm.position.set(0.38, 1.1, 0);
        this.avatar.add(this.rightArm);

        const rightUpper = new THREE.Mesh(
            new THREE.CapsuleGeometry(0.06, 0.25, 6, 12),
            sleeveMat
        );
        rightUpper.position.y = -0.15;
        rightUpper.rotation.z = -0.3;
        this.rightArm.add(rightUpper);

        const rightForearm = new THREE.Group();
        rightForearm.position.set(0.08, -0.35, 0);
        this.rightArm.add(rightForearm);

        const rightForearmMesh = new THREE.Mesh(
            new THREE.CapsuleGeometry(0.055, 0.2, 6, 12),
            sleeveMat
        );
        rightForearmMesh.position.y = -0.1;
        rightForearm.add(rightForearmMesh);

        const rightHand = new THREE.Mesh(
            new THREE.SphereGeometry(0.055, 16, 16),
            skinMat
        );
        rightHand.position.y = -0.25;
        rightForearm.add(rightHand);
    }

    _addBackground() {
        const bgGroup = new THREE.Group();

        const floor = new THREE.Mesh(
            new THREE.CircleGeometry(5, 64),
            new THREE.MeshStandardMaterial({
                color: 0x16213e,
                roughness: 0.9
            })
        );
        floor.rotation.x = -Math.PI / 2;
        floor.position.y = -1;
        bgGroup.add(floor);

        for (let i = 0; i < 30; i++) {
            const star = new THREE.Mesh(
                new THREE.SphereGeometry(0.01 + Math.random() * 0.03, 8, 8),
                new THREE.MeshBasicMaterial({ color: 0xffffff })
            );
            const r = 6 + Math.random() * 4;
            const theta = Math.random() * Math.PI * 2;
            const phi = Math.random() * Math.PI - Math.PI / 2;
            star.position.set(
                r * Math.cos(phi) * Math.cos(theta),
                r * Math.sin(phi) + 1,
                r * Math.cos(phi) * Math.sin(theta)
            );
            star.userData.twinkleSpeed = 0.5 + Math.random() * 2;
            star.userData.twinkleOffset = Math.random() * Math.PI * 2;
            star.userData.baseOpacity = 0.5 + Math.random() * 0.5;
            bgGroup.add(star);
        }
        this.scene.userData.stars = bgGroup.children.filter(c => c.geometry?.type === 'SphereGeometry' && c !== floor);

        this.scene.add(bgGroup);
    }

    setBlendShapes(blendShapes) {
        for (const key of Object.keys(this.targetBlendShapes)) {
            if (key in blendShapes) {
                this.targetBlendShapes[key] = Math.max(0, Math.min(1, blendShapes[key]));
            }
        }
        if ('headYaw' in blendShapes) this.targetBlendShapes.headYaw = blendShapes.headYaw;
        if ('headPitch' in blendShapes) this.targetBlendShapes.headPitch = blendShapes.headPitch;
        if ('headRoll' in blendShapes) this.targetBlendShapes.headRoll = blendShapes.headRoll;
    }

    setEnergy(energy) {
        this.targetEnergy = Math.max(0, Math.min(1, energy));
    }

    _onResize() {
        const width = this.container.clientWidth;
        const height = this.container.clientHeight;
        this.camera.aspect = width / height;
        this.camera.updateProjectionMatrix();
        this.renderer.setSize(width, height);
    }

    _updateBlendShapes(dt) {
        const smooth = 1 - Math.exp(-dt * 12);
        for (const key of Object.keys(this.blendShapes)) {
            this.blendShapes[key] += (this.targetBlendShapes[key] - this.blendShapes[key]) * smooth;
        }
        this.energy += (this.targetEnergy - this.energy) * smooth;
    }

    _applyFacialExpressions() {
        const bs = this.blendShapes;

        if (this.head) {
            this.head.rotation.y = bs.headYaw * 0.5;
            this.head.rotation.x = bs.headPitch * 0.4;
            this.head.rotation.z = bs.headRoll * 0.3;

            const breathe = Math.sin(this.time * 2.0) * 0.003;
            this.head.position.y = 1.55 + breathe;
        }

        if (this.hair?.userData?.ahoge) {
            const ahoge = this.hair.userData.ahoge;
            ahoge.rotation.z = ahoge.userData.originalRotZ + Math.sin(this.time * 3) * 0.1 + bs.headYaw * 0.2;
        }

        if (this.leftEye) {
            const blinkL = bs.eyeBlinkLeft;
            const wideL = bs.eyeWideLeft;
            this.leftEye.scale.y = 1 - blinkL + wideL * 0.3;
        }
        if (this.rightEye) {
            const blinkR = bs.eyeBlinkRight;
            const wideR = bs.eyeWideRight;
            this.rightEye.scale.y = 1 - blinkR + wideR * 0.3;
        }

        const leftBrow = this.head?.userData?.leftBrow;
        const rightBrow = this.head?.userData?.rightBrow;
        if (leftBrow) {
            leftBrow.position.y = leftBrow.userData.originalY + bs.browUpLeft * 0.03;
            leftBrow.rotation.z = leftBrow.userData.originalRot - bs.browUpLeft * 0.2;
        }
        if (rightBrow) {
            rightBrow.position.y = rightBrow.userData.originalY + bs.browUpRight * 0.03;
            rightBrow.rotation.z = rightBrow.userData.originalRot + bs.browUpRight * 0.2;
        }

        if (this.mouth) {
            const m = this.mouth;
            let open;
            if (this._mouthOverride) {
                open = this._scriptMouthEnergy;
            } else {
                open = Math.max(bs.mouthOpen, bs.jawOpen) * 0.8 + this.energy * 0.2;
            }
            const smile = bs.mouthSmile;
            const frown = bs.mouthFrown;

            m.upperLip.scale.y = m.upperLip.userData.originalScaleY * (1 + smile * 0.5 - frown * 0.3);
            m.lowerLip.scale.y = m.lowerLip.userData.originalScaleY * (1 + open * 2.5 + smile * 0.4 - frown * 0.3);
            m.lowerLip.position.y = m.lowerLip.userData.originalY - open * 0.05;
            m.upperLip.position.x = smile * 0.005;
            m.lowerLip.position.x = smile * 0.005;

            m.teeth.visible = open > 0.15;
            m.interior.visible = open > 0.1;
            m.interior.scale.y = 0.06 + open * 0.15;
            m.teeth.position.y = -0.01 - open * 0.02;
        }

        if (this.body) {
            const bodyBob = Math.sin(this.time * 1.8) * 0.008 + this.energy * 0.015;
            this.body.position.y = 0.5 + bodyBob;
            this.body.rotation.z = Math.sin(this.time * 1.2) * 0.01;
        }

        if (this.leftArm) {
            this.leftArm.rotation.x = Math.sin(this.time * 2.5 + 0.5) * 0.08 + this.energy * 0.3;
            this.leftArm.rotation.z = 0.3 + Math.sin(this.time * 1.5) * 0.05;
        }
        if (this.rightArm) {
            this.rightArm.rotation.x = Math.sin(this.time * 2.5) * 0.08 + this.energy * 0.25;
            this.rightArm.rotation.z = -0.3 - Math.sin(this.time * 1.5 + 0.3) * 0.05;
        }

        if (this.hair) {
            this.hair.position.y = 1.55 + Math.sin(this.time * 2.0 + 0.5) * 0.003;
        }
    }

    _updateStars() {
        if (!this.scene.userData.stars) return;
        for (const star of this.scene.userData.stars) {
            const opacity = star.userData.baseOpacity *
                (0.5 + 0.5 * Math.sin(this.time * star.userData.twinkleSpeed + star.userData.twinkleOffset));
            star.material.opacity = opacity;
            star.material.transparent = true;
        }
    }

    _animate = () => {
        if (!this.initialized) return;
        requestAnimationFrame(this._animate);

        const dt = this.clock.getDelta();
        this.time += dt;

        this._updateBlendShapes(dt);
        this._applyFacialExpressions();
        this._updateStars();

        this.renderer.render(this.scene, this.camera);
    }

    dispose() {
        this.initialized = false;
        if (this.renderer) {
            this.renderer.dispose();
            if (this.renderer.domElement?.parentNode) {
                this.renderer.domElement.parentNode.removeChild(this.renderer.domElement);
            }
        }
    }

    setMouthOverride(enabled) {
        this._mouthOverride = !!enabled;
        if (!enabled) {
            this._scriptMouthEnergy = 0;
        }
    }

    setScriptMouthEnergy(energy) {
        this._scriptMouthEnergy = Math.max(0, Math.min(1, energy));
    }
}

window.Avatar3D = Avatar3D;
