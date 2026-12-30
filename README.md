# sauna-admin-web
Sauna Studio admin-web


## Scope

管理者・スタッフ向けSvelteKit / TypeScript Web。予約・設備・在庫・シフト管理を扱う。

## Architecture

社員はGoogle Workspace組織アカウントとの紐付けを必須とするが、SaunaログインはPasskeyのみ。APIで所属と施設権限を検証する。

## Verification

`bun install --frozen-lockfile`、`bun run check`、`bun run lint`、`bun run test:unit`、`bun run build`、`bun run test:e2e`を実行する。施設の所属に基づく業務操作は、設備の停止、商品の設定（名前・利用条件・公開状態）と単価の変更、営業日と販売規則の設定、スタッフの勤務予定と休暇、利用者とのメッセージ、取消と返金の状況の確認だけを実装している。

CIはRepository policyに加え、Bunの型検査・lint・単体テスト・build・公開画面のPlaywright検証を実行します。実API/DBを使うPasskeyの`bun run test:auth`はローカル専用の別検証です。

[AGENTS.md](AGENTS.md) と [CONTRIBUTING.md](CONTRIBUTING.md) に従い、Issueの依存関係を満たしてから独立Review Agentを並行起動して実装します。共通規則適用元: [sauna-studio/.github@075c6695309d](https://github.com/sauna-studio/.github/tree/075c6695309d28baad2dc1391d7d3821b81142cc)。


## ローカルWeb基盤（2026-11-01）

SvelteKit / Svelte 5 Runes / TypeScript / BunでローカルPasskey認証と本人のPasskey管理を実装しています。追加・失効には既存Passkeyでの新しい署名/UV確認が必要です。変更成功時は全セッションからログアウトし、再ログインを要求します。最後の有効なPasskeyは失効できません。

`/stops` では、所属する施設の設備停止と臨時閉鎖を扱えます。オーナーと管理者が登録・解除し、スタッフは停止と影響する予約を確認できます。影響する予約の状態を確認し、オーナーと管理者は、利用開始前の支払い済みの予約を施設都合で取り消せます（API に専用の接続を設定していなければ503になります）。`/messages` では、予約ごとに利用者とメッセージをやり取りし、返信待ちの会話を確認できます。`/refunds` では、受け付けた取消と返金の状況を確認でき、人の確認が必要な返金だけに絞れます。オーナーと管理者は、手作業で対応した返金を記録し、残った予約枠を空けます（同じ接続が必要です）。`/shifts` では、施設で働く人の勤務と休暇を1週間ずつ確認でき、オーナーと管理者が予定と業務用の表示名を登録・変更します。`/prices` では、オーナーと管理者が商品の単価を変更し、スタッフも単価と変更の履歴を確認できます。`/schedule` では、同じ役割の人が営業日と販売規則を設定・確認できます。`/products` では、同じ役割の人が商品名、利用条件、公開状態を設定・確認できます。予約の管理・決済・社員の業務管理、全Passkey喪失時の回復は未実装です。

実行・検証手順と依存構成は [Local development](docs/LOCAL_DEVELOPMENT.md)、生成UIの出典は [UI provenance](docs/UI_PROVENANCE.md) を参照してください。
