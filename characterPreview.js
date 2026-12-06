// characterPreview.js
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';

let previewRenderer, previewScene, previewCamera;
let characterGroup;
let animId = null;
let clock;
let mixer;

export function initCharacterPreview(canvasId = 'character-preview') {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;

    const w = canvas.clientWidth  || 320;
    const h = canvas.clientHeight || 420;

    previewRenderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        alpha: true, 
    });
    previewRenderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    previewRenderer.setSize(w, h, false);
    previewRenderer.shadowMap.enabled = true;
    previewRenderer.shadowMap.type = THREE.PCFSoftShadowMap;

    previewScene = new THREE.Scene();
    previewCamera = new THREE.PerspectiveCamera(35, w / h, 0.1, 100);
    previewCamera.position.set(0, 1.5, 4.5);
    previewCamera.lookAt(0, 1.0, 0);

    const hemi = new THREE.HemisphereLight(0xffffff, 0x334455, 0.9);
    previewScene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xffffff, 2.2);
    keyLight.position.set(3, 5, 4);
    keyLight.castShadow = true;
    previewScene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xed8e18, 1.2);
    rimLight.position.set(-3, 2, -2);
    previewScene.add(rimLight);

    const dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.6/');
    const gltfLoader = new GLTFLoader();
    gltfLoader.setDRACOLoader(dracoLoader);

    gltfLoader.load('https://rgtsgame.github.io/models/soldier.glb', (gltf) => {
        characterGroup = gltf.scene;
        
        characterGroup.scale.set(1.2, 1.2, 1.2);
        characterGroup.position.set(0, 0, 0);
        characterGroup.rotation.y = Math.PI / 4;

        characterGroup.traverse((child) => {
            if (child.isMesh) {
                child.castShadow = true;
                child.receiveShadow = true;
            }
        });

        if (gltf.animations.length > 0) {
            mixer = new THREE.AnimationMixer(characterGroup);
            const action = mixer.clipAction(gltf.animations[0]);
            action.play();
        }

        previewScene.add(characterGroup);
    });

    const onResize = () => {
        const nw = canvas.clientWidth  || 320;
        const nh = canvas.clientHeight || 420;
        previewRenderer.setSize(nw, nh, false);
        previewCamera.aspect = nw / nh;
        previewCamera.updateProjectionMatrix();
    };
    addEventListener('resize', onResize);

    clock = new THREE.Clock();
    animate();
}

// NEW: Call this from your mouse move event!
export function updatePreviewRotation(deltaX) {
    if (characterGroup) {
        // Adjust the 0.01 multiplier to make it spin faster or slower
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

export function disposeCharacterPreview() {
    stopCharacterPreview();
    if (previewScene) {
        previewScene.traverse(obj => {
            if (obj.geometry) obj.geometry.dispose();
            if (obj.material) {
                if (Array.isArray(obj.material)) obj.material.forEach(m => m.dispose());
                else obj.material.dispose();
            }
        });
    }
    if (previewRenderer) {
        previewRenderer.dispose();
        previewRenderer = null;
    }
}