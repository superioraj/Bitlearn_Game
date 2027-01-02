// Page text. Korean is written in index.html; English replaces every element marked data-i18n.
// STR holds the strings that scripts build at run time, in both languages.

export const EN = {
  back: '← Menu', loading: 'Loading the model…', tagline: 'A micro:bit walker guarding the world of 0 and 1',
  m_single: 'Hold the bit world against numbers and symbols', m_sim: 'Drive one Bitrun yourself', m_set: 'Language and display', m_foot: '↑ ↓ select · ENTER run',
  lg_digit: 'Drops by 1 with each hit; at 1 it turns back into a bit', lg_bang: 'Stops, then charges straight at you', lg_what: 'Vanishes and comes back somewhere else', lg_hash: 'Slow, but it blocks your bolts',
  sim_lede: 'Drive one Bitrun here. The view loads the delivered files (GLB and runtime module) as they are.',
  tb_format: 'Format', tb_size: 'Real size', tb_scale: 'Game scale', tb_axes: 'Forward / left',
  keys: 'Drag to orbit · wheel to zoom · W A S D to drive · Space for laser (hold to charge)',
  g_drive: 'DRIVE', d_fwd: 'Forward', d_left: 'Left', d_stop: 'Stop', d_right: 'Right', d_back: 'Back', l_rev: 'Cam speed', b_laser: 'Laser', b_hit: 'Take hit', b_break: 'Break apart',
  h_fire: 'Tap the Laser button or Space for one bolt. Hold 2 s for a medium bolt; hold past 3 s and release for a strong one.',
  g_aim: 'LASER AIM', l_yaw: 'Left/right', l_pitch: 'Up/down', h_aim: 'Bolts leave the LED matrix and fly where you aim. The LED face rocks between 14° and 24°, but the direction holds.',
  g_face: 'LED FACE', h_led: 'Click LEDs to draw your own face. While the laser charges, the LEDs fill from the outer ring inward.',
  g_health: 'HEALTH', h_health: 'The three AAA cells on the back show health.',
  g_color: 'COLOURS', h_color: 'Pick a part, then a colour. The body and each of the four leg plates can be painted separately.',
  g_view: 'DISPLAY', t_ink: 'Ink outline', t_hit: 'Hit boxes', t_sock: 'Sockets', t_wire: 'Wireframe', v_tps: 'Third person', v_front: 'Front', v_side: 'Side',
  g_clips: 'BAKED GLB CLIPS', h_clips: 'Baked clips for engines that do not use the runtime module, such as Unity, Unreal or Godot. Any drive button returns to runtime driving.',
  s1_h: 'What the source model showed', s1_p: 'The uploaded package\'s <code>model.json</code> was decoded and split by colour and connected piece, and the cam-and-slot mechanism was solved again without a physics engine.',
  f1_s: 'triangles · 10 render meshes', f1_d: '44 colour groups, no UVs or normals. Two shader materials: opaque and acrylic.',
  f2_s: '32,742 triangles', f2_d: 'Seven 3.8 mm screw threads inside the stand-offs. They cannot be seen from outside, so all were removed. The battery springs, 3,883 triangles (6 %), became plain cylinders.',
  f3_s: 'mean body pitch · 14.3–24.1°', f3_d: 'The bar that guides the leg slots sits 11.55 mm ahead of the servo shaft, so with the feet down the body leans back and the face looks up. Shaft height is 39.6–41.3 mm, matching 39.9–41.2 mm from the original physics check.',
  f4_s: 'advance per cam turn', f4_d: 'Assumes no slip. The original physics simulation gave 18.5–28.0 mm. Walking is computed from the cam angle alone.',
  f5_s: 'closed parts facing inward', f5_d: 'Mirrored copies had reversed faces. Closed parts now face outward; 4,543 open edges remain, so materials stay double-sided.',
  b_src: 'Source', lg_hidden: 'Hidden screw threads', lg_spring: 'Battery springs', lg_keep: 'Visible shapes',
  th_tri: 'Triangles', th_vert: 'Vertices', th_calls: 'Draw calls', th_file: 'File', th_use: 'Use', use0: 'Close-ups, menu, cutscenes', use1: 'Default for play', use2: 'Far away, many enemies',
  s2_h: 'What is in the asset',
  tree: `Bitrun                     <em>root · under the feet, +Z forward</em>
├─ chassis                 <em>body · height and tilt move here</em>
│  ├─ cam_L / cam_R        <em>servo rotor stacks · turn about X</em>
│  ├─ leg_L_0, leg_L_1     <em>left leg plates, inner and outer (opposite phase)</em>
│  ├─ leg_R_0, leg_R_1
│  ├─ battery_1 … 3        <em>health cells · go out from the top</em>
│  ├─ face_led             <em>25 LEDs · 5×5 emissive texture</em>
│  ├─ socket_laser         <em>laser origin · centre of the LED matrix</em>
│  ├─ socket_battery
│  ├─ socket_fx_servo_L / _R
│  └─ hit_core · hit_frame · hit_leg_L / _R
└─ socket_camera_target    <em>third-person camera target</em>`,
  th_clip: 'Clip', th_len: 'Length', th_loop: 'Loop', th_what: 'What it does', yes: 'Yes', no: 'No',
  c_idle: 'Servos twitch now and then; the body rocks a little', c_walk: 'One cam turn. Playback speed equals turns per second', c_turn: 'Cams counter-rotate; turns on the spot',
  c_fire: 'Recoil tips the body back slightly. The engine draws the LED flash and the bolt', c_hit: 'Body rocks back and recovers', c_death: 'Tips over backwards and lies on its back',
  th_hb: 'Hit box', th_part: 'Part', th_dmg: 'Damage', hb_core: 'micro:bit and batteries', hb_frame: 'Frame and servos', hb_leg: 'Leg stacks',
  th_rp: 'Robot part', th_job: 'Job in the game',
  j_led: 'Laser emitter, charge meter and face. While charging, the outer 16 LEDs fill by 2 s and all 25 by 3 s',
  p_bat: '3 AAA batteries', j_bat: 'Three health cells. The camera looks at the back, so no HUD is needed',
  p_servo: '2 servos and cams', j_servo: 'Differential drive: forward, back and turning on the spot, no strafing',
  p_ear: 'Ear holes on the breakout board', j_ear: 'Left empty. A place to mount gear later',
  p_teal: 'Teal plates', j_teal: 'Colour slots. The body and each of the four leg plates have their own material',
  s3_h: 'Things to confirm',
  k1: '<b>The ten-sided side plates turn with the cam.</b> Three plates per side (one teal, two acrylic) have holes that fit the rotating pins and a pocket shaped like the servo horn, so unlike the original web model they are part of the rotor. Tell me if they are fixed to the body on the real robot.',
  k2: '<b>Only the line-tracer module was removed.</b> The blue board, sensor, pins and its screw are gone; the curved acrylic bracket in front stays. Tell me if the bracket should go too.',
  k3: '<b>Laser numbers are placeholders.</b> The aim cone is 40° left and right, 35° up and 25° down from straight ahead, and bolt power is 1, 2 and 4 for normal, medium and strong. Tune them in the game.',
  k4: '<b>The real stride is slow.</b> At game scale 10 and three cam turns a second the robot moves 0.74 m/s. A shooter needs the stride exaggerated with <code>strideGain</code>.',
  k5: '<b>The centre of mass is an estimate.</b> Part weights were guessed, giving 7.3 mm above and 3.2 mm ahead of the shaft. When the left and right cams are out of phase, body pitch is the mean of both sides.',
  ft_files: 'Files', ft_check: 'checked in Three.js 0.170.0 · glTF validator: 0 errors, 0 warnings',
  o_lang: 'LANGUAGE', o_quality: 'GRAPHICS QUALITY', q_high: 'High', q_mid: 'Medium', q_low: 'Low', o_quality_h: 'The number is the triangle count of one robot. Fewer runs lighter.',
  o_pixel: 'PIXEL SCREEN', o_pixel_h: 'Draws the bit world at low resolution with few colours, like a pixel game.',
  o_bot: 'BITRUN GRAPHICS', b_real: 'Real 3D', b_pixel: 'Pixel graphics', o_bot_h: 'Bitrun comes from outside the bit world, so it is drawn as a real 3D model over the pixel world. Pixel graphics draws Bitrun in the same pixels as the world. Not available while the pixel screen is off.', o_ink: 'OUTLINE', o_shadow: 'SHADOWS',
  o_crt: 'CRT EFFECT', o_crt_h: 'Scanlines and screen flicker. They stay off while your device asks for reduced motion, whatever is set here.', on: 'On', off: 'Off', o_keys: 'CONTROLS',
  k_move_k: 'W A S D · arrow keys', k_move: 'Forward, back, turn left and right. On the menu ↑ ↓ choose and Enter runs', k_fire: 'Laser (or click in Single). Hold 2 s for medium; hold past 3 s and release for strong', k_drag_k: 'Mouse', k_drag: 'Single: aim. Simulation: drag to orbit', k_wheel_k: 'Wheel', k_wheel: 'Zoom in Simulation', k_esc: 'Pause in Single. In Setting, Esc goes back to the menu', k_touch_k: 'Touch', k_touch: 'In Single, drag on the left half to move and press the right half for laser',
  o_keys_h: 'Keyboard control works after you click the 3D view once.', o_reset: 'Reset settings', o_saved: 'Settings are saved in this browser only.'
};

export const STR = {
  ko: { stop: '정지', turn: '제자리 선회', speed: (r, g) => `실물 ${r} mm/s · 게임 ${g} m/s`, ready: '대기', charging: s => `모으는 중 ${s} s`, medium: s => `중간 ${s} s`, strong: '강한 레이저 준비', straight: '정면', L: '좌', R: '우', U: '위', D: '아래',
    custom: '직접 그림', runtime: '런타임 구동 중', playing: n => n + ' 재생', looping: n => n + ' 반복 재생', down: '쓰러짐', up: '일으키기', loadingLod: i => `LOD${i} 불러오는 중…`, tris: '삼각형', calls: '드로콜',
    loadFail: m => `모델을 불러오지 못했습니다 (${m}). 페이지를 새로 고쳐 보세요.`, noWebgl: '이 브라우저에서는 WebGL을 쓸 수 없어 3D 화면을 열지 못했습니다.',
    game: { wave: n => String(n).padStart(2, '0'), score: n => String(n).padStart(6, '0'), banner: n => `WAVE ${String(n).padStart(2, '0')}`, title: 'Single', start: '시작', again: '다시 하기', resume: '계속하기', over: '게임 오버', paused: '일시정지',
      intro: '비트런이 비트 세계에 들어왔습니다. 0과 1뿐인 이 세계로 다른 숫자와 기호가 쳐들어옵니다. LED 레이저로 맞혀 0과 1로 되돌리세요.',
      hint: 'W S 전진·후진 · A D 방향 전환 · 마우스로 조준 · 클릭이나 Space로 레이저 (2초 모으면 세기 4, 3초 넘게 모으고 떼면 세기 12) · Esc 일시정지',
      hintTouch: '화면 왼쪽을 끌어 이동과 방향 전환 · 오른쪽을 눌러 레이저 (앞쪽의 가까운 적을 자동 조준 · 2초 모으면 세기 4, 3초 넘게 모으고 떼면 세기 12)',
      result: (w, sc, best) => `WAVE ${w} · 점수 ${sc} · 최고 ${best}`, clear: '웨이브 정리 · 배터리 한 칸 충전', loading: '모델을 불러오는 중입니다…' },
    parts: { all: '전체', body: '몸체', leg_L_0: '왼다리 안', leg_L_1: '왼다리 밖', leg_R_0: '오른다리 안', leg_R_1: '오른다리 밖' }, presets: {}, titles: { single: 'Single', simulation: 'Simulation', options: 'Setting' } },
  en: { stop: 'Stopped', turn: 'Turning on the spot', speed: (r, g) => `real ${r} mm/s · game ${g} m/s`, ready: 'Ready', charging: s => `Charging ${s} s`, medium: s => `Medium ${s} s`, strong: 'Strong shot ready', straight: 'Straight', L: 'L', R: 'R', U: 'Up', D: 'Down',
    custom: 'Custom', runtime: 'Runtime driving', playing: n => n + ' playing', looping: n => n + ' looping', down: 'Knock down', up: 'Stand up', loadingLod: i => `Loading LOD${i}…`, tris: 'triangles', calls: 'draw calls',
    loadFail: m => `The model could not be loaded (${m}). Try reloading the page.`, noWebgl: 'This browser cannot use WebGL, so the 3D view could not open.',
    game: { wave: n => String(n).padStart(2, '0'), score: n => String(n).padStart(6, '0'), banner: n => `WAVE ${String(n).padStart(2, '0')}`, title: 'Single', start: 'Start', again: 'Play again', resume: 'Resume', over: 'Game over', paused: 'Paused',
      intro: 'Bitrun has entered the bit world. Only 0 and 1 belong here, and other numbers and symbols are breaking in. Hit them with the LED laser to turn them back into 0 and 1.',
      hint: 'W S forward and back · A D turn · aim with the mouse · click or Space for laser (charge 2 s for power 4; hold past 3 s and release for power 12) · Esc to pause',
      hintTouch: 'Drag on the left half to move and turn · press the right half for laser (aims at the nearest enemy ahead; charge 2 s for power 4; hold past 3 s and release for power 12)',
      result: (w, sc, best) => `WAVE ${w} · score ${sc} · best ${best}`, clear: 'Wave cleared · one battery cell recharged', loading: 'Loading the model…' },
    parts: { all: 'All', body: 'Body', leg_L_0: 'Left inner', leg_L_1: 'Left outer', leg_R_0: 'Right inner', leg_R_1: 'Right outer' },
    presets: { '원본 청록': 'Original teal', '주황 경고': 'Orange alert', '빨강 돌격': 'Red assault', '보라 야간': 'Violet night', '라임 정찰': 'Lime scout', '짝짝이': 'Mismatched' }, titles: { single: 'Single', simulation: 'Simulation', options: 'Setting' } }
};
