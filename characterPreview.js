// characterPreview.js
import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

let previewRenderer, previewScene, previewCamera;
let characterGroup;
let animId = null;
let clock;
let mixer;

export function initCharacterPreview(canvasId = 'character-preview') {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;

    const w = canvas.clientWidth || 320;
    const h = canvas.clientHeight || 420;

    previewRenderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    previewRenderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    previewRenderer.setSize(w, h, false);
    previewRenderer.shadowMap.enabled = true;
    previewRenderer.shadowMap.type = THREE.PCFSoftShadowMap;

    previewScene = new THREE.Scene();

    previewCamera = new THREE.PerspectiveCamera(35, w / h, 0.1, 100);
    previewCamera.position.set(0, 1.5, 4.5);
    previewCamera.lookAt(0, 1.0, 0);

    // Lights
    previewScene.add(new THREE.HemisphereLight(0xffffff, 0x334455, 0.9));
    const keyLight = new THREE.DirectionalLight(0xffffff, 2.2);
    keyLight.position.set(3, 5, 4);
    keyLight.castShadow = true;
    previewScene.add(keyLight);

    const fbxLoader = new FBXLoader();
    const gltfLoader = new GLTFLoader();

    // 1. Load the Idle Character
    fbxLoader.load('https://rgtsgame.github.io/models/Idle.fbx', (fbx) => {
        characterGroup = fbx;

        characterGroup.scale.set(0.025, 0.025, 0.025);
        characterGroup.position.set(0, 0, 0);
        characterGroup.rotation.y = Math.PI / 3;

        characterGroup.traverse((child) => {
            if (child.isMesh) {
                child.castShadow = true;
                child.receiveShadow = true;
            }
        });

        // Play the Idle animation
        if (fbx.animations.length > 0) {
            mixer = new THREE.AnimationMixer(characterGroup);
            const action = mixer.clipAction(fbx.animations[0]);
            action.play();
        }

        previewScene.add(characterGroup);

        // 2. Load the AK-47 and attach it to the right hand
        gltfLoader.load('https://rgtsgame.github.io/models/ak-47.glb', (gunGltf) => {
            const akGun = gunGltf.scene;

            // Find the wrist bone
            let rightHandBone = null;
            characterGroup.traverse((child) => {
                if (child.isBone && child.name === 'mixamorigRightHand') {
                    rightHandBone = child;
                }
            });

            if (rightHandBone) {
                const gunWrapper = new THREE.Group();

                gunWrapper.scale.set(1, 1, 1);

                akGun.scale.set(5, 5, 5);

                akGun.position.set(0.05, 0.8, -1.8);

                akGun.rotation.set(Math.PI / 2, Math.PI, Math.PI / 2);
                
                gunWrapper.add(akGun);
                rightHandBone.add(gunWrapper);
            }
        });
    });

    clock = new THREE.Clock();
    animate();
}

export function updatePreviewRotation(deltaX) {
    if (characterGroup) {
        characterGroup.rotation.y += deltaX * 0.01;
    }
}

function animate() {
    animId = requestAnimationFrame(animate);
    const dt = clock.getDelta();

    if (mixer) {
        mixer.update(dt);
    }

    previewRenderer.render(previewScene, previewCamera);
}

export function stopCharacterPreview() {
    if (animId !== null) {
        cancelAnimationFrame(animId);
        animId = null;
    }
}