import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';

let scene, camera, renderer, clock;
let soldierModel = null;
let walkModel = null;
const gltfLoader = new GLTFLoader();
const dracoLoader = new DRACOLoader();
dracoLoader.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.6/');
gltfLoader.setDRACOLoader(dracoLoader);
let debugHitboxesGroup = null;
let loadedMeshes = [];
let composer = null;
let uiScene, uiCamera;
let gunRecoilPos = new THREE.Vector3(0, 0, 0);
let gunRecoilRot = new THREE.Vector3(0, 0, 0);

const bulletHoleTexture = new THREE.TextureLoader().load('bullet_hole.png');
const bulletHoles = [];
const MAX_BULLET_HOLES = 50;

const PLAYER_HEIGHT = 1.7;

const KNIFE_SLASH_DURATION = 0.3;
const SWITCH_DURATION = 0.5;

let switchAnimTime = 0;
let currentGunKey = 'ak47';
let knifeSlashTime = 0;
export let gunModels = {};
let isHolstering = false;
let pendingWeaponKey = null;

export let setViewWeapon = (key) => {
    if ((pendingWeaponKey === key) || (!isHolstering && currentGunKey === key)) return;

    isHolstering = true;
    pendingWeaponKey = key;
    switchAnimTime = 0.4;
};

const NO_BLOOM_LAYER = 1;

export const remotePlayers = new Map();

function createGrassTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#4c7a34';
    ctx.fillRect(0, 0, 64, 64);

    for (let i = 0; i < 400; i++) {
        const x = Math.random() * 64;
        const y = Math.random() * 64;
        ctx.fillStyle = Math.random() > 0.5 ? '#5d9441' : '#3b6327';
        ctx.fillRect(x, y, 1.5, 1.5);
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(100, 100);
    texture.magFilter = THREE.NearestFilter;

    return texture;
}

function makeNameTagSprite(name, weaponName = '') {
    const canvas = document.createElement('canvas');
    // Make the canvas wide enough to hold long names
    canvas.width = 1024;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');

    const displayName = String(name).substring(0, 16);
    const displayWeapon = weaponName;

    ctx.font = 'bold 64px Arial';

    // 1. Measure text widths so we can draw the background box perfectly
    const nameWidth = ctx.measureText(displayName).width;
    const dashWidth = ctx.measureText(' - ').width;
    const weaponWidth = displayWeapon ? ctx.measureText(displayWeapon).width : 0;

    const totalWidth = nameWidth + (displayWeapon ? dashWidth + weaponWidth : 0);

    // 2. Draw the background box dynamically based on text length
    const padding = 40;
    const boxWidth = totalWidth + padding * 2;
    const boxHeight = 90;
    const boxX = (canvas.width - boxWidth) / 2;
    const boxY = (canvas.height - boxHeight) / 2;

    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(boxX, boxY, boxWidth, boxHeight);

    // 3. Draw the text centered inside the box
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const textY = canvas.height / 2;
    let currentX = boxX + padding; // Start drawing text after the left padding

    // Draw Name (White)
    ctx.fillStyle = '#ffffff';
    ctx.fillText(displayName, currentX, textY);
    currentX += nameWidth;

    // Draw Weapon (Orange)
    if (displayWeapon) {
        ctx.fillStyle = '#ed8e18';
        ctx.fillText(' - ' + displayWeapon, currentX, textY);
    }

    // 4. Create the Sprite
    const tex = new THREE.CanvasTexture(canvas);
    // Make sure the texture is crisp
    tex.minFilter = THREE.LinearFilter;

    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false }));

    // Adjust the scale of the sprite to fit your game. 
    // Because the canvas is 1024x128, the aspect ratio is 8:1. 
    sprite.scale.set(4, 0.5, 1);
    sprite.position.set(0, 2.2, 0);

    sprite.layers.set(NO_BLOOM_LAYER);

    return sprite;
}

export function initRenderer(canvas) {
    scene = new THREE.Scene();
    const skyColor = 0x87CEEB;
    scene.background = new THREE.Color(skyColor);
    scene.fog = new THREE.Fog(skyColor, 30, 120);

    camera = new THREE.PerspectiveCamera(90, innerWidth / innerHeight, 0.1, 1000);
    camera.layers.enable(NO_BLOOM_LAYER);
    scene.add(camera);

    uiScene = new THREE.Scene();
    uiCamera = new THREE.PerspectiveCamera(90, innerWidth / innerHeight, 0.1, 1000);

    renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    renderer.setSize(innerWidth, innerHeight);
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const renderScene = new RenderPass(scene, camera);

    const bloomPass = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 1.5, 0.4, 0.85);

    bloomPass.renderToScreen = false;

    composer = new EffectComposer(renderer);
    composer.addPass(renderScene);
    composer.addPass(bloomPass);

    const outputPass = new OutputPass();
    composer.addPass(outputPass);

    clock = new THREE.Clock();

    const hemiLight = new THREE.HemisphereLight(0xffffff, 0x444444, 0.8);
    scene.add(hemiLight);

    const sun = new THREE.DirectionalLight(0xffffff, 2.0);
    sun.position.set(30, 50, 20);
    sun.castShadow = true;
    sun.shadow.mapSize.width = 2048;
    sun.shadow.mapSize.height = 2048;
    sun.shadow.camera.near = 0.5;
    sun.shadow.camera.far = 150;
    sun.shadow.camera.left = -60;
    sun.shadow.camera.right = 60;
    sun.shadow.camera.top = 60;
    sun.shadow.camera.bottom = -60;
    scene.add(sun);

    scene.add(tracerGroup);

    loadGunModels();

    addEventListener('resize', () => {
        camera.aspect = innerWidth / innerHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(innerWidth, innerHeight);
        if (composer) {
            composer.setSize(innerWidth, innerHeight);
        }
        if (uiCamera) {
            uiCamera.aspect = innerWidth / innerHeight;
            uiCamera.updateProjectionMatrix();
        }
    });

    const fbxLoader = new FBXLoader();

    fbxLoader.load('https://rgtsgame.github.io/models/Idle.fbx', (fbx) => {
        soldierModel = fbx;
        soldierModel.scale.set(0.02, 0.02, 0.02);
        soldierModel.traverse((child) => {
            if (child.isMesh) { child.castShadow = true; child.receiveShadow = true; }
        });
    });

    fbxLoader.load('https://rgtsgame.github.io/models/walk.fbx', (fbx) => {
        walkModel = fbx;
        walkModel.scale.set(0.02, 0.02, 0.02);

        if (fbx.animations.length > 0) {
            const walkClip = fbx.animations[0];

            walkClip.tracks = walkClip.tracks.filter(track => {
                return !track.name.includes('mixamorigHips.position');
            });
        }

        walkModel.traverse((child) => {
            if (child.isMesh) { child.castShadow = true; child.receiveShadow = true; }
        });
    });

    // 地圖載入部分未完成，你幫我做 :)
    /* gltfLoader.load('https://rgtsgame.github.io/map_arena.glb', (gltf) => {
        const mapModel = gltf.scene;

        mapModel.scale.set(1, 1, 1);
        mapModel.position.set(0, 0, 0);

        mapModel.traverse((child) => {
            if (child.isMesh) {
                child.castShadow = true;
                child.receiveShadow = true;

                child.userData.isMapMesh = true;
            }
        });

        scene.add(mapModel);
        console.log("GLB Map loaded!");
    }); */
}

export const gunConfigs = {
    ak47: { pos: [0.25, -0.2, -0.5], rot: [0, Math.PI, 0], scale: 0.1 },
    mp5: { pos: [0.2, -0.3, -0.5], rot: [0, Math.PI, 0], scale: 1 },
    shotgun: { pos: [0.25, -0.2, -1], rot: [0, Math.PI / 2, 0], scale: 2 },
    sniper: { pos: [0.25, -0.4, -0.6], rot: [0, Math.PI, 0], scale: 0.1 },
    pistol: { pos: [0.3, -0.2, -0.4], rot: [0, Math.PI / 2, 0], scale: 0.1 },
    knife: { pos: [0.5, -0.5, -0.8], rot: [Math.PI / 4, Math.PI, 0], scale: 0.05 }
};

function loadGunModels() {
    const gunFiles = {
        ak47: 'ak-47.glb',
        mp5: 'mp5.glb',
        shotgun: 'spas-12.glb',
        sniper: 'awp.glb',
        pistol: 'pistol.glb',
        knife: 'knife.glb'
    };

    for (const [key, filename] of Object.entries(gunFiles)) {
        gltfLoader.load(`https://rgtsgame.github.io/models/${filename}`, (gltf) => {

            const wrapper = new THREE.Group();
            const config = gunConfigs[key];

            wrapper.position.set(config.pos[0], config.pos[1], config.pos[2]);
            wrapper.rotation.set(config.rot[0], config.rot[1], config.rot[2]);
            wrapper.scale.set(config.scale, config.scale, config.scale);

            const gunModel = gltf.scene;
            gunModel.traverse((child) => {
                if (child.isMesh) {
                    child.castShadow = true;
                    child.receiveShadow = true;
                }
            });

            wrapper.add(gunModel);
            getCamera().add(wrapper);

            gunModels[key] = wrapper;
            wrapper.visible = false;

            // --- THE FIX ---
            // If the AK-47 finishes loading, force it to be visible
            if (key === 'ak47') {
                wrapper.visible = true;
            }
        });
    }
}

export const npcMeshes = [];

export function spawnNPCMesh(id, position) {
    const group = new THREE.Group();
    group.position.set(position[0], position[1], position[2]);

    const bodyMat = new THREE.MeshStandardMaterial({ color: 0xff2222 });
    const headMat = new THREE.MeshStandardMaterial({ color: 0xffccaa });

    const body = new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.2, 0.4), bodyMat);
    body.position.y = 1.0;
    body.castShadow = true;
    group.add(body);

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.4), headMat);
    head.position.y = 1.8;
    head.castShadow = true;
    group.add(head);

    const armL = new THREE.Mesh(new THREE.BoxGeometry(0.25, 1, 0.25), bodyMat);
    armL.position.set(-0.55, 1.0, 0);
    armL.castShadow = true;
    group.add(armL);

    const armR = new THREE.Mesh(new THREE.BoxGeometry(0.25, 1, 0.25), bodyMat);
    armR.position.set(0.55, 1.0, 0);
    armR.castShadow = true;
    group.add(armR);

    group.userData = { id: id, type: 'npc', bodyMesh: body, isDead: false };
    scene.add(group);
    npcMeshes.push(group);
    return group;
}

export function removeNPCMesh(id) {
    const index = npcMeshes.findIndex(n => n.userData.id === id);
    if (index !== -1) {
        scene.remove(npcMeshes[index]);
        npcMeshes.splice(index, 1);
    }
}

export function flashNPC(id) {
    const npc = npcMeshes.find(n => n.userData.id === id);
    if (npc && !npc.userData.isDead) {
        npc.userData.bodyMesh.material.color.setHex(0xffffff);
        setTimeout(() => {
            if (!npc.userData.isDead) npc.userData.bodyMesh.material.color.setHex(0xff2222);
        }, 100);
    }
}

export const remoteGunConfigs = {
    ak47: { pos: [0.25, -0.2, -0.5], rot: [0, Math.PI, 0], scale: 0.1 },
    mp5: { pos: [0.2, -0.3, -0.5], rot: [0, Math.PI, 0], scale: 1 },
    shotgun: { pos: [0.25, -0.2, -1], rot: [0, Math.PI / 2, 0], scale: 2 },
    sniper: { pos: [0.25, -0.4, -0.6], rot: [0, Math.PI, 0], scale: 0.1 },
    pistol: { pos: [0.3, -0.2, -0.4], rot: [0, Math.PI / 2, 0], scale: 0.1 },
    knife: { pos: [0.5, -0.5, -0.8], rot: [Math.PI / 4, Math.PI, 0], scale: 0.05 }
};

export function spawnRemotePlayer(id, name = 'player') {
    if (remotePlayers.has(id)) return;

    const group = new THREE.Group();

    let idleClone = null;
    let walkClone = null;
    let idleGunWrapper = null;
    let walkGunWrapper = null;

    // Helper function to attach the gun to the Head
    const createGunWrapperForModel = (model) => {
        const wrapper = new THREE.Group();
        let headBone = null;

        // Find the Head bone
        if (model) {
            model.traverse((child) => {
                if (child.isBone && child.name === 'mixamorigHead') {
                    headBone = child;
                }
            });
        }

        if (!headBone) return null;

        const weaponOrder = ['ak47', 'mp5', 'shotgun', 'sniper', 'pistol', 'knife'];

        weaponOrder.forEach((key, index) => {
            if (gunModels[key]) {
                const gunClone = gunModels[key].clone();

                // --- POSITION ON HEAD ---
                // We use the characterPreview numbers but adjust them to sit above the head
                gunClone.scale.set(0.02, 0.02, 0.02); // Small scale
                gunClone.position.set(0, 0.5, 0);     // Float above the head
                gunClone.rotation.set(0, 0, 0);       // Face forward
                // -------------------------

                gunClone.visible = (index === 0);

                gunClone.traverse((child) => {
                    if (child.isMesh) {
                        child.castShadow = true;
                        child.receiveShadow = true;
                    }
                });

                wrapper.add(gunClone);
            }
        });

        // Counter-Scale the wrapper to fix Mixamo's bone scale
        const headScale = new THREE.Vector3();
        headBone.getWorldScale(headScale);
        wrapper.scale.set(1 / headScale.x, 1 / headScale.y, 1 / headScale.z);

        headBone.add(wrapper);
        return wrapper;
    };

    // 1. Setup Idle Model & Gun
    if (soldierModel) {
        idleClone = SkeletonUtils.clone(soldierModel);
        idleClone.rotation.y = Math.PI;
        idleClone.visible = true;
        group.add(idleClone);

        if (soldierModel.animations && soldierModel.animations.length > 0) {
            const mixer = new THREE.AnimationMixer(idleClone);
            mixer.clipAction(soldierModel.animations[0]).play();
            idleClone.userData.mixer = mixer;
        }

        idleGunWrapper = createGunWrapperForModel(idleClone);
    }

    // 2. Setup Walk Model & Gun
    if (walkModel) {
        walkClone = SkeletonUtils.clone(walkModel);
        walkClone.rotation.y = Math.PI;
        walkClone.visible = false;
        group.add(walkClone);

        if (walkModel.animations && walkModel.animations.length > 0) {
            const mixer = new THREE.AnimationMixer(walkClone);
            const walkAction = mixer.clipAction(walkModel.animations[0]);
            walkAction.play();
            mixer.update(0);
            walkClone.userData.mixer = mixer;
        }

        walkGunWrapper = createGunWrapperForModel(walkClone);
    }

    // 3. Name Tag & Health Bar
    const nameTag = makeNameTagSprite(name);
    const healthBar = makeHealthBar();
    healthBar.group.position.set(0, 0, 0);

    scene.add(group);
    uiScene.add(nameTag);
    uiScene.add(healthBar.group);

    // 4. Save everything to remotePlayers
    group.userData = { type: 'remotePlayer', id: id };

    remotePlayers.set(id, {
        id,
        name,
        mesh: group,
        idleModel: idleClone,
        walkModel: walkClone,
        idleGunWrapper: idleGunWrapper,
        walkGunWrapper: walkGunWrapper,
        nameTag,
        healthBar,
        targetPos: new THREE.Vector3(0, 0, 0),
        targetYaw: 0,
        targetHealth: 100,
        alive: true,
    });

    return group;
}

export function setRemotePlayerWeapon(id, weaponKey) {
    const rp = remotePlayers.get(id);
    if (!rp) return;

    const weaponOrder = ['ak47', 'mp5', 'shotgun', 'sniper', 'pistol', 'knife'];
    const newIndex = weaponOrder.indexOf(weaponKey);
    const indexToShow = newIndex !== -1 ? newIndex : 0;

    // 1. Swap the 3D gun model
    const swapGun = (wrapper) => {
        if (!wrapper) return;
        wrapper.children.forEach(c => c.visible = false);
        if (wrapper.children[indexToShow]) wrapper.children[indexToShow].visible = true;
    };
    swapGun(rp.idleGunWrapper);
    swapGun(rp.walkGunWrapper);

    // 2. Update the Name Tag text
    // Format the weapon name to uppercase (e.g., 'ak47' -> 'AK-47')
    const weaponNames = {
        ak47: 'AK-47', mp5: 'MP5', shotgun: 'SPAS-12',
        sniper: 'AWP', pistol: 'Pistol', knife: 'Knife'
    };
    const displayWeapon = weaponNames[weaponKey] || '';

    // Remove old tag
    uiScene.remove(rp.nameTag);
    if (rp.nameTag.material.map) rp.nameTag.material.map.dispose();
    if (rp.nameTag.material) rp.nameTag.material.dispose();

    // Create new tag
    rp.nameTag = makeNameTagSprite(rp.name, displayWeapon);
    uiScene.add(rp.nameTag);
}

function makeHealthBar() {
    const bgGeo = new THREE.PlaneGeometry(1.0, 0.12);
    const bgMat = new THREE.MeshBasicMaterial({ color: 0x000000, depthTest: false });
    const bg = new THREE.Mesh(bgGeo, bgMat);

    const fillGeo = new THREE.PlaneGeometry(1.0, 0.10);
    const fillMat = new THREE.MeshBasicMaterial({ color: 0x2ecc71, depthTest: false });
    const fill = new THREE.Mesh(fillGeo, fillMat);
    fill.position.z = 0.001;

    const group = new THREE.Group();
    group.add(bg);
    group.add(fill);
    group.layers.set(NO_BLOOM_LAYER);

    return {
        group,
        fill,
        bg,
        setHealth(h) {
            const pct = Math.max(0, Math.min(1, h / 100));
            fill.scale.x = pct;
            fill.position.x = -(1 - pct) * 0.5;
            const color = pct > 0.5
                ? new THREE.Color(0xff4444).lerp(new THREE.Color(0x2ecc71), (pct - 0.5) * 2)
                : new THREE.Color(0xff4444).lerp(new THREE.Color(0xffaa00), pct * 2);
            fill.material.color.copy(color);
        },
        dispose() {
            bgGeo.dispose(); bgMat.dispose();
            fillGeo.dispose(); fillMat.dispose();
        },
    };
}

export function removeRemotePlayer(id) {
    const rp = remotePlayers.get(id);
    if (!rp) return;

    scene.remove(rp.mesh);
    rp.mesh.traverse(obj => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) obj.material.dispose();
    });

    if (rp.nameTag) {
        uiScene.remove(rp.nameTag);
        if (rp.nameTag.material.map) rp.nameTag.material.map.dispose();
        if (rp.nameTag.material) rp.nameTag.material.dispose();
    }

    if (rp.healthBar) {
        uiScene.remove(rp.healthBar.group);
        rp.healthBar.dispose();
    }

    remotePlayers.delete(id);
}

export function updateRemotePlayers(dt) {
    const lerp = 1 - Math.pow(0.001, dt);
    const cam = camera;

    remotePlayers.forEach(rp => {
        if (!rp.alive) {
            rp.healthBar.group.visible = false;
            rp.nameTag.visible = false;

            if (rp.mesh.userData.walkAction) {
                rp.mesh.userData.walkAction.timeScale = 1.5;
            }
            if (rp.mesh.userData.mixer) {
                rp.mesh.userData.mixer.update(dt);
            }

            rp.mesh.position.lerp(rp.targetPos, lerp);

            let dy = rp.targetYaw - rp.mesh.rotation.y;
            while (dy > Math.PI) dy -= Math.PI * 2;
            while (dy < -Math.PI) dy += Math.PI * 2;
            rp.mesh.rotation.y += dy * lerp;
            return;
        }

        const distToTarget = rp.mesh.position.distanceTo(rp.targetPos);
        const isMoving = distToTarget > 0.05;

        // 2. Swap Idle and Walk Models
        if (rp.idleModel && rp.walkModel) {
            if (isMoving) {
                rp.idleModel.visible = false;
                rp.walkModel.visible = true;
            } else {
                rp.idleModel.visible = true;
                rp.walkModel.visible = false;
            }
        }

        if (rp.idleModel && rp.idleModel.userData.mixer) {
            rp.idleModel.userData.mixer.update(dt);
        }
        if (rp.walkModel && rp.walkModel.userData.mixer) {
            rp.walkModel.userData.mixer.timeScale = 1.0;
            rp.walkModel.userData.mixer.update(dt);
        }

        // 4. Move and rotate the group
        rp.mesh.position.lerp(rp.targetPos, lerp);

        let dy = rp.targetYaw - rp.mesh.rotation.y;
        while (dy > Math.PI) dy -= Math.PI * 2;
        while (dy < -Math.PI) dy += Math.PI * 2;
        rp.mesh.rotation.y += dy * lerp;

        // 5. Update UI positions
        rp.nameTag.position.set(
            rp.mesh.position.x,
            rp.mesh.position.y + 2.2,
            rp.mesh.position.z
        );
        rp.healthBar.group.position.set(
            rp.mesh.position.x,
            rp.mesh.position.y + 2.5,
            rp.mesh.position.z
        );
        if (cam) {
            rp.healthBar.group.quaternion.copy(cam.quaternion);
        }
    });
}

export function updateRemotePlayer(id, x, y, z, rx, ry) {
    const rp = remotePlayers.get(id);
    if (!rp) return;
    rp.targetPos.set(x, y - PLAYER_HEIGHT, z);
    rp.targetYaw = ry;
}

export function hideRemotePlayer(id) {
    const rp = remotePlayers.get(id);
    if (!rp) return;
    rp.alive = false;
    if (rp.healthBar) rp.healthBar.group.visible = false;

    rp.mesh.userData.targetRotX = -Math.PI / 2;
    rp.mesh.userData.targetY = 0.2;

}

export function showRemotePlayer(id, x, y, z) {
    const rp = remotePlayers.get(id);
    if (!rp) return;
    rp.alive = true;
    rp.mesh.visible = true;
    rp.mesh.position.set(x, y - PLAYER_HEIGHT, z);
    rp.targetPos.set(x, y - PLAYER_HEIGHT, z);
    rp.targetHealth = 100;
    rp.healthBar?.setHealth(100);
    if (rp.healthBar) rp.healthBar.group.visible = true;

    rp.mesh.rotation.x = 0;
    rp.mesh.userData.targetRotX = 0;
    rp.mesh.userData.targetY = 0;
}

export function getRemotePlayerMeshes() {
    const out = [];
    remotePlayers.forEach(rp => {
        if (rp.alive) out.push(rp.mesh);
    });
    return out;
}

export function findRemoteIdByObject(obj) {
    let cur = obj;
    while (cur) {
        if (cur.userData && cur.userData.remoteId) return cur.userData.remoteId;
        if (cur.userData && cur.userData.type === 'remotePlayer') return cur.userData.id;
        cur = cur.parent;
    }
    return null;
}

export function setRemotePlayerHealth(id, health) {
    const rp = remotePlayers.get(id);
    if (!rp) return;
    if (health < rp.targetHealth) flashRemotePlayer(id);
    rp.targetHealth = health;
    rp.healthBar?.setHealth(health);
}

export function flashRemotePlayer(id) {
    const rp = remotePlayers.get(id);
    if (!rp || !rp.alive) return;

    rp.mesh.traverse((child) => {
        if (child.isMesh && child.material) {
            if (!child.userData.originalColor) {
                child.userData.originalColor = child.material.color.clone();
            }
            child.material.color.setHex(0xff0000); // Flash Red
        }
    });

    clearTimeout(rp._flashTimer);
    rp._flashTimer = setTimeout(() => {
        if (rp.alive) {
            rp.mesh.traverse((child) => {
                if (child.isMesh && child.material && child.userData.originalColor) {
                    child.material.color.copy(child.userData.originalColor);
                }
            });
        }
    }, 100);
}

export async function loadMap(url) {
    const res = await fetch(url);
    const data = await res.json();

    loadedMeshes.forEach(m => scene.remove(m));
    loadedMeshes = [];

    for (const m of data.meshes) {
        let geo;
        if (m.type === 'box') {
            geo = new THREE.BoxGeometry(...m.size);
        } else if (m.type === 'plane') {
            geo = new THREE.PlaneGeometry(...m.size);
        }

        let mat;
        if (m.type === 'plane') {
            mat = new THREE.MeshStandardMaterial({ map: createGrassTexture(), roughness: 1.0 });
        } else {
            mat = new THREE.MeshStandardMaterial({ color: m.material.color, roughness: 0.7 });
        }

        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(m.position[0], m.position[1], m.position[2]);
        mesh.rotation.set(m.rotation[0] || 0, m.rotation[1] || 0, m.rotation[2] || 0);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.userData.id = m.id;
        mesh.userData.collidable = m.collidable;
        mesh.userData.originalData = m;
        scene.add(mesh);
        loadedMeshes.push(mesh);
    }

    for (const p of data.powerups) {
        const color = p.type === 'health' ? 0xff0000 : 0xffff00;
        const mesh = new THREE.Mesh(
            new THREE.SphereGeometry(0.4, 16, 16),
            new THREE.MeshStandardMaterial({ color: color, emissive: color, emissiveIntensity: 0.5 })
        );
        const glow = new THREE.PointLight(color, 1, 3);
        mesh.position.set(p.position[0], p.position[1], p.position[2]);
        mesh.add(glow);
        mesh.castShadow = false;
        mesh.userData.id = p.id;
        mesh.userData.type = p.type;
        scene.add(mesh);
    }

    return data;
}

export function getLoadedMeshes() {
    return loadedMeshes;
}

export function toggleHitboxes(colliders) {
    if (debugHitboxesGroup) {
        scene.remove(debugHitboxesGroup);
        debugHitboxesGroup.traverse(obj => {
            if (obj.geometry) obj.geometry.dispose();
            if (obj.material) obj.material.dispose();
        });
        debugHitboxesGroup = null;
        return;
    }

    debugHitboxesGroup = new THREE.Group();
    const debugMat = new THREE.LineBasicMaterial({ color: 0xff0000 });

    for (const c of colliders) {
        if (c.isSlope && c.halfSize.x === 0) {
            const planeGeo = new THREE.PlaneGeometry(120, 120);
            const edges = new THREE.EdgesGeometry(planeGeo);
            const line = new THREE.LineSegments(edges, debugMat);
            line.position.copy(c.position);
            line.rotation.copy(c.rotation);
            debugHitboxesGroup.add(line);
            continue;
        }

        const geo = new THREE.BoxGeometry(
            c.halfSize.x * 2,
            c.halfSize.y * 2,
            c.halfSize.z * 2
        );
        const edges = new THREE.EdgesGeometry(geo);
        const line = new THREE.LineSegments(edges, debugMat);

        line.position.copy(c.position);
        line.rotation.copy(c.rotation);

        geo.dispose();
        debugHitboxesGroup.add(line);
    }

    scene.add(debugHitboxesGroup);
}

let reloadState = {
    active: false,
    progress: 0,
};

export function setReloadState(active, progress = 0) {
    reloadState.active = active;
    reloadState.progress = progress;
}

export function triggerKnifeSlash() {
    if (currentGunKey === 'knife') {
        knifeSlashTime = KNIFE_SLASH_DURATION;
    }
}

export function updateViewModel(time, isMoving) {
    if (isHolstering) {
        switchAnimTime -= 0.016;

        if (switchAnimTime > 0.2) {
            const activeGun = gunModels[currentGunKey];
            if (activeGun) {
                activeGun.position.y -= 0.05;
                activeGun.rotation.x -= 0.1;
                activeGun.rotation.z -= 0.05;
            }
        }
        else if (switchAnimTime <= 0.2 && pendingWeaponKey) {
            for (const k in gunModels) {
                if (gunModels[k]) gunModels[k].visible = false;
            }
            currentGunKey = pendingWeaponKey;
            if (gunModels[currentGunKey]) gunModels[currentGunKey].visible = true;

            pendingWeaponKey = null;
        }

        if (switchAnimTime <= 0) {
            switchAnimTime = 0;
            isHolstering = false;
        }
    }

    const activeGun = gunModels[currentGunKey];
    if (!activeGun) return;

    const config = gunConfigs[currentGunKey];

    let targetX = config.pos[0];
    let targetY = config.pos[1];
    let targetZ = config.pos[2];
    let targetRotX = config.rot[0];
    let targetRotY = config.rot[1];
    let targetRotZ = config.rot[2];

    if (isMoving) {
        targetX += Math.sin(time * 10) * 0.015;
        targetY += Math.cos(time * 20) * 0.015;
    }

    if (reloadState.active) {
        const t = reloadState.progress;
        let dip = 0, tilt = 0, shake = 0;
        if (t < 0.3) {
            const p = t / 0.3;
            dip = easeOutCubic(p) * 0.4; tilt = easeOutCubic(p) * 0.9;
        } else if (t < 0.7) {
            dip = 0.4; tilt = 0.9;
            shake = Math.sin(((t - 0.3) / 0.4) * Math.PI * 6) * 0.04;
        } else {
            const p = (t - 0.7) / 0.3;
            dip = (1 - easeInCubic(p)) * 0.4; tilt = (1 - easeInCubic(p)) * 0.9;
        }
        targetY -= dip;
        targetRotZ += tilt;
        targetX += shake;
    }

    // 3. Knife Slash Animation
    if (knifeSlashTime > 0) {
        knifeSlashTime -= 0.016;
        if (knifeSlashTime < 0) knifeSlashTime = 0;

        const progress = 1 - (knifeSlashTime / KNIFE_SLASH_DURATION); // 0 to 1

        // Sine wave for the slash curve (0 -> 1 -> 0)
        const slashCurve = Math.sin(progress * Math.PI);

        // 1. Move the knife from bottom-right (0.5, -0.5) towards top-left
        targetX -= slashCurve * 0.1;  // Swing left towards center
        targetY += slashCurve * 0.1;  // Swing up

        // 2. Push it slightly forward so it feels like a stab
        targetZ -= slashCurve * 0.1;

        // 3. Rotate the blade to slash
        // We reduce the X rotation (Math.PI/4) to bring the blade up flat
        targetRotX -= slashCurve * 1.0;

        // We add Z rotation to tilt the blade as it cuts
        targetRotZ -= slashCurve * 0.5;

        // We twist the handle slightly
        targetRotY += slashCurve * 0.5;
    }

    if (isHolstering) {
        const totalDuration = 0.4;
        const progress = 1 - (switchAnimTime / totalDuration);

        if (progress < 0.5) {
            const t = progress * 2;
            const ease = easeInCubic(t);
            targetY -= ease * 0.6;
            targetX += ease * 0.1;
            targetRotX -= ease * 1.5;
            targetRotZ -= ease * 0.5;
        } else {
            const t = (progress - 0.5) * 2;
            const ease = easeOutCubic(t);
            targetY -= (1 - ease) * 0.6;
            targetX += (1 - ease) * 0.1;
            targetRotX -= (1 - ease) * 1.5;
            targetRotZ -= (1 - ease) * 0.5;
        }
    }

    const recoverySpeed = 10;

    const _zeroVec = new THREE.Vector3();
    gunRecoilPos.lerp(_zeroVec, recoverySpeed * 0.016);
    gunRecoilRot.lerp(_zeroVec, recoverySpeed * 0.016);

    targetX += gunRecoilPos.x;
    targetY += gunRecoilPos.y;
    targetZ += gunRecoilPos.z;
    targetRotX += gunRecoilRot.x;
    targetRotY += gunRecoilRot.y;
    targetRotZ += gunRecoilRot.z;

    const lerp = 0.25;
    activeGun.position.x += (targetX - activeGun.position.x) * lerp;
    activeGun.position.y += (targetY - activeGun.position.y) * lerp;
    activeGun.position.z += (targetZ - activeGun.position.z) * lerp;
    activeGun.rotation.x += (targetRotX - activeGun.rotation.x) * lerp;
    activeGun.rotation.y += (targetRotY - activeGun.rotation.y) * lerp;
    activeGun.rotation.z += (targetRotZ - activeGun.rotation.z) * lerp;
}

export function kickGun(damage) {
    const force = (damage / 25) * 0.05;

    gunRecoilPos.z += force;
    gunRecoilPos.y += force * 0.5;
    gunRecoilRot.x += force * 2.0;

    gunRecoilRot.y += (Math.random() - 0.5) * force;
}

function easeOutCubic(t) {
    return 1 - Math.pow(1 - t, 3);
}

function easeInCubic(t) {
    return t * t * t;
}

let tracerGroup = new THREE.Group();
let muzzleFlash = null;
const activeTracers = [];

export function spawnBulletTracer(startPos, endPos, hitNormal, isHit, hitPoint, isLocalShot = true) {
    const distance = startPos.distanceTo(endPos);
    if (distance < 0.01) return;

    const geometry = new THREE.CylinderGeometry(0.015, 0.015, distance, 4);
    geometry.translate(0, distance / 2, 0);
    const material = new THREE.MeshBasicMaterial({ color: 0xffff00 });

    if (isLocalShot) {
        if (!muzzleFlash) {
            muzzleFlash = new THREE.PointLight(0xffaa00, 5, 5);
            muzzleFlash.position.set(0.25, -0.2, -0.8);
            getCamera().add(muzzleFlash);
        }
        muzzleFlash.visible = true;
        setTimeout(() => {
            if (muzzleFlash) muzzleFlash.visible = false;
        }, 50);
    }

    if (isHit && hitPoint && hitNormal) {
        spawnBulletHole(hitPoint, hitNormal);
    }

    activeTracers.push({
        geo: geometry,
        mat: material,
        expireAt: performance.now() + 50,
    });
}

export function spawnRemoteTracer(ox, oy, oz, dx, dy, dz) {
    const start = new THREE.Vector3(ox, oy, oz);
    const dir = new THREE.Vector3(dx, dy, dz);
    if (dir.lengthSq() < 1e-6) return;
    dir.normalize();
    const end = start.clone().add(dir.multiplyScalar(100));

    spawnBulletTracer(start, end, null, false, null, false);
}

function spawnBulletHole(position, normal) {
    const mat = new THREE.MeshBasicMaterial({
        map: bulletHoleTexture,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1
    });

    const geo = new THREE.PlaneGeometry(0.4, 0.4);
    const hole = new THREE.Mesh(geo, mat);

    hole.position.copy(position).add(normal.clone().multiplyScalar(0.01));
    hole.lookAt(position.clone().add(normal));

    scene.add(hole);
    bulletHoles.push(hole);

    if (bulletHoles.length > MAX_BULLET_HOLES) {
        const oldHole = bulletHoles.shift();
        scene.remove(oldHole);
        oldHole.geometry.dispose();
        oldHole.material.dispose();
    }
}

function cleanupTracers() {
    const now = performance.now();
    for (let i = activeTracers.length - 1; i >= 0; i--) {
        if (now >= activeTracers[i].expireAt) {
            const t = activeTracers[i];
            tracerGroup.remove(t.mesh);
            t.geo.dispose();
            t.mat.dispose();
            activeTracers.splice(i, 1);
        }
    }
}

export function getScene() { return scene; }
export function getCamera() { return camera; }
export function getClock() { return clock; }

export function render() {
    cleanupTracers();
    if (composer) {
        composer.render();

        renderer.autoClear = false;
        renderer.clearDepth();
        renderer.render(uiScene, camera);
        renderer.autoClear = true;
    } else {
        renderer.render(scene, camera);
    }
}