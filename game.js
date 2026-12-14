import * as THREE from 'three';
import {
    getCamera, getClock, toggleHitboxes, getLoadedMeshes,
    spawnBulletTracer,
    getRemotePlayerMeshes, findRemoteIdByObject, kickGun,
    remotePlayers
} from './renderer.js';
import { soundManager, syncManager, isGameActive } from './main.js';

const keys = {};
const direction = new THREE.Vector3();
let yaw = 0, pitch = 0;

let colliders = [];
let collidableMeshes = [];
let spawnPoints = [];
let localPlayer = null;

const PLAYER_HEIGHT = 1.7;
const PLAYER_RADIUS = 0.4;
const GRAVITY = 30;
const JUMP_FORCE = 11;
const MOVE_SPEED = 12;
const STEP_HEIGHT = 0.6;
const MIN_DISTANCE = PLAYER_RADIUS * 2;

const SLIDE_SPEED = 22;
const SLIDE_DURATION = 0.55;
const SLIDE_COOLDOWN = 1.2;
const SLIDE_HEIGHT = 0.9;
let slideTimer = 0;
let slideCooldownTimer = 0;
let isSliding = false;
const slideDir = new THREE.Vector3();

let lastShootTime = 0;
let isMouseDown = false;
const WEAPONS = {
    ak47: { name: 'AK-47', damage: 15, fireRate: 100, range: 100, maxAmmo: 30, maxReserve: 1000, reloadTime: 1800, isMelee: false, isAuto: true, pellets: 1 },
    pistol: { name: 'Pistol', damage: 20, fireRate: 300, range: 50, maxAmmo: 12, maxReserve: 100, reloadTime: 1200, isMelee: false, isAuto: false, pellets: 1 },
    mp5: { name: 'MP5', damage: 28, fireRate: 76, range: 60, maxAmmo: 35, maxReserve: 105, reloadTime: 1500, isMelee: false, isAuto: true, pellets: 1 },
    shotgun: { name: 'SPAS-12', damage: 12, fireRate: 800, range: 30, maxAmmo: 6, maxReserve: 24, reloadTime: 2500, isMelee: false, isAuto: false, pellets: 8 },
    sniper: { name: 'AWP', damage: 100, fireRate: 1500, range: 300, maxAmmo: 5, maxReserve: 15, reloadTime: 3000, isMelee: false, isAuto: false, pellets: 1 },
    knife: { name: 'Knife', damage: 500, fireRate: 500, range: 6, maxAmmo: Infinity, maxReserve: Infinity, reloadTime: 0, isMelee: true, isAuto: false },
};

let currentWeaponKey = 'ak47';
let weaponState = {
    ak47: { ammo: 30, reserve: 90 },
    mp5: { ammo: 35, reserve: 105 },
    shotgun: { ammo: 6, reserve: 24 },
    sniper: { ammo: 5, reserve: 15 },
    pistol: { ammo: 12, reserve: 48 },
    knife: { ammo: Infinity, reserve: Infinity },
};

let isReloading = false;
let reloadStartTime = 0;
let reloadDuration = 1800;

let bobTimer = 0;
const BOB_SPEED = 7;
const BOB_AMOUNT = 0.08;

let recoilPitch = 0;
let recoilYaw = 0;
const RECOIL_RECOVERY = 15;

let shakeIntensity = 0;
const SHAKE_DECAY = 15;
const SHAKE_STRENGTH = 0.5;

const raycaster = new THREE.Raycaster();
const downVector = new THREE.Vector3(0, -1, 0);

const isTouchDevice = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);
let isMobile = isTouchDevice;

const mobileState = {
    moveX: 0, moveY: 0, jumping: false, shooting: false, sliding: false,
    lookTouchId: null, lastLookX: 0, lastLookY: 0,
    joystickTouchId: null, joystickCenterX: 0, joystickCenterY: 0,
};

let mobileUI = null;
let joystickKnob = null;
let joystickBase = null;
let fireBtn = null;
let jumpBtn = null;
let slideBtn = null;
let reloadBtn = null;
let weaponBtns = [];

export function initInput(canvas) {
    canvas.addEventListener('click', () => {
        if (localPlayer && localPlayer.alive === false) return;
        if (!isMobile) canvas.requestPointerLock();
    });

    document.addEventListener('mousemove', (e) => {
        if (isMobile) return;
        if (document.pointerLockElement !== canvas) return;
        yaw -= e.movementX * 0.002;
        pitch -= e.movementY * 0.002;
        pitch = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, pitch));
    });

    addEventListener('keydown', (e) => {
        if (!isGameActive) return;

        keys[e.code] = true;
        if (e.code === 'KeyH') toggleHitboxes(colliders);
        if (e.code === 'KeyC') tryStartSlide();
        if (e.code === 'KeyR') reload();
        if (e.code === 'Digit1') switchWeapon(1);
        if (e.code === 'Digit2') switchWeapon(2);
        if (e.code === 'Digit3') switchWeapon(3);
        if (e.code === 'Digit4') switchWeapon(4);
        if (e.code === 'Digit5') switchWeapon(5);
        if (e.code === 'Digit6') switchWeapon(6);
    });
    addEventListener('keyup', (e) => keys[e.code] = false);

    addEventListener('mousedown', (e) => {
        if (isMobile) return;
        if (document.pointerLockElement === canvas && e.button === 0) {
            isMouseDown = true;
            shoot();
        }
    });

    addEventListener('mouseup', (e) => {
        if (isMobile) return;
        if (e.button === 0) {
            isMouseDown = false;
        }
    });

    document.addEventListener('pointerlockchange', () => {
        if (document.pointerLockElement !== canvas) {
            isMouseDown = false;
        }
    });

    addEventListener('resize', () => updateResponsiveFOV());

    if (isMobile) {
        buildMobileUI(canvas);
    }
}

function updateResponsiveFOV() {
    const camera = getCamera();
    if (!camera) return;
    const aspect = window.innerWidth / window.innerHeight;
    let baseFov = 75;
    if (aspect < 0.8) baseFov = 85;
    else if (aspect < 1.2) baseFov = 80;
    if (isMobile && window.innerHeight < 500) baseFov += 5;
    camera.fov = baseFov;
    camera.updateProjectionMatrix();
}

// ============================================================
// MOBILE UI
// ============================================================
function buildMobileUI(canvas) {
    if (mobileUI) return;

    mobileUI = document.createElement('div');
    mobileUI.id = 'mobile-ui';
    mobileUI.style.cssText = `
        position: fixed;
        inset: 0;
        pointer-events: none;
        z-index: 9999;
        user-select: none;
        -webkit-user-select: none;
        touch-action: none;
    `;
    document.body.appendChild(mobileUI);

    // ---------- Joystick ----------
    joystickBase = document.createElement('div');
    joystickBase.id = 'mobile-joystick';
    joystickBase.style.cssText = `
        position: absolute;
        left: 30px;
        bottom: 40px;
        width: 120px;
        height: 120px;
        border-radius: 50%;
        background: rgba(255,255,255,0.12);
        border: 2px solid rgba(255,255,255,0.25);
        pointer-events: auto;
        touch-action: none;
    `;
    mobileUI.appendChild(joystickBase);

    joystickKnob = document.createElement('div');
    joystickKnob.id = 'mobile-joystick-knob';
    joystickKnob.style.cssText = `
        position: absolute;
        left: 50%;
        top: 50%;
        width: 50px;
        height: 50px;
        margin-left: -25px;
        margin-top: -25px;
        border-radius: 50%;
        background: rgba(255,255,255,0.35);
        border: 2px solid rgba(255,255,255,0.5);
        pointer-events: none;
        transition: transform 0.05s linear;
    `;
    joystickBase.appendChild(joystickKnob);

    // ---------- Fire button ----------
    fireBtn = createMobileButton('🔥', 'm-btn-fire', {
        right: '40px', bottom: '40px', width: '90px', height: '90px',
        background: 'rgba(255,60,60,0.35)', border: '2px solid rgba(255,100,100,0.6)',
        fontSize: '32px'
    });

    // ---------- Jump button ----------
    jumpBtn = createMobileButton('⤒', 'm-btn-jump', {
        right: '150px', bottom: '40px', width: '70px', height: '70px',
        background: 'rgba(60,160,255,0.35)', border: '2px solid rgba(100,180,255,0.6)',
        fontSize: '26px'
    });

    // ---------- Slide button ----------
    slideBtn = createMobileButton('⟂', 'm-btn-slide', {
        right: '150px', bottom: '130px', width: '70px', height: '70px',
        background: 'rgba(180,60,255,0.35)', border: '2px solid rgba(200,100,255,0.6)',
        fontSize: '24px'
    });

    // ---------- Reload button ----------
    reloadBtn = createMobileButton('⟳', 'm-btn-reload', {
        right: '40px', bottom: '150px', width: '65px', height: '65px',
        background: 'rgba(255,200,60,0.35)', border: '2px solid rgba(255,220,100,0.6)',
        fontSize: '24px'
    });

    // ---------- Weapon buttons ----------
    const weaponSlots = [
        { key: 'ak47', label: 'AK', slot: 1 },
        { key: 'mp5', label: 'MP5', slot: 2 },
        { key: 'shotgun', label: 'SPAS', slot: 3 },
        { key: 'sniper', label: 'AWP', slot: 4 },
        { key: 'pistol', label: 'PST', slot: 5 },
        { key: 'knife', label: '🔪', slot: 6 },
    ];

    weaponSlots.forEach((w, i) => {
        const btn = createMobileButton(w.label, `m-btn-weapon-${w.slot}`, {
            left: '20px',
            top: `${100 + i * 52}px`,
            width: '60px',
            height: '44px',
            fontSize: '13px',
            background: 'rgba(255,255,255,0.15)',
            border: '1px solid rgba(255,255,255,0.3)',
            padding: '0',
            fontWeight: 'bold',
            color: '#fff'
        });
        btn.style.letterSpacing = '0.5px';
        btn.addEventListener('touchstart', (e) => {
            e.stopPropagation();
            e.preventDefault();
            switchWeapon(w.slot);
        }, { passive: false });
        weaponBtns.push({ el: btn, slot: w.slot });
    });

    // ---------- Touch look (on canvas area) ----------
    // We listen on the mobileUI background itself (pointer-events: none won't receive)
    // So we attach to canvas for look touches
    canvas.addEventListener('touchstart', handleCanvasTouchStart, { passive: false });
    canvas.addEventListener('touchmove', handleCanvasTouchMove, { passive: false });
    canvas.addEventListener('touchend', handleCanvasTouchEnd, { passive: false });
    canvas.addEventListener('touchcancel', handleCanvasTouchEnd, { passive: false });

    // ---------- Joystick touch handling ----------
    setupJoystickTouch();

    // ---------- Button touch handlers ----------
    setupFireButton();
    setupJumpButton();
    setupSlideButton();
    setupReloadButton();

    updateResponsiveFOV();
}

function createMobileButton(text, id, styles) {
    const btn = document.createElement('div');
    btn.id = id;
    btn.textContent = text;
    btn.style.cssText = `
        position: absolute;
        display: flex;
        align-items: center;
        justify-content: center;
        border-radius: 50%;
        color: #fff;
        font-family: Arial, sans-serif;
        pointer-events: auto;
        touch-action: none;
        cursor: pointer;
        ${Object.entries(styles).map(([k, v]) => `${k}: ${v};`).join(' ')}
    `;
    mobileUI.appendChild(btn);
    return btn;
}

// ---------- Joystick ----------
function setupJoystickTouch() {
    const maxDist = 40;

    joystickBase.addEventListener('touchstart', (e) => {
        e.stopPropagation();
        e.preventDefault();
        const touch = e.changedTouches[0];
        mobileState.joystickTouchId = touch.identifier;

        const rect = joystickBase.getBoundingClientRect();
        mobileState.joystickCenterX = rect.left + rect.width / 2;
        mobileState.joystickCenterY = rect.top + rect.height / 2;
    }, { passive: false });

    // Listen on document for move/end so finger can leave the base
    document.addEventListener('touchmove', (e) => {
        if (mobileState.joystickTouchId === null) return;
        for (const touch of e.changedTouches) {
            if (touch.identifier === mobileState.joystickTouchId) {
                e.preventDefault();
                let dx = touch.clientX - mobileState.joystickCenterX;
                let dy = touch.clientY - mobileState.joystickCenterY;
                const dist = Math.hypot(dx, dy);
                if (dist > maxDist) {
                    dx = (dx / dist) * maxDist;
                    dy = (dy / dist) * maxDist;
                }
                // Normalize to -1..1
                mobileState.moveX = dx / maxDist;
                mobileState.moveY = dy / maxDist;

                joystickKnob.style.transform = `translate(${dx}px, ${dy}px)`;
                break;
            }
        }
    }, { passive: false });

    const endJoystick = (e) => {
        if (mobileState.joystickTouchId === null) return;
        for (const touch of e.changedTouches) {
            if (touch.identifier === mobileState.joystickTouchId) {
                mobileState.joystickTouchId = null;
                mobileState.moveX = 0;
                mobileState.moveY = 0;
                joystickKnob.style.transform = 'translate(0px, 0px)';
                break;
            }
        }
    };
    document.addEventListener('touchend', endJoystick, { passive: false });
    document.addEventListener('touchcancel', endJoystick, { passive: false });
}

// ---------- Fire button ----------
function setupFireButton() {
    fireBtn.addEventListener('touchstart', (e) => {
        e.stopPropagation();
        e.preventDefault();
        mobileState.shooting = true;
        isMouseDown = true;
        shoot();
    }, { passive: false });

    fireBtn.addEventListener('touchend', (e) => {
        e.stopPropagation();
        e.preventDefault();
        mobileState.shooting = false;
        isMouseDown = false;
    }, { passive: false });

    fireBtn.addEventListener('touchcancel', (e) => {
        mobileState.shooting = false;
        isMouseDown = false;
    }, { passive: false });
}

// ---------- Jump button ----------
function setupJumpButton() {
    jumpBtn.addEventListener('touchstart', (e) => {
        e.stopPropagation();
        e.preventDefault();
        mobileState.jumping = true;
    }, { passive: false });

    jumpBtn.addEventListener('touchend', (e) => {
        e.stopPropagation();
        e.preventDefault();
        mobileState.jumping = false;
    }, { passive: false });

    jumpBtn.addEventListener('touchcancel', () => {
        mobileState.jumping = false;
    }, { passive: false });
}

// ---------- Slide button ----------
function setupSlideButton() {
    slideBtn.addEventListener('touchstart', (e) => {
        e.stopPropagation();
        e.preventDefault();
        tryStartSlide();
    }, { passive: false });
}

// ---------- Reload button ----------
function setupReloadButton() {
    reloadBtn.addEventListener('touchstart', (e) => {
        e.stopPropagation();
        e.preventDefault();
        reload();
    }, { passive: false });
}

// ---------- Touch look on canvas ----------
function handleCanvasTouchStart(e) {
    for (const touch of e.changedTouches) {
        // Only start look if this touch is on the right half (or not on UI)
        if (mobileState.lookTouchId === null) {
            mobileState.lookTouchId = touch.identifier;
            mobileState.lastLookX = touch.clientX;
            mobileState.lastLookY = touch.clientY;
            break;
        }
    }
}

function handleCanvasTouchMove(e) {
    if (mobileState.lookTouchId === null) return;
    for (const touch of e.changedTouches) {
        if (touch.identifier === mobileState.lookTouchId) {
            const dx = touch.clientX - mobileState.lastLookX;
            const dy = touch.clientY - mobileState.lastLookY;
            mobileState.lastLookX = touch.clientX;
            mobileState.lastLookY = touch.clientY;

            const sensitivity = 0.004;
            yaw -= dx * sensitivity;
            pitch -= dy * sensitivity;
            pitch = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, pitch));
            break;
        }
    }
}

function handleCanvasTouchEnd(e) {
    if (mobileState.lookTouchId === null) return;
    for (const touch of e.changedTouches) {
        if (touch.identifier === mobileState.lookTouchId) {
            mobileState.lookTouchId = null;
            break;
        }
    }
}

// ============================================================
// GAME LOGIC (unchanged from original except mobile hooks)
// ============================================================

function tryStartSlide() {
    if (!localPlayer || !localPlayer.alive) return;
    if (!localPlayer.onGround) return;
    if (slideCooldownTimer > 0) return;
    if (isSliding) return;

    isSliding = true;
    slideTimer = SLIDE_DURATION;
    slideCooldownTimer = SLIDE_COOLDOWN;

    const dir = getMoveInputDirection();
    if (dir.lengthSq() > 0.0001) {
        slideDir.copy(dir).normalize();
    } else {
        slideDir.set(-Math.sin(yaw), 0, -Math.cos(yaw)).normalize();
    }
}

function getMoveInputDirection() {
    const out = new THREE.Vector3(0, 0, 0);
    let ix = 0, iz = 0;

    if (isMobile) {
        ix = mobileState.moveX;
        iz = mobileState.moveY;
        if (Math.hypot(ix, iz) < 0.15) return out;
    } else {
        if (keys['KeyW']) iz -= 1;
        if (keys['KeyS']) iz += 1;
        if (keys['KeyA']) ix -= 1;
        if (keys['KeyD']) ix += 1;
        if (ix === 0 && iz === 0) return out;
    }

    const forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));

    out.x = forward.x * -iz + right.x * ix;
    out.z = forward.z * -iz + right.z * ix;
    return out;
}

function reload() {
    if (!localPlayer || !localPlayer.alive) return;
    if (isReloading) return;

    const weapon = WEAPONS[currentWeaponKey];
    const state = weaponState[currentWeaponKey];

    if (weapon.isMelee) return;
    if (state.ammo >= weapon.maxAmmo) return;
    if (state.reserve <= 0) return;

    isReloading = true;
    reloadStartTime = performance.now();
    reloadDuration = weapon.reloadTime;

    soundManager.play('reload_start', 0.7, 1.0);
    import('./main.js').then(m => m.hud?.showReloading?.());
}

function shoot() {
    if (!localPlayer || !localPlayer.alive) return;
    if (isReloading) return;

    const weapon = WEAPONS[currentWeaponKey];
    const state = weaponState[currentWeaponKey];

    if (!weapon.isMelee && state.ammo <= 0) {
        reload();
        return;
    }

    const now = performance.now();
    if (now - lastShootTime < weapon.fireRate) return;
    lastShootTime = now;
    shakeIntensity = 0.5;

    if (!weapon.isMelee) {
        state.ammo--;
        import('./main.js').then(m => {
            m.hud?.setAmmo(state.ammo, weapon.maxAmmo, state.reserve);
            if (state.ammo === 0) m.hud?.showAmmoWarning?.();
        });

        recoilPitch += (weapon.damage / 100) * 0.15;
        recoilYaw += (Math.random() - 0.5) * 0.05;

        const randomPitch = 0.95 + Math.random() * 0.1;
        soundManager.play('shoot', weapon.isMelee ? 0.5 : 0.8, randomPitch);

        kickGun(weapon.damage);
    } else {
        soundManager.play('sword_attack', 0.5, 0.9 + Math.random() * 0.2);
        import('./renderer.js').then(m => m.triggerKnifeSlash());
    }

    const crosshair = document.getElementById('crosshair-container');
    if (crosshair) {
        crosshair.style.setProperty('--spread', '12px');
        setTimeout(() => {
            crosshair.style.setProperty('--spread', '4px');
        }, 100);
    }

    const camera = getCamera();
    const dir = camera.getWorldDirection(new THREE.Vector3());
    const gunOffset = new THREE.Vector3(0.2, -0.2, -0.5).applyMatrix4(camera.matrixWorld);

    if (!weapon.isMelee) {
        syncManager?.sendShoot(gunOffset, dir);
    }

    const pelletCount = weapon.pellets || 1;

    for (let i = 0; i < pelletCount; i++) {
        const shootRaycaster = new THREE.Raycaster();

        if (pelletCount > 1) {
            const spread = 0.08;
            const spreadX = (Math.random() - 0.5) * spread;
            const spreadY = (Math.random() - 0.5) * spread;
            shootRaycaster.setFromCamera(new THREE.Vector2(spreadX, spreadY), camera);
        } else {
            shootRaycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
        }

        shootRaycaster.far = weapon.range;

        const hitsMap = shootRaycaster.intersectObjects(collidableMeshes, false);
        const hitsRemote = shootRaycaster.intersectObjects(getRemotePlayerMeshes(), true);

        const wallDist = hitsMap.length ? hitsMap[0].distance : Infinity;
        const remDist = hitsRemote.length ? hitsRemote[0].distance : Infinity;

        if (remDist < wallDist) {
            const remoteId = findRemoteIdByObject(hitsRemote[0].object);
            if (remoteId) {
                syncManager?.sendHit(remoteId, weapon.damage, hitsRemote[0].point);
                import('./main.js').then(m => m.hud?.showHitmarker());

                if (!weapon.isMelee) {
                    spawnBulletTracer(gunOffset, hitsRemote[0].point, null, true, null);
                }
                continue;
            }
        }

        let hitPoint, hitNormal = null, isHit = false;
        if (hitsMap.length > 0) {
            hitPoint = hitsMap[0].point;
            hitNormal = hitsMap[0].face.normal.clone().transformDirection(hitsMap[0].object.matrixWorld);
            isHit = true;
        } else {
            hitPoint = shootRaycaster.ray.at(weapon.range, new THREE.Vector3());
        }

        if (!weapon.isMelee) {
            spawnBulletTracer(gunOffset, hitPoint, hitNormal, isHit, hitPoint);
        }
    }
}

function switchWeapon(slot) {
    if (!localPlayer || !localPlayer.alive) return;
    if (isReloading) return;

    const keysArr = ['ak47', 'mp5', 'shotgun', 'sniper', 'pistol', 'knife'];
    const newKey = keysArr[slot - 1];
    if (!newKey || newKey === currentWeaponKey) return;

    currentWeaponKey = newKey;
    const weapon = WEAPONS[currentWeaponKey];
    const state = weaponState[currentWeaponKey];

    syncManager?.send([17, newKey]);

    import('./main.js').then(m => {
        m.hud?.setAmmo(state.ammo, weapon.maxAmmo, state.reserve);
        m.hud?.setWeaponName?.(weapon.name);
        m.hud?.highlightSlot?.(slot);
    });

    import('./renderer.js').then(m => m.setViewWeapon?.(newKey));
    soundManager.play('switch', 0.4, 1.0);

    // Highlight active mobile weapon button
    weaponBtns.forEach(b => {
        if (b.slot === slot) {
            b.el.style.background = 'rgba(100,255,100,0.45)';
            b.el.style.border = '2px solid rgba(100,255,100,0.9)';
        } else {
            b.el.style.background = 'rgba(255,255,255,0.15)';
            b.el.style.border = '1px solid rgba(255,255,255,0.3)';
        }
    });
}

function buildOBB(mesh) {
    const m = mesh.userData.originalData;
    const isPlane = m.type === 'plane';

    if (isPlane) {
        return {
            isSlope: true,
            mesh: mesh,
            position: new THREE.Vector3(mesh.position.x, mesh.position.y, mesh.position.z),
            halfSize: new THREE.Vector3(0, 0, 0),
            rotation: mesh.rotation.clone()
        };
    }

    let sx = 1, sy = 1, sz = 1;
    if (Array.isArray(m.size)) {
        sx = m.size[0];
        sy = m.size[1];
        sz = m.size[2];
    }

    return {
        isSlope: false,
        mesh: mesh,
        position: new THREE.Vector3(mesh.position.x, mesh.position.y, mesh.position.z),
        halfSize: new THREE.Vector3(sx / 2, sy / 2, sz / 2),
        rotation: mesh.rotation.clone()
    };
}

export function initGame(mapData) {
    const meshes = getLoadedMeshes();
    collidableMeshes = meshes.filter(mesh => mesh.userData.collidable);
    colliders = collidableMeshes.map(mesh => buildOBB(mesh));
    spawnPoints = mapData.spawnPoints || [];

    const spawnPos = getRandomSpawnPoint(spawnPoints);

    localPlayer = {
        position: spawnPos,
        velocityY: 0,
        onGround: false,
        alive: true,
    };

    weaponState = {
        ak47: { ammo: WEAPONS.ak47.maxAmmo, reserve: WEAPONS.ak47.maxReserve },
        mp5: { ammo: WEAPONS.mp5.maxAmmo, reserve: WEAPONS.mp5.maxReserve },
        shotgun: { ammo: WEAPONS.shotgun.maxAmmo, reserve: WEAPONS.shotgun.maxReserve },
        sniper: { ammo: WEAPONS.sniper.maxAmmo, reserve: WEAPONS.sniper.maxReserve },
        pistol: { ammo: WEAPONS.pistol.maxAmmo, reserve: WEAPONS.pistol.maxReserve },
        knife: { ammo: Infinity, reserve: Infinity },
    };
    currentWeaponKey = 'ak47';

    isSliding = false;
    slideTimer = 0;
    slideCooldownTimer = 0;
    updateResponsiveFOV();
}

function getPenetration(x, z, obb, buffer = PLAYER_RADIUS) {
    const dx = x - obb.position.x;
    const dz = z - obb.position.z;
    const cos = Math.cos(-obb.rotation.y);
    const sin = Math.sin(-obb.rotation.y);

    const localX = dx * cos - dz * sin;
    const localZ = dx * sin + dz * cos;

    const extentX = obb.halfSize.x + buffer;
    const extentZ = obb.halfSize.z + buffer;

    if (Math.abs(localX) < extentX && Math.abs(localZ) < extentZ) {
        const overlapX = extentX - Math.abs(localX);
        const overlapZ = extentZ - Math.abs(localZ);

        if (overlapX < overlapZ) {
            const pushDir = Math.sign(localX) || 1;
            return {
                pushX: Math.cos(obb.rotation.y) * overlapX * pushDir,
                pushZ: Math.sin(obb.rotation.y) * overlapX * pushDir
            };
        } else {
            const pushDir = Math.sign(localZ) || 1;
            return {
                pushX: -Math.sin(obb.rotation.y) * overlapZ * pushDir,
                pushZ: Math.cos(obb.rotation.y) * overlapZ * pushDir
            };
        }
    }
    return null;
}

function resolveCollisions(x, y, z, isGrounded, buffer = PLAYER_RADIUS) {
    let finalX = x;
    let finalZ = z;
    let steppedUp = false;

    const checkHeight = y + (PLAYER_HEIGHT / 2);
    const playerCenter = new THREE.Vector3(finalX, checkHeight, finalZ);

    const directions = [
        new THREE.Vector3(1, 0, 0),
        new THREE.Vector3(-1, 0, 0),
        new THREE.Vector3(0, 0, 1),
        new THREE.Vector3(0, 0, -1)
    ];

    const collisionRay = new THREE.Raycaster();
    collisionRay.far = buffer + 0.1;

    for (const c of colliders) {
        if (c.isSlope) continue;

        const feetY = y;
        const headY = y + PLAYER_HEIGHT;

        if (headY > c.position.y - c.halfSize.y && feetY < c.position.y + c.halfSize.y) {
            const topOfBox = c.position.y + c.halfSize.y;

            if (topOfBox <= feetY + STEP_HEIGHT) {
                if (isGrounded) {
                    const distToCenter = Math.hypot(finalX - c.position.x, finalZ - c.position.z);
                    if (distToCenter < Math.max(c.halfSize.x, c.halfSize.z) + buffer) {
                        y = topOfBox + 0.01;
                        steppedUp = true;
                        continue;
                    }
                }
            }

            for (const dir of directions) {
                collisionRay.set(playerCenter, dir);
                const intersects = collisionRay.intersectObject(c.mesh, false);

                if (intersects.length > 0) {
                    const hit = intersects[0];
                    const pushDist = buffer - hit.distance;

                    if (pushDist > 0) {
                        let normal = hit.face.normal.clone();
                        normal.transformDirection(c.mesh.matrixWorld);
                        normal.y = 0;
                        normal.normalize();

                        finalX += normal.x * pushDist;
                        finalZ += normal.z * pushDist;

                        playerCenter.x = finalX;
                        playerCenter.z = finalZ;
                    }
                }
            }
        }
    }
    return { x: finalX, z: finalZ, y: y, stepped: steppedUp };
}

function getGroundHeight(x, z, currentY) {
    let highestY = 0;

    for (const c of colliders) {
        if (c.isSlope) continue;
        const topY = c.position.y + c.halfSize.y;

        if (currentY >= topY - 0.5 && topY > highestY) {
            const dx = x - c.position.x;
            const dz = z - c.position.z;
            const cos = Math.cos(-c.rotation.y);
            const sin = Math.sin(-c.rotation.y);
            const localX = dx * cos - dz * sin;
            const localZ = dx * sin + dz * cos;

            if (Math.abs(localX) < c.halfSize.x + PLAYER_RADIUS &&
                Math.abs(localZ) < c.halfSize.z + PLAYER_RADIUS) {
                highestY = topY;
            }
        }
    }

    raycaster.set(new THREE.Vector3(x, currentY, z), downVector);
    raycaster.far = PLAYER_HEIGHT + 1.5;
    const boxMeshes = collidableMeshes.filter(m => m.userData.originalData.type === 'box');
    const intersects = raycaster.intersectObjects(boxMeshes, false);

    if (intersects.length > 0) {
        const hit = intersects[0];
        if (hit.point.y > highestY && hit.point.y <= currentY + 0.2) {
            highestY = hit.point.y;
        }
    }
    return highestY;
}

export function updateGame() {
    if (!localPlayer) return;

    if (localPlayer.alive === false) {
        const cam = getCamera();
        cam.position.copy(localPlayer.position);
        return;
    }

    const camera = getCamera();
    const dt = Math.min(getClock().getDelta(), 0.1);

    if (isReloading) {
        const progress = Math.min(1, (performance.now() - reloadStartTime) / reloadDuration);
        import('./renderer.js').then(m => m.setReloadState?.(true, progress));

        if (performance.now() - reloadStartTime >= reloadDuration) {
            const weapon = WEAPONS[currentWeaponKey];
            const state = weaponState[currentWeaponKey];
            const needed = weapon.maxAmmo - state.ammo;
            const taken = Math.min(needed, state.reserve);

            state.ammo += taken;
            state.reserve -= taken;
            isReloading = false;

            import('./renderer.js').then(m => m.setReloadState?.(false, 0));
            import('./main.js').then(m => {
                m.hud?.setAmmo(state.ammo, weapon.maxAmmo, state.reserve);
                m.hud?.hideReloading?.();
            });
        }
    }

    if (slideCooldownTimer > 0) {
        slideCooldownTimer -= dt;
        if (slideCooldownTimer < 0) slideCooldownTimer = 0;
    }

    if (isSliding) {
        slideTimer -= dt;
        if (slideTimer <= 0) {
            isSliding = false;
            slideTimer = 0;
        }
    }

    updateSlideButtonState();

    direction.set(0, 0, 0);
    let inputX = 0, inputZ = 0;

    if (isMobile) {
        inputX = mobileState.moveX;
        inputZ = mobileState.moveY;
        if (Math.hypot(inputX, inputZ) < 0.15) { inputX = 0; inputZ = 0; }
    } else {
        if (keys['KeyW']) inputZ -= 1;
        if (keys['KeyS']) inputZ += 1;
        if (keys['KeyA']) inputX -= 1;
        if (keys['KeyD']) inputX += 1;
    }

    const inputLen = Math.hypot(inputX, inputZ);
    if (inputLen > 1) { inputX /= inputLen; inputZ /= inputLen; }

    const forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));

    let moveX, moveZ;
    const speed = isSliding ? SLIDE_SPEED : MOVE_SPEED;

    if (isSliding) {
        moveX = slideDir.x * speed * dt;
        moveZ = slideDir.z * speed * dt;
    } else {
        moveX = (forward.x * -inputZ + right.x * inputX) * speed * dt;
        moveZ = (forward.z * -inputZ + right.z * inputX) * speed * dt;
    }

    let nextX = localPlayer.position.x + moveX;
    let nextZ = localPlayer.position.z + moveZ;
    let feetY = localPlayer.position.y - PLAYER_HEIGHT;

    const resolved = resolveCollisions(nextX, feetY, nextZ, localPlayer.onGround);
    nextX = resolved.x;
    nextZ = resolved.z;
    feetY = resolved.y;

    // Player vs Player Collisions
    remotePlayers.forEach(rp => {
        if (!rp.alive) return;

        const dx = nextX - rp.mesh.position.x;
        const dz = nextZ - rp.mesh.position.z;

        const distSq = dx * dx + dz * dz;

        if (distSq < MIN_DISTANCE * MIN_DISTANCE && distSq > 0.001) {
            const dist = Math.sqrt(distSq);
            const pushX = (dx / dist) * (MIN_DISTANCE - dist);
            const pushZ = (dz / dist) * (MIN_DISTANCE - dist);

            nextX += pushX;
            nextZ += pushZ;
        }
    });

    localPlayer.position.x = nextX;
    localPlayer.position.z = nextZ;

    if (resolved.stepped) {
        localPlayer.position.y = feetY + PLAYER_HEIGHT;
        localPlayer.onGround = true;
        localPlayer.velocityY = 0;
    }

    const groundY = getGroundHeight(localPlayer.position.x, localPlayer.position.z, localPlayer.position.y);

    const jumpPressed = isMobile ? mobileState.jumping : keys['Space'];
    if (jumpPressed && localPlayer.onGround && !isSliding) {
        localPlayer.velocityY = JUMP_FORCE;
        localPlayer.onGround = false;
    }

    localPlayer.velocityY -= GRAVITY * dt;
    let nextY = localPlayer.position.y + (localPlayer.velocityY * dt);

    // Ceiling Collision
    if (localPlayer.velocityY > 0) {
        for (const c of colliders) {
            if (c.isSlope) continue;
            const bottomY = c.position.y - c.halfSize.y;
            if (nextY + 0.1 > bottomY && feetY < bottomY) {
                const dx = localPlayer.position.x - c.position.x;
                const dz = localPlayer.position.z - c.position.z;
                if (Math.abs(dx) < c.halfSize.x && Math.abs(dz) < c.halfSize.z) {
                    nextY = bottomY - 0.1;
                    localPlayer.velocityY = 0;
                }
            }
        }
    }

    // Ground Collision
    if (nextY - PLAYER_HEIGHT <= groundY) {
        nextY = groundY + PLAYER_HEIGHT;
        localPlayer.velocityY = 0;
        localPlayer.onGround = true;
    } else {
        localPlayer.onGround = false;
    }

    localPlayer.position.y = nextY;

    // Camera Effects
    recoilPitch -= recoilPitch * RECOIL_RECOVERY * dt;
    recoilYaw -= recoilYaw * RECOIL_RECOVERY * dt;

    if (shakeIntensity > 0) {
        shakeIntensity -= SHAKE_DECAY * dt;
        if (shakeIntensity < 0) shakeIntensity = 0;
    }

    const shakeX = (Math.random() - 0.5) * SHAKE_STRENGTH * shakeIntensity;
    const shakeY = (Math.random() - 0.5) * SHAKE_STRENGTH * shakeIntensity;
    const shakeZ = (Math.random() - 0.5) * SHAKE_STRENGTH * shakeIntensity;
    const shakePitch = (Math.random() - 0.5) * 0.1 * shakeIntensity;
    const shakeYaw = (Math.random() - 0.5) * 0.1 * shakeIntensity;

    const isMoving = Math.hypot(moveX, moveZ) > 0.01 && localPlayer.onGround;

    let bobY = 0;
    let bobX = 0;

    if (isMoving) {
        bobTimer += dt * BOB_SPEED;
        const stepCurveY = Math.abs(Math.sin(bobTimer));
        bobY = -(stepCurveY * BOB_AMOUNT);
        bobX = Math.sin(bobTimer * 0.5) * (BOB_AMOUNT * 0.3);
    } else {
        bobTimer = 0;
    }

    const targetEyeOffset = isSliding ? (SLIDE_HEIGHT - PLAYER_HEIGHT) : 0;
    if (localPlayer._eyeOffset === undefined) localPlayer._eyeOffset = 0;
    localPlayer._eyeOffset += (targetEyeOffset - localPlayer._eyeOffset) * Math.min(1, dt * 18);

    camera.position.copy(localPlayer.position);
    camera.position.x += bobX + shakeX;
    camera.position.y += bobY + shakeY + localPlayer._eyeOffset;
    camera.position.z += shakeZ;

    camera.rotation.order = 'YXZ';
    camera.rotation.y = yaw + recoilYaw + shakeYaw;
    camera.rotation.x = pitch + recoilPitch + shakePitch;

    // Auto-fire (desktop + mobile holding fire button)
    const currentWeapon = WEAPONS[currentWeaponKey];
    if (isMouseDown && !isReloading && currentWeapon.isAuto) {
        shoot();
    }
}

function updateSlideButtonState() {
    if (!isMobile || !mobileUI || !slideBtn) return;
    if (slideCooldownTimer > 0 || isSliding) slideBtn.classList.add('disabled');
    else slideBtn.classList.remove('disabled');
}

export function getYaw() { return yaw; }
export function getPitch() { return pitch; }
export function getLocalPlayer() { return localPlayer; }

export function onServerJoined(serverId) {
    console.log("[game] server assigned id:", serverId);
}

export function onHitConfirmed(targetId, dmg, isKill) {
}

export function onLocalHealth(newHealth) {
    import('./main.js').then(m => {
        m.hud?.setHealth(newHealth);
        m.hud?.flashDamage();
    });
}

export function onLocalDeath() {
    if (!localPlayer) return;
    localPlayer.alive = false;
    isReloading = false;
    import('./renderer.js').then(m => m.setReloadState?.(false, 0));

    if (document.pointerLockElement) {
        document.exitPointerLock();
    }

    import('./main.js').then(m => {
        m.hud?.showDeathOverlay(5);
        m.hud?.hideReloading?.();
        m.soundManager?.play('death', 0.8, 1.0);
    });
}

function getRandomSpawnPoint(spawnPoints) {
    if (!spawnPoints || spawnPoints.length === 0) {
        return new THREE.Vector3(0, 1.7, 0);
    }

    const randomIndex = Math.floor(Math.random() * spawnPoints.length);
    const sp = spawnPoints[randomIndex];

    if (Array.isArray(sp.position)) {
        return new THREE.Vector3(sp.position[0], sp.position[1], sp.position[2]);
    } else {
        return new THREE.Vector3(sp.position.x, sp.position.y, sp.position.z);
    }
}

export function onLocalRespawn(x, y, z) {
    if (!localPlayer) return;
    const randomSpawn = getRandomSpawnPoint(spawnPoints);

    localPlayer.position.set(randomSpawn.x, randomSpawn.y, randomSpawn.z);
    localPlayer.velocityY = 0;
    localPlayer.onGround = false;
    localPlayer.alive = true;

    weaponState = {
        ak47: { ammo: WEAPONS.ak47.maxAmmo, reserve: WEAPONS.ak47.maxReserve },
        mp5: { ammo: WEAPONS.mp5.maxAmmo, reserve: WEAPONS.mp5.maxReserve },
        shotgun: { ammo: WEAPONS.shotgun.maxAmmo, reserve: WEAPONS.shotgun.maxReserve },
        sniper: { ammo: WEAPONS.sniper.maxAmmo, reserve: WEAPONS.sniper.maxReserve },
        pistol: { ammo: WEAPONS.pistol.maxAmmo, reserve: WEAPONS.pistol.maxReserve },
        knife: { ammo: Infinity, reserve: Infinity },
    };
    currentWeaponKey = 'ak47';
    isReloading = false;

    import('./renderer.js').then(m => {
        m.setReloadState?.(false, 0);
        m.setViewWeapon('ak47');
    });

    const cam = getCamera();
    cam.position.copy(localPlayer.position);

    import('./main.js').then(m => {
        m.hud?.hideDeathOverlay();
        m.hud?.setHealth(100);
        m.hud?.setAmmo(WEAPONS.ak47.maxAmmo, WEAPONS.ak47.maxAmmo, WEAPONS.ak47.maxReserve);
        m.hud?.setWeaponName?.('AK-47');
        m.hud?.highlightSlot?.(1);
        m.hud?.hideReloading?.();
    });
}
