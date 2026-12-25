<p align="center"><img src="https://raw.githubusercontent.com/DumiFlex/dsh-comfy-chat/main/icon.svg" width="72" alt=""></p>
<h1 align="center">dsh-comfy-chat</h1>
<p align="center">自分の ComfyUI で画像を生成、選択、アップスケール、編集。<br><a href="https://github.com/deepseek-ai/deepseek-harness">DeepSeek Harness</a> のチャットの中で完結します。</p>
<p align="center"><a href="https://github.com/DumiFlex/dsh-comfy-chat/blob/main/README.md">English</a> · <a href="https://github.com/DumiFlex/dsh-comfy-chat/blob/main/docs/zh/README.md">中文</a> · <b>日本語</b> · <a href="https://github.com/DumiFlex/dsh-comfy-chat/blob/main/docs/es/README.md">Español</a> · <a href="https://github.com/DumiFlex/dsh-comfy-chat/blob/main/docs/fr/README.md">Français</a> · <a href="https://github.com/DumiFlex/dsh-comfy-chat/blob/main/docs/de/README.md">Deutsch</a> · <a href="https://github.com/DumiFlex/dsh-comfy-chat/blob/main/docs/ru/README.md">Русский</a> · <a href="https://github.com/DumiFlex/dsh-comfy-chat/blob/main/docs/pt/README.md">Português</a></p>

> 初期バージョンです。まだ npm にはありません。[テスト済みの内容](#テスト済みの内容)をご覧ください。

## インストール

画像モデルが 1 つ以上ある [ComfyUI](https://github.com/comfyanonymous/ComfyUI) を起動しておく必要があります。

```bash
npx @deepseek-ai/dsh plugin --profile web add dsh-comfy-chat
```

npm に公開されるまでは、このリポジトリをクローンして `npm install` を実行し、名前の代わりにフォルダーのパスを指定してください。DSH を再起動してから **プラグイン > Comfy Chat** を開き、ComfyUI のアドレスを確認します。接続できているかどうかはすぐにページに表示されます。

## 使い方

チャットで画像を頼みます。例：*「雪の中のキツネを 4 パターン、横長で」*

- **画像は返信の下に表示され**、ComfyUI の処理中に少しずつできあがります。その間もチャットは使えます。生成中の画像をクリックすると、その 1 枚だけをキャンセルできます。
- **画像をクリックして選択します。** 入力欄の上のバーに **アップスケール**、**バリエーション**、**編集** が表示されます。これらは ComfyUI で直接実行されるので、チャットのモデルを待つことも、そのトークンを使うこともありません。
- **言葉で頼むこともできます。** *「2 と 3 を大きくして」*、*「これを夜にして」* など。チャットのモデルは番号と選択した画像を把握しています。違う画像を一度に頼むこともできます：*「キツネ、猫、フクロウを 1 枚ずつ」*。
- **編集** を押すと、画像がチャットの横に開きます。画像全体の変更内容を書くか、一部を塗ってください。塗った範囲の外はそのまま残ります。どのバージョンにも戻れます。マークした範囲では、そこにあるものを変えるか、新しいものを加えるかを選べます。
- **手持ちの画像も使えます。** 添付して、どうしたいかを伝えてください。
- 左のサイドバーの **画像** には、すべてのチャットで完成した画像が日付ごとに並びます。検索したり、元のチャットに戻ったり、ダウンロードや削除をしたりできます。削除するとファイルも消えるため、ComfyUI が DSH と同じコンピューターで動いている必要があります。

チャットのモデルは、頼まれない限り画像を見ません。1 枚ごとにコンテキストを一部使うためです。「常に」または「見せない」に変更できます。

## 自分のワークフロー

設定しなくても、プラグインは ComfyUI の最初のチェックポイントを使います。よりよい結果を得るには、新しい画像、編集、アップスケール、バリエーションに自分のワークフローを選んでください。ComfyUI に保存したワークフローは、サブグラフを含むものも自動で一覧に表示されます。ワークフローのファイルをインポートすることもできます。

プロンプト、ネガティブプロンプト、サイズ、シード、元の画像はプラグインが自動で見つけます。ワイルドカードを埋めるプロンプトも使えます。その場合は、ワークフロー自身のプロンプトで実行するよう頼んでください。**ワークフローの設定** では、検出結果の修正、チャットのモデルが変更できるほかの値の選択（初期設定ではステップ数とガイダンス）、「ポートレート向き、短いプロンプトで」のようなメモの追加ができます。モデルに合うのがタグか文章か、すべての画像の先頭に付ける言葉や避ける言葉もここで設定できます。チャットのモデルは、最初のプロンプトを書く前にこれらを読みます。

**1 つのワークフローで複数のモデルを使う：** **ワークフローの設定** で合うモデルにチェックを入れ、普段使うものを選び、「アニメ」のようなメモを付けます。あとは *「アニメのモデルで」*、または並べて見比べるために *「同じものをすべてのモデルで」* と頼んでください。別の系統のモデルは同じワークフローでは失敗するため、チャットのモデルが使えるのはチェックしたものだけです。

**編集用ワークフローに保存されているほかの画像**は、編集中の画像に置き換わります。関係のない人物が結果に紛れ込むのを防ぐためです。2 枚目の画像を残したいときは、**ワークフローの設定** で置き換える画像を選んでください。

手元にないモデルファイルが必要なワークフローは、チャットのモデルの選択肢から外れます。どのファイルが足りないかはモデルに伝えられます。

**編集には編集用モデルが最適です。**「壁を青にして」のような指示に従います。編集用のワークフローを選んでいない場合、プラグインは ComfyUI に何があるかを調べます。

| 編集用モデル | ComfyUI に必要なファイル |
|---|---|
| FLUX 3 Klein (最優先) | 蒸留版モデル、Qwen3-VL 4B テキストエンコーダー、FLUX.2 の VAE |
| Qwen Image Edit 2511 | モデル、Qwen2.5-VL 7B テキストエンコーダー、Qwen Image の VAE。4 ステップの Lightning LoRA があればずっと速くなります |

何かをダウンロードすることはありません。ファイルがそろっていなければ、画像を生成したモデルで説明文から描き直します。雰囲気を変えるには十分ですが、「同じままで壁だけ青に」といった変更は苦手です。マークした範囲にも同じ規則が当てはまり、変わるのはマークした部分だけです。

## 設定

| 設定 | 通常の値 | |
|---|---|---|
| アドレス | `http://127.0.0.1:8188` | DSH を実行しているコンピューターから見たアドレス |
| API キーの名前 | 空 | DSH の認証情報または環境変数の名前。ログインが必要な ComfyUI 用 |
| 新しい画像, 編集, アップスケール, バリエーション | 自動 | それぞれが実行するワークフロー。編集の「自動」は、編集用モデルがあればそれを使います |
| 1 回の画像数 | 4 | 枚数を言わなかったとき |
| チャットのモデルに画像を見せる | 頼んだとき | または常に、または見せない |
| ライブプレビュー | オン | |

## 知っておくと便利なこと

- ブラウザーが ComfyUI と直接通信することはありません。画像は DSH が取得するので、ComfyUI に特別な起動オプションは不要です。アドレスとキーも DSH 側にとどまります。
- 画像は、ワークフローが ComfyUI でどのフォルダーを使うかに関係なく、ComfyUI の出力フォルダー内の `dsh-comfy-chat` に保存されます。そこから削除すると、チャットに表示できなくなります。
- プラグインが読み取るのは、DSH に添付した画像と、チャットのフォルダー内の画像だけです。
- DSH の添付ファイルや下書きには手を加えません。[Clean Paste](https://github.com/DumiFlex/dsh-clean-paste)、Claude style、better sidebar と一緒に使えるように作られています。
- [Pixel Mascots](https://www.npmjs.com/package/dsh-pixel-mascots)（1.2.1 より新しい版）があると、マスコットは選んだ画像のバーの前ではなく上に立ち、画像ができると絵を描きます。ベレー帽、カメラ、パレットクッキーも加わります。マスコットの設定の「マスコット」でオフにできます。
- DSH の 8 つの言語すべてに対応し、DSH の言語設定に従います。ComfyUI のノードが出すメッセージは、ノードの文言のまま表示されます。
- 今のところ画像のみです。動画と音声には対応していません。

## テスト済みの内容

すべてブラウザーで、Clean Paste、Claude style、better sidebar をオンにして確認しました。

- Windows、DSH 0.3.0-rc.3、ComfyUI 0.49.0、実際の画像モデル、チャットのモデルは Claude：画像の生成、アップスケール、バリエーション、編集、範囲のマーク、複数モデルの比較、キャンセル、DSH の再起動。
- Linux、DSH 0.3.0-rc.4、ComfyUI 0.50.0、両方のモデルは代用品：同じ内容と、[Wildcard Pipeline](https://github.com/DumiFlex/ComfyUI-Wildcard-Pipeline) のサンプルワークフロー 2 つ。

Windows の DSH デスクトップアプリで、同じ実際のモデルを使って：画像の作成、アップスケール、バリエーション、編集、範囲の指定、設定ページ、Clean Paste での貼り付け、再読み込み。

## 開発

`npm install` のあと、`npm run check` でビルド、型チェック、テストを実行します。作業は `dev` で行います。プルリクエストのタイトルは [Conventional Commits](https://www.conventionalcommits.org) に従い、`dev` を `main` にマージするとリリースの準備が始まります。設計は[ドキュメント](https://github.com/DumiFlex/dsh-comfy-chat/blob/main/docs/superpowers/specs/2026-12-25-dsh-comfy-chat-design.md)（英語）にあります。

[dsh-comfyui](https://github.com/fandc520/dsh-comfyui) に着想を得ています。[MIT ライセンス](https://github.com/DumiFlex/dsh-comfy-chat/blob/main/LICENSE)。
