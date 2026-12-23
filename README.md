# 흔들흔들 스포츠

폰을 리모컨처럼 손에 쥐고 흔들어 하는 가족 게임 모음입니다. 화면은 패드(가로), 리모컨은 스마트폰 브라우저입니다.

## 하는 법

1. 패드에서 `index.html` 을 엽니다(주소는 https).
2. 폰 카메라로 화면의 QR 을 찍고 «움직임 허용»을 누릅니다. 폰을 앞으로 들고 2초 가만히 있으면 준비 끝. (QR 을 못 찍는 폰은 폰에서 같은 주소를 열고 «이 폰을 리모컨으로 쓰기» → 패드에 보이는 숫자 4개를 누릅니다.)
3. 패드에서 게임을 고르고 «시작!». 폰은 한 대를 돌려 써도 되고(볼링), 저마다 이어도 됩니다(4대까지). 폰이 없으면 패드 화면을 손가락으로 밀어서 합니다.

- 볼링: 폰을 좌우로 기울여 설 자리를 잡고, 단추를 꾹 누른 채 팔을 뒤에서 앞으로 흔들다가 앞에서 손을 뗍니다. 세게 흔들수록 빠르고, 떼는 순간 손목을 비틀면 휩니다.
- 테니스: 공이 동그라미에 닿을 때 폰을 휘두릅니다. 서브는 폰을 위로 번쩍 들었다가 내려칩니다.
  - 움직이기: 휘두르지 않을 때 폰을 좌우 · 앞뒤로 기울이면 선수가 그쪽으로 뜁니다. 메뉴 «선수 움직이기»에서 반자동(기본 · 공 쪽으로 천천히 가고 기울이면 빨라짐) · 자동 이동(어린이 · 처음) · 기울여서만 · 카메라를 고릅니다.
  - 카메라(몸으로): 큰 화면 쪽 기기(패드 · 맥)의 카메라가 사람이 서 있는 자리를 읽고, 화면 선수가 따라 움직입니다(폰은 그대로 라켓). 시작하면 카메라 앞 가운데에 서서 2초 가만히 — 그 자리가 기준입니다. 옆으로 가면 선수도 옆으로, 카메라 쪽으로 다가가면 네트 쪽으로 갑니다. 둘이 할 때는 처음에 카메라 화면 왼쪽 사람이 1P · 오른쪽이 2P 이고, 그 뒤로는 옷 색 · 크기로 같은 사람을 따라갑니다(둘이 자리를 바꾸면 «자리 바뀜»이 한 번 뜨고 1P 는 그대로 1P). 화면 왼쪽 아래 작은 창에 카메라 화면과 뼈대 선이 보입니다. 카메라를 허락하지 않았거나 · 카메라가 없거나 · 몸이 2.5초 넘게 안 보이면 저절로 «기울여 이동(반자동)»으로 바뀌고 짧게 알려 줍니다(다시 보이면 몸으로 돌아옴).
  - **카메라 영상은 그 기기 안에서만 씁니다 — 어디에도 보내거나 저장하지 않습니다.** 몸 자리 숫자(어깨 · 엉덩이 위치)와 옷 색 평균만 쓰고, 몸 인식 프로그램은 «카메라»를 고르고 시작할 때만 받습니다.
  - 코스: 일찍 치면 대각선, 늦게 치면 직선. 맞는 순간 손목을 돌리면 그쪽으로 더 밉니다.
  - 기술: 아래→위로 휘두르면 회전 걸기(높이 튐) · 위→아래는 깎아 치기(낮고 느림) · 위로 크게 들면 로브 · 높은 공을 내려치면 스매시.
  - 세기: 세게 휘두를수록 공이 빠릅니다. 너무 세게 휘두르면서 때가 어긋나면 길게 · 옆으로 나갈 수 있습니다.
  - 판정: «완벽 · 좋아 · 빨라 · 늦어»가 크게 뜨고 정확도(%)에 쌓입니다. «완벽»이면 잠깐 느린 화면.
  - 누구랑: 혼자(나 vs 컴퓨터) · 둘이 겨루기(폰 2대 · 1:1, 코트 양쪽) · 둘이 한 팀(폰 2대 · 복식).
  - 맥에서는 키보드로도: ← → ↑ ↓ = 1P 움직이기 · 스페이스 = 1P 휘두르기 / W A S D = 2P · 엔터 = 2P 휘두르기.

## 파일

| 파일 | 하는 일 |
|---|---|
| `index.html` | 첫 화면 — 게임 고르기 · 폰 연결 QR · 이어진 폰 목록 |
| `controller.html` | 폰 리모컨(모든 게임 공용) |
| `remote.js` | 공용 리모컨 모듈 — 방 만들기 · 잇기 · 움직임 판정 · 손가락 밀기. 맨 위에 «다른 게임이 쓰는 법» 5줄 |
| `shared/fx.js` | 소리(Web Audio 로 직접 만듦) · 종이 꽃가루 · 큰 글자 효과 · 품질 자동 조절 |
| `shared/stage.js` | 3D 무대 도구 — 빛 번짐 · 바닥 반사 · 꼬리 · 불꽃 · 관중 |
| `shared/rally.js` | 라켓 운동 공용 엔진 — 공(날기 · 튀기 · 네트) · 라켓(보낼 곳 → 속도) · 판정(때 맞추기 · 안팎 · 점수) · 컴퓨터 상대. 배드민턴 · 탁구는 값만 넣으면 같은 엔진으로 돈다 |
| `shared/people.js` | 선수 캐릭터(직접 만든 3D) — 달리기 · 휘두르기 · 서브 · 기뻐하기(테니스는 3D 사람 모형을 못 받았을 때만 이것으로) |
| `bowling/` | 볼링 — `index.html`(놀이) · `alley.js`(볼링장 그림) · `lane.js`(물리 · 점수 규칙) |
| `tennis/` | 테니스 — `index.html`(놀이 · 조작 · 판정) · `court.js`(경기장 — 콘크리트 관중석 · 의자 · 강철 지붕 + 천막 · 조명탑 · 심판석 · 하늘 빛 · 그림자) · `player.js`(3D 선수 — 뼈 · 움직임 · 라켓) · `body.js`(보통 체형으로 다듬기 · 셔츠 · 바지 · 신발 «껍데기» 옷) · `crowd.js`(관중 — 사람 모형을 미리 찍은 그림 수백 장 + 가까운 자리만 진짜 3D · 심판) · `bodycam.js`(카메라로 서 있는 자리 읽기 — 몸 인식 · 기준 맞추기 · 1P/2P 가르기 · 카메라 작은 창) · `post.js`(화면 다듬기 — 그늘 · 빛 번짐 · 톤매핑) · `sfx.js`(녹음 소리, 없으면 합성 소리) |
| `assets/` | 첫 화면 대표 그림(게임 화면을 찍은 것) · 테니스 자료 `chars/`(사람 모형 · 움직임) · `tex/`(코트 · 잔디 · 그물 · 펜스 · 콘크리트 · 천 결) · `env/`(하늘) · `sfx/`(소리) — 출처는 아래 «그림 · 모형 · 소리» |
| `_dev/` · `shots/` · `test/` | 시험 도구 · 사진과 녹화 · 보고 때 사본(올릴 때는 빼도 됩니다) |

## 올릴 때

- 정적 파일만 있으면 됩니다(서버 프로그램 없음). **주소가 https 여야** 폰(아이폰 · 안드로이드)이 움직임 센서를 열어 줍니다.
- 폰과 패드는 인터넷으로 서로를 찾은 뒤(PeerJS 무료 신호 서버) 직접 이어집니다(WebRTC). 신호 서버에는 방 번호와 연결 정보만 지나가고, 게임 사건은 폰과 패드 사이로만 오갑니다.
- 서로를 찾을 때는 PeerJS 기본 설정 그대로 공개 길 찾기 서버(구글 STUN · PeerJS TURN)를 씁니다. 따로 넣은 서버 · 열쇠는 없습니다.
- 쓰는 사람이 많아져 무료 신호 서버가 느려지면 `remote.js` 의 `new Peer(…)` 두 곳에 자기 PeerJS 서버 주소를 넣으면 됩니다.

## 바깥에서 받아 쓰는 것(버전 고정)

| 무엇 | 주소 | 라이선스 |
|---|---|---|
| three.js 0.160.0 | cdn.jsdelivr.net/npm/three@0.160.0 | MIT |
| cannon-es 0.20.0(볼링 물리) | cdn.jsdelivr.net/npm/cannon-es@0.20.0 | MIT |
| PeerJS 1.5.5(잇기) | cdn.jsdelivr.net/npm/peerjs@1.5.5 | MIT |
| qrcode-generator 1.4.4(QR) | cdn.jsdelivr.net/npm/qrcode-generator@1.4.4 | MIT |
| MediaPipe tasks-vision 0.10.14(몸 인식 · 테니스 «카메라»를 고를 때만 받음) | cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14 | Apache-2.0 |
| Pose Landmarker lite 모델(구글 · 몸 인식 모형 · 위와 같이 «카메라»를 고를 때만 받음 · 프로그램과 합쳐 약 15.5MB) | storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/ | Apache-2.0(구글 모델 카드) |
| 글꼴 Jua · Black Han Sans | fonts.googleapis.com · fonts.gstatic.com | SIL Open Font License 1.1 |

## 그림 · 모형 · 소리

볼링 · 간판 · 테니스 경기장 뼈대는 three.js 코드로 직접 만들었고, 볼링 소리는 Web Audio 로 직접 합성합니다. 테니스 관중 · 심판은 아래 사람 모형(Quaternius)으로 만듭니다(불러올 때 여러 자세 · 각도로 찍어 그림으로 씀 — 따로 받는 파일 없음). 테니스에서 받아 쓴 자료는 아래뿐이고 **모두 CC0(퍼블릭 도메인 기증)** 입니다 — 받기 전에 그 자료 쪽의 라이선스 줄을 직접 확인했습니다(2026-12-23). 받은 파일을 잘라 · 줄여 · 합쳐 `assets/` 에 넣었습니다(다듬은 도구는 `_dev/v2/` · `_dev/v3/`). 합계 약 5.7MB.

| 무엇 | 파일 | 받은 곳 | 라이선스 |
|---|---|---|---|
| 사람 몸(남 · 여) · 머리카락 · 살 · 눈 그림 — Universal Base Characters(Quaternius) | `assets/chars/body_m.glb` · `body_f.glb` · `hair.glb` · `*.jpg` | https://quaternius.itch.io/universal-base-characters | CC0 1.0 |
| 사람 움직임(서 있기 · 뛰기 · 앉기 · 기뻐하기 등) — Universal Animation Library(Quaternius) · 테니스 자세 · 관중 박수 · 환호는 이 뼈에 맞춰 직접 만듦 | `assets/chars/anims.glb` | https://quaternius.itch.io/universal-animation-library | CC0 1.0 |
| 하늘 사진(HDRI) — Kloofendal 48d Partly Cloudy (Pure Sky) · Greg Zaal · Jarod Guest | `assets/env/sky_1k.hdr` | https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky | CC0 |
| 코트 바닥 결(노멀 · 거칠기) — PaintedPlaster017 | `assets/tex/court_n.jpg` · `court_r.jpg` | https://ambientcg.com/view?id=PaintedPlaster017 | CC0 1.0 |
| 잔디 — Grass004 | `assets/tex/grass_c.jpg` · `grass_n.jpg` | https://ambientcg.com/view?id=Grass004 | CC0 1.0 |
| 그물 — Net004A | `assets/tex/net.png` | https://ambientcg.com/view?id=Net004A | CC0 1.0 |
| 철망 펜스 — Fence007A | `assets/tex/fence.png` | https://ambientcg.com/view?id=Fence007A | CC0 1.0 |
| 관중석 콘크리트(색 · 결) — Concrete034 | `assets/tex/concrete_c.jpg` · `concrete_n.jpg` | https://ambientcg.com/view?id=Concrete034 | CC0 1.0 |
| 옷 천 결(셔츠 · 바지 · 신발) — Fabric061 | `assets/tex/cloth_n.jpg` | https://ambientcg.com/view?id=Fabric061 | CC0 1.0 |
| 지붕 천막 · 파라솔 천 결 — Fabric030 | `assets/tex/canvas_n.jpg` | https://ambientcg.com/view?id=Fabric030 | CC0 1.0 |
| 라켓 소리(약) — Hit a ball · Breviceps | `assets/sfx/hit_soft.mp3` | https://freesound.org/people/Breviceps/sounds/457039/ | CC0 1.0 |
| 라켓 소리(보통) — Tennis-Ball-Hit · kletton97 | `assets/sfx/hit_mid.mp3` | https://freesound.org/people/kletton97/sounds/710041/ | CC0 1.0 |
| 라켓 소리(세게) — Tennis smash · gprosser | `assets/sfx/hit_hard.mp3` | https://freesound.org/people/gprosser/sounds/412863/ | CC0 1.0 |
| 공 튐 — Sports Tennis Ball Bouncing · amsaenz03 | `assets/sfx/bounce.mp3` | https://freesound.org/people/amsaenz03/sounds/788264/ | CC0 1.0 |
| 그물에 걸림 — Net Impact Tennis Ball · amsaenz03 | `assets/sfx/net.mp3` | https://freesound.org/people/amsaenz03/sounds/788265/ | CC0 1.0 |
| 헛스윙 바람 — Swinging staff whoosh (strong) 04 · Nightflame | `assets/sfx/whoosh.mp3` | https://freesound.org/people/Nightflame/sounds/422513/ | CC0 1.0 |
| 심판 «Out!» — American Baseball The Umpire · jcookvoice | `assets/sfx/out.mp3` | https://freesound.org/people/jcookvoice/sounds/625473/ | CC0 1.0 |
| 관중 환호 — Crowd Cheer 2 · BerlinGameScene.com | `assets/sfx/cheer.mp3` | https://freesound.org/people/BerlinGameScene/sounds/267248/ | CC0 1.0 |
| 박수 — Large Crowd Applauds Tennis · craigsmith | `assets/sfx/applause.mp3` | https://freesound.org/people/craigsmith/sounds/438391/ | CC0 1.0 |
| 관중 웅성임 — Crowd Watching Sporting Event · craigsmith | `assets/sfx/crowd_loop.mp3` | https://freesound.org/people/craigsmith/sounds/486207/ | CC0 1.0 |

CC0 라 출처 표시 의무는 없지만 고마움으로 적어 둡니다. `assets/thumb_*.jpg` 는 이 게임 화면을 찍은 것입니다. 자료 파일이 하나도 안 받아져도 테니스는 돕니다(선수 → 직접 만든 3D · 하늘 → 그린 하늘 · 소리 → 합성 소리).

## 새 게임을 더할 때

- 폰 쪽은 손댈 것이 없습니다. 게임 화면에서 `remote.js` 맨 위 5줄대로 `RemoteHost` 를 열고, `setUI` 로 폰에 띄울 단추 · 글과 받을 사건(`detect`)을 정합니다.
- 폰이 판정해 주는 사건: `swing`(휘두르기 · 방향 · 세기) · `press`/`release`(꾹 누르고 던지기 · 세기 · 손목 비틀림) · `tilt` · `lift` · `dip` · `shake` · `step` · `jump` · `squat`. 원시값이 필요하면 `stream: true`.
- 라켓 게임(배드민턴 · 탁구)은 `shared/rally.js` 의 `SPORTS` 에 코트 · 공 값을 더하면 공 · 판정 · 컴퓨터 상대를 그대로 씁니다.

## 시험(개발용)

`_dev/` 안의 도구로 돌립니다. 움직임 판정은 `node _dev/t_sense.mjs`(가짜 센서 · 브라우저 없이 · 테니스 기술 판정 포함), 화면 시험은 파이썬 + 플레이라이트 + 헤드리스 크롬입니다. 한꺼번에 돌리기는 `zsh _dev/run_all.sh <파이썬> <cannon-es.js 경로>`. 테니스 2판 조작(기울여 이동 · 코스 · 기술 넷 · 세기 · 둘이 겨루기 · 폰 화면)은 `_dev/t_ten4.py`. 테니스 3판 관중(환호 · 술렁 · 품질 단계 · 모형을 못 받을 때 옛 관중)은 `_dev/v3/t_crowd.py`, 여러 카메라로 눈으로 보기는 `_dev/v3/look.py`. 테니스 4판 «카메라(몸으로)»는 크롬 가짜 카메라로 잽니다: `_dev/v4/make_actor.py <폴더>` 가 이 게임의 사람 모형(CC0)을 방에 세워 찍은 가짜 카메라 영상(y4m · 한 사람 · 두 사람)을 만들고(큰 파일이라 게임 폴더 밖에 둡니다 · 사람 사진은 쓰지 않음), `_dev/v4/t_bodycam.py <그 폴더>` 가 기준 맞추기 · 좌우 · 앞뒤 · 사라짐과 돌아옴 · 둘 가르기 · 자리 바뀜 · 허락 거절을, `_dev/v4/probe.py` 가 카메라를 켠 채 화면 빠르기를, `_dev/v4/menu_fit.py` 가 메뉴 네 칸을 잽니다.

주소 끝에 `?mglocal` 을 붙이면 인터넷 없이 같은 브라우저의 두 탭끼리 이어집니다(연습 · 시험용).

컴퓨터에서 눈으로 보기: 이 폴더에서 `python3 _dev/serve.py 8765 .` 를 켜고 브라우저로 `http://127.0.0.1:8765/index.html` 을 엽니다. 폰 없이 마우스로 화면을 밀어서 해 볼 수 있습니다(끝나면 Ctrl+C 로 끕니다).
