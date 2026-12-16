# orbits apps

[English](README.md) · [한국어](README.ko.md) · [Deutsch](README.de.md) · **日本語**

[orbits](https://github.com/orbits-chat/orbits/blob/main/README.ja.md) の公式マーケットプレイスアプリを1つのプロセスで実行します。

| アプリ | 機能 | モデル |
|---|---|---|
| 📝 **Summary** | スレッドやチャンネルで `@Summary`（`24h`、`3d`、`300`）：要約、決定事項、次にやること、未解決の質問をスレッドにストリーミング | 必須 |
| ☀️ **Check-in** | `@Check-in setup 09:30 Asia/Seoul mon-fri`：チャンネルの全メンバーに DM で質問し、全員が回答するか2時間が経過すると、回答と主な話題・障害の要約を投稿 | 任意 |
| 💌 **Kindness** | DM で `letter @name ...`：返信・通報ができる匿名の手紙。`kudos @name ...`：#kudos に称賛カードを投稿。`kudos top` も使用可能 | 任意（モデレーション用） |
| 🔎 **Ask** | `@Ask what did we decide about ...?`：参加している会話を検索し、番号付きの出典を添えて回答。読者が閲覧できない内容は引用しない | 必須 |
| 📊 **Poll** | `@Poll Lunch? \| Kimbap \| Pizza`（`anonymous` を追加可能）：ボタンで投票、結果を即時表示、作成者が締め切り | 不要 |

各アプリは[マーケットプレイスアプリ](https://github.com/orbits-chat/orbits/blob/main/docs/marketplace.md)です。マニフェストを配信し、インストール先の orbits サーバーに自身の Ed25519 鍵で署名して**自己登録**し、サーバーの同意画面からインストールされます。インストールごとに1つのワークスペースにボットが1つ作成されます。ワークスペース管理者がアプリに `settings` と送ると設定リンクが届き、**独自のモデル**（OpenAI、Anthropic、OpenRouter、Ollama、vLLM などの OpenAI 互換 Chat Completions API）とアプリのオプションを設定できます。鍵は暗号化して保存されます。

## 2つの実行方法

- **ホスト版（グローバル）：** `https://orbits-apps.startupme.me` で稼働し、グローバル一覧に掲載されています。orbits サーバー管理者がサーバー › アプリ › マーケットプレイスで提供し、ワークスペース管理者がワークスペースのアプリタブからインストールします。
- **セルフホスト：** orbits サーバーの隣でイメージを起動すると、会話内容は自分のモデルにだけ送信されます。

  ```yaml
  # docker-compose.yml で orbits と一緒に起動。同じプロキシで https://chat.example.com/apps を公開
  apps:
    image: ghcr.io/orbits-chat/orbits-apps:latest
    environment:
      PUBLIC_URL: https://chat.example.com/apps
      ORBITS_SERVERS: https://chat.example.com               # このサーバーのみインストール可
      ORBITS_SERVER_API: https://chat.example.com=http://orbits:8080
      LLM_BASE_URL: http://vllm:8000/v1                     # 全ワークスペースの既定モデル（任意）
      LLM_MODEL: your-model
    volumes: [apps:/data]
  ```

  orbits サーバーに `ORBITS_SERVER_APPS=https://chat.example.com/apps/summary/manifest.json,...` を設定すると、起動時にアプリを提供します。

## 設定

| 変数 | 既定値 | 説明 |
|---|---|---|
| `PUBLIC_URL` | `http://localhost:3000` | ブラウザーや orbits サーバーからアプリにアクセスする URL（パスを含められます） |
| `APPS` | 全5種 | `summary,checkin,kindness,ask,poll` |
| `DATA_DIR` | `./data`（イメージ内では `/data`） | SQLite データベース、署名鍵、暗号鍵の保存先。永続化とバックアップが必要 |
| `SIGNING_KEY`, `SECRET_KEY` | `DATA_DIR` に生成 | シークレット管理サービスで保管する場合の Ed25519 秘密鍵（PEM）と32バイトの暗号鍵（Base64） |
| `ORBITS_SERVERS` | 制限なし | インストールを許可するサーバーのカンマ区切りリスト（セルフホスト用） |
| `ORBITS_SERVER_API` | なし | プライベートネットワーク上で接続するサーバーの `公開 URL=内部 URL` の組 |
| `ALLOW_PRIVATE_SERVERS` | `false` | orbits サーバーで HTTP とプライベートアドレスを許可（開発用） |
| `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL` | なし | 独自モデルを設定していないインストールの既定モデル |
| `CATALOG_FILE` | なし | `/catalog.json` で公開するグローバル一覧（ホスト版では `orbits-marketplace` のビルド結果を公開） |

## 開発

Node 22.13 以上、依存パッケージなし。

```sh
npm test               # ユニットテスト
./test/e2e.sh          # 新規 orbits サーバー（../orbits）、アプリ、模擬モデルで実行
                       # マーケットプレイスで全5種をインストールし、各アプリをテスト
npm start              # ローカル実行（ローカルサーバー用：PUBLIC_URL=http://localhost:3000、ALLOW_PRIVATE_SERVERS=true）
```

`src/core` には設定、ストレージ、鍵、orbits への接続、Web、モデルを置き、`src/apps` にはアプリごとに1ファイルを置きます。各アプリは `id`、`name`、`description` と、必要に応じて `onMessage`、`onAction`、`onTick` を持つオブジェクトです。

ライセンス：[Apache-2.0](LICENSE)。Copyright 2026 Startup Meme Lab.
