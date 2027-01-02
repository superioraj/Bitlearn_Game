# 비트런 게임

마이크로비트 캠 보행 로봇 비트런(Bitrun)이 주인공인 3인칭 슈팅 게임과 그 캐릭터 에셋입니다.
`bitrun-threejs` 패키지의 `model.json`을 게임용 캐릭터로 옮겼습니다. 물리 엔진 없이 캠 각도만으로 걷고, 마이크로비트 LED 매트릭스에서 레이저 탄을 쏩니다.
길게 누르면 레이저를 모아 더 센 탄을 쏘고, 몸체와 다리판 네 장의 색을 따로 바꿀 수 있습니다.

## 게임 사이트

`index.html`을 열면 메뉴가 나옵니다. 빌드 과정 없이 정적 파일만으로 돌아갑니다.

| 메뉴 | 내용 |
| --- | --- |
| Single | 3인칭 픽셀 슈팅. 0과 1로 된 비트 세계에 쳐들어오는 숫자와 기호를 LED 레이저로 막습니다 |
| Simulation | 비트런 1대를 직접 몰아 보는 화면. 색 바꾸기, 표정, 체력, 내장 클립 확인 |
| Setting | 언어(한국어·English), 그래픽 품질(LOD), 픽셀 화면, 비트런 그래픽(실물 3D·픽셀), 외곽선, 그림자, CRT 효과, 조작 안내 |

### 화면 스타일

- **P31 녹색 인광 CRT.** 메뉴, 막대, 버튼, 패널은 인광 녹색 한 가지 색조이고, 강조는 마이크로비트 LED 빨강 하나입니다. 색과 글로우 값은 `index.html` 맨 위 `:root` 변수에 있습니다.
- **타이틀 화면.** 가운데 정렬입니다. 위에 BITRUN 엠블럼(LED가 천천히 밝아졌다 어두워짐), 가운데에 비트런, 아래에 메뉴가 있고 ↑ ↓와 Enter로 고릅니다.
- **주사선과 깜빡임**은 Setting의 "CRT 효과"로 끄고 켭니다. 기기의 '동작 줄이기'가 켜져 있으면 설정과 상관없이 꺼집니다.
- **픽셀 화면.** 비트 세계를 CSS 3픽셀(좁은 화면은 2픽셀)당 1픽셀로 작게 그리고, 색을 채널당 8단계로 줄인 뒤(순서 디더) 보간 없이 키웁니다. Setting에서 끄면 전부 매끄러운 화면이 됩니다.
- **비트런은 실물 3D.** 비트런은 바깥 세계에서 들어온 존재라서, 픽셀 세계 위에 원래 해상도의 3D 모델로 그립니다(레이저 탄도 같이). Setting의 "비트런 그래픽"에서 "픽셀 그래픽"을 고르면 세계와 같은 픽셀로 그립니다. 구현은 `js/main.js`의 `draw()`입니다. 로봇과 탄은 렌더 레이어 1에 두고, 세계(작게) → 로봇(크게, 세계의 깊이를 먼저 복사해 가림 처리) → 합성 순서로 그립니다.
- **글꼴.** 글자는 모두 한글 픽셀 글꼴 Galmuri(SIL OFL 1.1, jsDelivr에서 불러옴)입니다. 픽셀이 어긋나지 않는 크기만 씁니다: 본문·버튼 Galmuri14 15px, 작은 글씨 Galmuri11 12px, 제목 Galmuri11 Bold 24·36px, 코드 GalmuriMono11 12px.

### Single 규칙

비트런이 비트 세계에 들어왔습니다. 이 세계에는 0과 1만 있어야 하는데, 다른 숫자와 기호가 쳐들어옵니다.

- 세계는 평평합니다. 바닥 1 m 칸마다 0이나 1이 적혀 있고 가끔 뒤집힙니다. 8칸마다 굵은 줄(바이트)이 지나갑니다. 하늘에는 큰 0과 1이 떠 있습니다.
- 적은 5×7 픽셀 글자를 상자로 세운 것입니다(`js/single.js`의 `FONT`). 맞아서 0이나 1이 되면 초록 비트로 흩어져 바닥에 스며듭니다.

| 적 | 체력 | 움직임 |
| --- | --- | --- |
| 숫자 `2`–`9` | 숫자 − 1 | 맞을 때마다 숫자가 1씩 줄고, 줄수록 빨라집니다. 1이 되면 비트로 돌아갑니다 |
| `!` | 1 | 12 m 안에 들어오면 멈춰서 번쩍인 뒤 곧장 돌진합니다. WAVE 2부터 |
| `?` | 2 | 사라졌다가 다른 방향에서 조금 더 가까이 나타납니다. WAVE 4부터 |
| `#` | 6 | 느리고 큽니다. 맞은 탄은 거기서 멈춥니다(뒤의 적을 가려 줌). WAVE 5부터 |

- 레이저 세기는 보통 1, 2초 모으면 4, 3초 넘게 모으고 떼면 12입니다. 탄은 세기가 남는 동안 적을 뚫고 지나갑니다. 에셋 기본값(1·2·4)을 게임에서 바꿔 쓴 값입니다(`DAMAGE`).
- 점수: 숫자를 1 깎을 때마다 10점, 비트로 되돌리면 20점, 기호는 `!` 40 · `?` 60 · `#` 120점. 최고 점수는 이 브라우저에 저장됩니다.
- 적에게 닿으면 등 뒤 배터리가 한 칸 꺼집니다. 세 칸이 모두 꺼지면 끝나고, 웨이브를 정리할 때마다 한 칸이 다시 찹니다.
- 웨이브는 한쪽에서 몰려옵니다. WAVE 4부터 두 방향, WAVE 8부터 세 방향이고, 웨이브가 오를수록 큰 숫자가 섞이고 더 촘촘하게 옵니다.

| 입력 | 동작 |
| --- | --- |
| W S · ↑ ↓ | 전진, 후진 |
| A D · ← → | 방향 전환. 레이저는 정면 좌우 40° 안에서만 꺾이므로 몸을 돌려야 합니다 |
| 마우스 | 조준. 커서 근처의 적에 조준이 붙습니다 |
| 클릭 · Space | 레이저. 길게 눌러 모으기 |
| Esc · P | 일시정지 |
| 터치 | 화면 왼쪽 절반을 끌어 이동과 방향 전환, 오른쪽 절반을 눌러 레이저(앞쪽의 가까운 적을 자동 조준) |

웨이브 구성, 적의 체력과 속도, 이동 속도는 `js/single.js` 위쪽 상수와 `nextWave()`에 있습니다.

### 구조

| 파일 | 내용 |
| --- | --- |
| `index.html` | 화면 구조와 CRT 스타일. 한국어 문구가 여기 들어 있습니다 |
| `js/main.js` | 메뉴와 화면 전환(`#single`, `#simulation`, `#options`), Simulation, Setting, 렌더러 하나를 화면끼리 나눠 씀 |
| `js/single.js` | Single 게임. 비트 세계 바닥 셰이더, 글자 적, 웨이브, 조준, 카메라, HUD |
| `js/i18n.js` | 영어 문구와 스크립트가 만드는 문구 |
| `js/bitrun-character.js` | 캐릭터 런타임(아래 API). 게임과 예제가 같이 씁니다 |

주소 끝에 `?debug`를 붙이면 콘솔에서 `window.__bitrun`으로 게임 상태를 볼 수 있습니다.

### 실행과 배포

- 내 컴퓨터: 이 폴더에서 `python3 -m http.server 8000`을 실행하고 `http://localhost:8000/`을 엽니다. 파일을 더블클릭해서(`file://`) 열면 모듈과 GLB를 불러오지 못합니다.
- GitHub Pages: 저장소 **Settings → Pages → Build and deployment**에서 Source를 **Deploy from a branch**로, 브랜치와 폴더를 `/ (root)`로 고르면 `https://<계정>.github.io/<저장소>/`에서 열립니다. 모든 경로가 상대 경로라서 따로 고칠 것은 없습니다. `.nojekyll`은 Pages가 파일을 가공하지 않고 그대로 내보내게 합니다.
- Three.js 0.170.0과 Galmuri 글꼴은 jsDelivr CDN에서 불러옵니다. 인터넷 연결이 필요합니다.

## 에셋 파일

| 파일 | 내용 |
| --- | --- |
| `bitrun_LOD0.glb` | 20,080 삼각형 · 0.90 MB · 근접, 메뉴, 컷신 |
| `bitrun_LOD1.glb` | 7,007 삼각형 · 0.41 MB · 플레이 기본 |
| `bitrun_LOD2.glb` | 4,147 삼각형 · 0.28 MB · 원거리, 다수의 적 |
| `js/bitrun-character.js` | Three.js 런타임. 보행, 레이저, 모아 쏘기, 색 바꾸기, 표정, 체력, 히트박스 |
| `example.html` | 최소 예제. W A S D 이동, 마우스 조준, 클릭 발사(길게 누르면 모아 쏘기) |
| `build/` | 원본 `model.json`에서 GLB를 다시 만드는 스크립트 |

세 GLB는 노드 이름, 애니메이션 클립, 소켓, 재질 이름이 모두 같아서 서로 바꿔 끼울 수 있습니다.
glTF 검사기(Khronos glTF-Validator) 결과는 세 파일 모두 오류 0, 경고 0입니다.

## 바로 쓰기 (Three.js 0.170.0)

```js
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createBitrunCharacter } from './js/bitrun-character.js';

const gltf = await new GLTFLoader().loadAsync('bitrun_LOD1.glb');
const bot = createBitrunCharacter(THREE, gltf, { scale: 10, strideGain: 6 });
scene.add(bot.root);

bot.setDrive(1, 0);            // 전진, 선회 (-1..1). 선회 > 0 이면 왼쪽
bot.aimAt(targetWorldPoint);   // 조준 범위 안에서 발사 방향을 목표로 돌림
bot.setTrigger(true);          // 키를 누름: 레이저를 모으기 시작
bot.setTrigger(false);         // 키를 뗌: 누른 시간에 따라 보통·중간·강한 탄이 나감
bot.setColor('leg_L_1', '#F08A24');
const move = bot.update(dt);   // 매 프레임 호출. 걷기와 탄 이동을 처리
```

`example.html`은 이 폴더를 웹 서버로 연 뒤 실행합니다. 원본 패키지와 같은 CDN 주소로 Three.js를 불러옵니다.

## 좌표와 배율

- glTF 2.0, 단위 m, 실물 크기 그대로입니다. 대기 자세에서 177 × 101 × 107 mm(폭 × 높이 × 깊이).
- +Y 위, +Z 전방(마이크로비트 LED 면), +X 로봇 왼쪽. 원본 패키지와 같은 기준입니다.
- 루트 `Bitrun`의 원점은 바닥 위, 서보 축 바로 아래 중앙입니다.
- 게임에서는 10배(`scale: 10`)를 권장합니다. 키 1.0 m, 폭 1.8 m 캐릭터가 됩니다.

## 노드

```
Bitrun                     루트
├─ chassis                 몸체. 높이와 기울기(피치·롤)가 여기서 움직임
│  ├─ cam_L / cam_R        서보 회전 스택. X축 회전
│  ├─ leg_L_0, leg_L_1     왼쪽 다리판 안쪽·바깥쪽 (서로 반대 위상)
│  ├─ leg_R_0, leg_R_1
│  ├─ battery_1 … 3        체력 셀 (1번이 맨 위, 먼저 꺼짐)
│  ├─ face_led             LED 25개. 8×8 발광 텍스처의 좌상단 5×5를 씀
│  ├─ socket_laser         레이저 발사점. LED 매트릭스 중심, +Z가 LED 면 방향
│  ├─ socket_battery
│  ├─ socket_fx_servo_L / socket_fx_servo_R
│  └─ hit_core · hit_frame · hit_leg_L · hit_leg_R
└─ socket_camera_target    3인칭 카메라 주시점
```

`+X`가 로봇 왼쪽이므로 `cam_L`, `leg_L_*`는 `+X` 쪽입니다. 원본 메시 이름(`rotor.right` 등)과는 반대이고, 원본 README의 교정된 좌우(`servo.left` = `+X`)와 같습니다.

## 재질과 색 바꾸기

| 재질 | 쓰임 |
| --- | --- |
| `M_Body` | 몸체의 청록 판과 회전 스택 안쪽 판 |
| `M_Leg_L_0`, `M_Leg_L_1`, `M_Leg_R_0`, `M_Leg_R_1` | 다리판 한 장씩 |
| `M_Plastic`, `M_Metal` | 정점 색(`COLOR_0`)에 원본 CAD 색이 들어 있음 |
| `M_Acrylic` | 반투명(BLEND) |
| `M_Battery` | 체력 셀. 런타임이 셀마다 복제해 밝기를 바꿈 |
| `M_LED` | 발광 텍스처. 표정과 모으기 게이지를 이 텍스처로 그림 |

색을 바꿀 수 있는 자리는 다섯 곳(`body`, `leg_L_0`, `leg_L_1`, `leg_R_0`, `leg_R_1`)이고, 모두 재질의 `baseColor` 하나만 바꾸면 됩니다.

```js
bot.setColor('body', '#7A5BD6');     // 한 곳
bot.setColor('legs', '#2B2F36');     // 다리 네 장 한꺼번에
bot.setColor('all', '#009999');      // 전부
bot.setColors({ body: '#009999', leg_L_0: '#F08A24', leg_R_1: '#7DB928' });
bot.getColors();                      // 저장용: { body, leg_L_0, leg_L_1, leg_R_0, leg_R_1 }
```

배색 여섯 가지가 루트 `extras.colorPresets`에 들어 있습니다(원본 청록, 주황 경고, 빨강 돌격, 보라 야간, 라임 정찰, 짝짝이).
원본 CAD의 면 방향이 일정하지 않아 아크릴을 뺀 재질은 양면(`doubleSided`)입니다.

## 레이저

별도 무기 부품은 없습니다. 탄은 마이크로비트 5×5 LED 매트릭스에서 나갑니다. 색은 마이크로비트 LED 빨강(`#ff3038`)입니다.

| 누른 시간 | 탄 | 세기 | 크기 | 속도 | LED |
| --- | --- | --- | --- | --- | --- |
| 2초 미만 | 보통 | 1 | 가운데 LED 9개 굵기 | × 1.0 | 쏘는 순간 가운데 9개 점등 |
| 2초 이상 | 중간 | 2 | LED 25개 굵기 | × 1.15 | 바깥 줄 16개가 다 켜진 상태 |
| 3초 이상 | 강함 | 4 | 중간의 1.65배 | × 1.35 | 25개 모두 켜지고 맥박처럼 깜빡임 |

- 누르고 있는 동안 LED가 바깥 줄부터 안쪽으로 차오릅니다. 바깥 줄 16개가 2초에, 25개 전부가 3초에 켜집니다.
- 3초가 지나면 모은 상태로 버티다가, 키를 떼는 순간 강한 탄이 나갑니다.
- 모으는 동안 LED 면에 작은 빛 덩이와 은은한 플레어가 생기고, 로봇 자기 부품에 붉은 빛이 비칩니다. 탄에도 같은 플레어가 붙습니다.
- 탄은 총알처럼 날아갑니다. 처음에 살짝 느리게 나가서 0.15초 만에 제 속도가 됩니다.
- 조준 각도는 로봇의 수평 정면 기준입니다. 좌우 40°, 위 35°, 아래 25° 안에서 방향이 꺾입니다(루트 `extras.laser`). LED 면은 걸을 때 14–24° 사이로 흔들리지만 탄의 방향은 변하지 않습니다.
- 목표가 범위 밖이면 범위 끝 방향으로 나가고 `inCone`이 `false`가 됩니다. 그때 몸체를 돌리면 됩니다.

런타임은 탄을 그리고 움직이기만 합니다. 명중 판정은 게임에서 합니다.

```js
for (const bolt of bot.bolts) {
  // bolt.previous → bolt.position 구간으로 판정 (둘 다 월드 좌표)
  const target = hitTest(bolt.previous, bolt.position);
  if (target) { target.damage(bolt.power); bolt.hit(target.point); } // hit()가 탄을 없애고 작은 섬광을 남김
}
```

탄은 `bot.root`가 들어 있는 부모(보통 씬)에 추가됩니다. 다른 곳에 넣으려면 `projectileParent` 옵션을 씁니다.

## 애니메이션 클립

| 클립 | 길이 | 반복 | 내용 |
| --- | --- | --- | --- |
| `Idle` | 3.0 s | 예 | 서보가 잠깐씩 떨며 몸체가 조금 흔들림 |
| `Walk`, `WalkBack` | 1.0 s | 예 | 캠 1회전. 재생 속도가 곧 초당 회전수 |
| `TurnLeft`, `TurnRight` | 1.0 s | 예 | 좌우 캠 역회전, 제자리 선회 |
| `Fire` | 0.3 s | 아니오 | 발사 반동으로 몸체가 살짝 젖혀짐. LED 점등과 탄은 엔진에서 그림 |
| `Hit` | 0.45 s | 아니오 | 몸체가 뒤로 젖혀졌다 돌아옴 |
| `Death` | 1.4 s | 아니오 | 뒤로 넘어가 등으로 누움 |

클립에는 이동(루트 모션)이 들어 있지 않습니다. 이동 거리는 캠 1회전당 24.6 mm(실물)이고, 루트 `extras.gait.strideMmPerRev`에 있습니다.
Three.js에서는 런타임 모듈이 보행·발사·피격을 직접 계산하므로 `Death`만 클립으로 재생합니다. 다른 엔진에서는 클립을 그대로 쓰면 됩니다.

## 소켓과 히트박스

소켓은 `extras.socket = true`인 빈 노드입니다. 히트박스는 `extras.hitbox`에 상자 반치수(m)와 피해 배율이 들어 있는 빈 노드이고, 노드 원점이 상자 중심입니다.

| 히트박스 | 부위 | 피해 배율 |
| --- | --- | --- |
| `hit_core` | 마이크로비트와 배터리 | × 1.5 |
| `hit_frame` | 프레임과 서보 | × 1.0 |
| `hit_leg_L`, `hit_leg_R` | 다리 스택 | × 0.75 |

## 런타임 API

| 호출 | 하는 일 |
| --- | --- |
| `setDrive(forward, turn)` | 차동 구동. 각각 -1..1 |
| `setCamSpeed(left, right)` | 좌우 캠 속도를 초당 회전수로 직접 지정 |
| `aim(yaw, pitch)` / `aimAt(point)` | 수평 정면 기준 각도(rad, 왼쪽과 위가 +) 또는 월드 좌표 조준 |
| `setTrigger(down)` | 누름/뗌. 뗄 때 누른 시간에 맞는 탄을 쏘고 그 탄을 돌려줌 |
| `cancelCharge()` | 모으던 레이저를 쏘지 않고 취소. 일시정지나 사망 때 씀 |
| `fire(level)` | 바로 발사. 0 보통, 1 중간, 2 강함 |
| `bolts` | 날아가는 탄 목록. 각 탄에 `position`, `previous`, `direction`, `power`, `kind`, `hit(point)` |
| `laserRay()` | 다음 탄이 나갈 `{ origin, direction, inCone }` |
| `state.charge`, `state.level`, `state.hold` | 모은 정도(0–1), 단계(0–2), 누른 시간(초). HUD용 |
| `setColor(part, hex)` / `setColors(map)` / `getColors()` | 색 바꾸기 |
| `setLedColor(hex)` | LED, 탄, 플레어 색 |
| `hit(strength)` | 피격 흔들림 |
| `die()` / `revive()` | `Death` 클립 재생 / 복귀 |
| `setFace(name 또는 5행 문자열 배열)` | LED 표정. 이름은 `HAPPY ANGRY SAD SURPRISED TARGET HEART SKULL ASLEEP YES NO` |
| `setHealth(0..3)` | 배터리 셀 밝기 |
| `raycast(raycaster)` | 가장 가까운 히트박스 `{ name, multiplier, point, distance }` |
| `play(name, { loop })` / `stopClip()` | GLB 내장 클립 재생 |
| `update(dt)` | 매 프레임. `{ forward, yaw, speed }` 반환, `rootMotion` 옵션이 켜져 있으면 루트도 이동 |
| `dispose()` | 남은 탄과 섬광을 씬에서 치움 |

옵션(기본값): `scale` 10, `maxRevPerSec` 3, `strideGain` 1, `rootMotion` true, `ledColor` 0xff3038, `boltSpeed` 26, `boltRange` 60, `fireInterval` 0.22, `chargeMid` 2, `chargeFull` 3, `chargeLight` true, `projectileParent`, `layer` 0.
`chargeLight`는 모을 때 켜지는 점광원입니다. 적을 여럿 띄울 때는 끄는 편이 가볍습니다.
`layer`에 0이 아닌 값을 주면 로봇과 탄을 그 렌더 레이어에 둡니다(조명은 모든 레이어에 남음). 로봇만 따로 그리는 패스를 만들 때 쓰고, 그때는 카메라 레이어도 맞춰야 합니다.

## 원본에서 달라진 점

1. **숨은 나사산 제거.** 원본 63,749 삼각형 가운데 32,742개(51 %)가 스탠드오프 안에 든 지름 3.8 mm 나사산 7곳이었습니다. 겉에서 보이지 않아 모두 뺐습니다.
2. **배터리 스프링 단순화.** 3,883 삼각형을 LOD0에서는 원통으로 바꾸고 LOD1부터는 뺐습니다.
3. **라인트레이서 모듈 제거.** 파란 기판, 적외선 센서, 핀, 고정 나사(124조각, 2,752 삼각형)를 뺐습니다. 앞쪽 곡선 아크릴 받침대는 남겼습니다. 받침대도 빼려면 `build.mjs`의 해당 조건 범위를 넓히면 됩니다.
4. **측면 10각 판을 회전부로 옮김.** 한쪽에 세 장(청록 1, 아크릴 2)인 이 판에는 회전 핀이 꼭 맞는 구멍(축에서 ±8.75 mm)과 서보 혼 모양 홈이 있습니다. 원본 웹 모델에서는 몸체에 고정돼 있었습니다. 실물이 다르면 `build.mjs`의 `decagon` 분기를 지우면 됩니다.
5. **면 방향 정리.** 닫힌 면 덩어리 330개 가운데 81개가 뒤집혀 있어 바깥 방향으로 맞췄습니다.
6. **물리 대신 기구학.** 캠 편심 3.512 mm와 가이드 축 위치(축 위 33.2 mm, 앞 11.55 mm)로 다리판 자세를 닫힌 식으로 구하고, 몸체는 질량 중심이 가장 낮아지는 자세에 놓았습니다. 몸체 기울기는 평균 19.2°(14.3–24.1°), 축 높이는 39.6–41.3 mm로, 원본 물리 검증의 몸체 높이 39.9–41.2 mm와 맞습니다.
7. **색 자리 분리.** 청록 부품을 몸체와 다리판 네 장, 다섯 재질로 나눴습니다.

## 알아 둘 근사

- 질량 중심은 부품 무게를 어림한 값(축 위 7.3 mm, 앞 3.2 mm)입니다.
- 좌우 캠 위상이 다를 때 몸체의 앞뒤 기울기는 좌우 평균으로 근사합니다. 높이와 좌우 기울임은 양쪽 발이 바닥에 닿도록 매번 다시 계산합니다.
- 캠 1회전당 24.6 mm는 미끄럼이 없다고 본 값입니다. 원본 물리 시뮬레이션은 18.5–28.0 mm였습니다.
- 실물 보폭 그대로는 게임 배율 10, 초당 3회전에서 0.74 m/s입니다. 슈팅 게임 속도를 내려면 `strideGain`으로 보폭을 과장해야 합니다.
- 조준 범위와 탄의 세기·속도는 임시로 정한 값입니다.

## 다시 빌드

```
cd build
npm install
node build.mjs <bitrun-threejs/model.json 경로> <출력 폴더>
node validate.mjs <출력 폴더>/bitrun_LOD0.glb
```

히트박스, 소켓, 레이저 조준 범위, 배색 프리셋, LOD 단순화 강도는 `build.mjs` 위쪽 상수에서 바꿉니다.
