# orbits apps

[English](README.md) · **한국어** · [Deutsch](README.de.md) · [日本語](README.ja.md)

[orbits](https://github.com/orbits-chat/orbits/blob/main/README.ko.md) 공식 마켓플레이스 앱을 프로세스 하나로 실행합니다.

| 앱 | 기능 | 모델 필요 여부 |
|---|---|---|
| 📝 **Summary** | 스레드나 채널에서 `@Summary` 호출(`24h`, `3d`, `300`): 요약, 결정 사항, 할 일, 미해결 질문을 스레드로 스트리밍 | 필요 |
| ☀️ **Check-in** | `@Check-in setup 09:30 Asia/Seoul mon-fri`: 모든 채널 멤버에게 DM으로 질문을 보내고, 모두 답했거나 2시간이 지나면 답변을 공통 주제와 장애물 요약과 함께 게시 | 선택 |
| 💌 **Kindness** | DM에서 `letter @name ...`: 답장하거나 신고할 수 있는 익명 편지. `kudos @name ...`: #kudos 채널에 칭찬 카드 게시. `kudos top`도 지원 | 선택(콘텐츠 검토) |
| 🔎 **Ask** | `@Ask what did we decide about ...?`: 참여 중인 대화를 검색하고 출처에 번호를 붙여 답변. 읽는 사람에게 권한이 없는 내용은 인용하지 않음 | 필요 |
| 📊 **Poll** | `@Poll Lunch? \| Kimbap \| Pizza`(`anonymous` 추가 가능): 버튼 투표, 실시간 결과, 작성자가 마감 | 불필요 |

각 앱은 [마켓플레이스 앱](https://github.com/orbits-chat/orbits/blob/main/docs/marketplace.md)입니다. 매니페스트를 제공하고, 설치 대상 orbits 서버에 자체 Ed25519 키로 서명하여 **스스로 등록**한 뒤 서버의 동의 화면을 통해 설치됩니다. 설치할 때마다 워크스페이스 하나에 봇 하나가 생깁니다. 워크스페이스 관리자가 앱에 `settings`를 보내면 설정 링크가 표시됩니다. 여기서 **자체 모델**(OpenAI, Anthropic, OpenRouter, Ollama, vLLM 등 OpenAI 호환 Chat Completions API)과 앱 옵션을 설정합니다. 키는 암호화하여 저장합니다.

## 실행 방법 두 가지

- **호스팅 버전(글로벌):** `https://orbits-apps.startupme.me`에 호스팅되며 글로벌 목록에 등록되어 있습니다. orbits 서버 관리자가 서버 › 앱 › 마켓플레이스에서 제공하면 워크스페이스 관리자가 해당 워크스페이스의 앱 탭에서 설치할 수 있습니다.
- **자체 호스팅:** orbits 서버 옆에서 이미지를 실행하면 대화 내용은 자체 모델에만 전달됩니다.

  ```yaml
  # docker-compose.yml에서 orbits와 함께 실행. 같은 프록시로 https://chat.example.com/apps에 노출
  apps:
    image: ghcr.io/orbits-chat/orbits-apps:latest
    environment:
      PUBLIC_URL: https://chat.example.com/apps
      ORBITS_SERVERS: https://chat.example.com               # 이 서버만 설치 가능
      ORBITS_SERVER_API: https://chat.example.com=http://orbits:8080
      LLM_BASE_URL: http://vllm:8000/v1                     # 모든 워크스페이스의 기본 모델(선택)
      LLM_MODEL: your-model
    volumes: [apps:/data]
  ```

  orbits 서버에 `ORBITS_SERVER_APPS=https://chat.example.com/apps/summary/manifest.json,...`를 설정하면 서버 시작 시 앱을 제공합니다.

## 설정

| 변수 | 기본값 | 설명 |
|---|---|---|
| `PUBLIC_URL` | `http://localhost:3000` | 브라우저와 orbits 서버가 앱에 접속하는 URL(경로 포함 가능) |
| `APPS` | 5개 모두 | `summary,checkin,kindness,ask,poll` |
| `DATA_DIR` | `./data`(이미지에서는 `/data`) | SQLite 데이터베이스, 서명 키, 암호화 키를 보존하고 백업해야 하는 디렉터리 |
| `SIGNING_KEY`, `SECRET_KEY` | `DATA_DIR`에 생성 | 시크릿 관리자를 사용하는 경우 Ed25519 개인 키(PEM)와 32바이트 암호화 키(base64) |
| `ORBITS_SERVERS` | 제한 없음 | 설치를 허용할 서버를 쉼표로 구분(자체 호스팅) |
| `ORBITS_SERVER_API` | 없음 | 사설 네트워크로 접속하는 서버용 `공개 URL=내부 URL` 쌍 |
| `ALLOW_PRIVATE_SERVERS` | `false` | orbits 서버에 HTTP와 사설 주소 허용(개발용) |
| `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL` | 없음 | 자체 모델을 설정하지 않은 설치의 기본 모델 |
| `CATALOG_FILE` | 없음 | `/catalog.json`에서 제공할 글로벌 목록(호스팅 버전은 `orbits-marketplace`의 빌드 결과를 게시) |

## 개발

Node 22.13 이상, 의존성 없음.

```sh
npm test               # 단위 테스트
./test/e2e.sh          # 새 orbits 서버(../orbits), 앱, 가짜 모델로 실행:
                       # 마켓플레이스에서 앱 5개를 모두 설치하고 각각 테스트
npm start              # 로컬 실행(로컬 서버용 PUBLIC_URL=http://localhost:3000, ALLOW_PRIVATE_SERVERS=true)
```

`src/core`에는 설정, 저장소, 키, orbits 연결, 웹, 모델이 있고, `src/apps`에는 앱마다 파일이 하나 있습니다. 각 앱은 `id`, `name`, `description`과 필요에 따라 `onMessage`, `onAction`, `onTick`을 가진 객체입니다.

라이선스: [Apache-2.0](LICENSE). Copyright 2026 Startup Meme Lab.
