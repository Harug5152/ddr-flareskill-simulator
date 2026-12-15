# DDR Flare Skill Simulator

DDR のフレアスキルをシミュレーションするツール。ブックマークレットで DDR World からスコアデータを取得し、新規スコア追加・既存更新・候補曲管理などのシミュレーションが行えます。

> **【2026年7月 更新】** DDR World 公式ページの HTML 構造変更に伴い、ブックマークレットを更新しました。以前に登録済みの方は下記手順で**再登録**してください（旧版のままだと DDR World ページ上で「データが見つかりません」となります）。

## ブックマークレットの登録方法

1. **[シミュレータを開く](https://harug5152.github.io/ddr-flareskill-simulator/)** — ページ右上の「？」ボタン → **ブックマークレット登録** セクションを開く
2. 「コードをコピー」ボタンを押す
3. ブラウザのブックマークを新規作成し、URL 欄にコピーしたコードをそのままペーストして保存する
4. KONAMI の **DDR World** にログインし、フレアスキル対象楽曲ページでブックマークを実行する
5. データ送信後、自動でシミュレータが開く

## Tech Stack

- **Frontend**: HTML / CSS / JavaScript（単一ファイル構成）
- **Backend**: [Supabase](https://supabase.com)（PostgreSQL）
- **Deploy**: GitHub Actions → GitHub Pages
- **Dev**: Claude Code (Sonnet)

## Files

| File | Description |
|------|-------------|
| `index.html` | シミュレータ本体 |
| `bookmarklet.js` | 公式ページの成績をシミュレータへ転送。登録コードは現在のサイトURLから生成 |
| `editor.js` / `refresh.css` | 入力検証・バックアップ・画面の調整 |
| `config.js` | Supabase 接続情報（gitignore 済み） |
| `.github/workflows/deploy-pages.yml` | main ブランチ → GitHub Pages |
| `.github/workflows/cleanup.yml` | 有効期限切れレコード削除（週次） |
| `.github/workflows/database-health.yml` | DB API の定期疎通確認（6時間ごと） |

## Self-hosting

Supabase プロジェクトと `config.js` の接続情報を用意します。ブックマークレットの転送先は開いているサイトのURLから生成されます。

## Preview

`docker compose -f compose.preview.yml up -d --build` で `127.0.0.1:19000` にテスト版が起動します。HTTPS のリバースプロキシ経由で開いてください。保存先はそのブラウザの localStorage で、本番 Supabase への接続はありません。URL は同じブラウザ内でのみ再開できます。

「サンプルで試す」から90譜面を取り込み、編集・保存・再読み込みを確認できます。公式データで試す場合は、テスト版の「使い方」からコピーしたブックマークレットを使います。テスト版と本番のブックマークレットは別登録です。

`npm ci` → `npm test` で保存・復元・取り込みなどの回帰テストを実行します。

計画には変更前の成績も保存し、再読み込み後も合計・統計の差分を表示します。旧データは親履歴から比較します。履歴のない旧データの変更前値は復元できません。

「保存」で確認なしに履歴付きの計画を作成します。名前は日付・TOTAL・SP/DPから自動生成します。再取り込み時は、同じブラウザで保存・閲覧した同一スタイルの計画を比較元に選べます。過去のURLを直接指定することもできます。

保存後は画像プレビュー付きの共有画面が開きます。プレビューは軽量な画像を使い、ダウンロード時には従来の高解像度画像を生成します。

定期疎通確認は既存の `SUPABASE_URL` / `SUPABASE_ANON_KEY` Secrets を使い、`uuid` を最大1件読み取ります。レコードの保存期限は更新しません。GitHub の公開リポジトリは60日間活動がないと定期実行が無効化されるため、Actions の稼働確認が必要です。無料プランの停止回避を保証するものではありません。

Discord の保存通知用 Webhook は公開設定から除去しました。公開済みの古い Webhook は Discord 側で再発行してください。保存通知を再導入する場合はサーバー側で送信します。

## Data Policy

ブックマークレットは KONAMI 公式の DDR World ページ上の楽曲スコアデータ（楽曲名・難易度・レベル・フレアランク・フレアスキル値）のみを取得します。プレイヤー名・アカウント情報・その他の個人情報は一切取得しません。取得データは Supabase に保存され、最終アクセスから 365 日を超えたデータを毎週日曜 9:00（日本時間）の処理で自動削除します。
