# Framecut

Windows x64 向けの日本語 PSD エディターです。画像の編集と保存は PC 内で行います。

## ダウンロードと起動

1. GitHub にログインし、[Actions の Framecut Windows x64](https://github.com/sanyodo-tsuboi/test_paint/actions/workflows/windows.yml) を開きます。
2. 緑のチェックが付いた実行を開き、ページ下部の **Artifacts** で **Framecut-Windows-x64** を選びます。
3. ダウンロードした ZIP を右クリックして **すべて展開** を選びます。
4. 展開先で **Framecut.exe** を起動します。移動や社内配布の際は DLL、resources、ライセンス文書を含むフォルダ全体を使用してください。

配布物は署名なしの試作版です。保存期間は最長90日です。期限が切れた場合は、ワークフローが main に取り込まれた後に **Run workflow** で再作成できます。

## 操作

起動時のサンプルでは「切り抜きを適用」で 284 × 199 px になります。「PSDを書き出し」で保存し、開き直すと背景と長方形を個別に確認できます。別の PSD、PNG、JPEG は「開く」から選べます。

M で長方形、Shift+M で楕円、L でなげなわ、W で色の自動選択、C で切り抜き、Ctrl+T で自由変形、Ctrl+Z で元に戻せます。詳しい操作は「使い方」を参照してください。

RGB 8 bit、各辺 16,384 px 以内、合計 2,500 万画素以内で編集します。CMYK は簡易変換です。複雑なレイヤー効果、グループ、外部リンクなどは未対応です。文字や調整の表示は Photoshop と異なる場合があります。

## ビルド

Node.js 24 で `npm ci`、`npm run build` を実行します。Windows 配布用の処理は [.github/workflows/windows.yml](.github/workflows/windows.yml) にあります。Ubuntu で Electron の SHA-256 と配布ファイルを検証し、Windows ランナーでダウンロードしたアプリの起動、切り抜き、PSD 保存・再読み込み、レイヤー表示切り替えを確認します。
