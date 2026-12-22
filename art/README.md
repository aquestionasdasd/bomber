# Studio 版ステージの制作と確認

このページでは前回版（STUDIO）を説明します。ゲームとルームのマップ選択には3世代、計12種類があります。初回の既定は[再設計版（REBUILD）のWOMB](rebuild/README.md)で、保存済みの選択は維持します。

| ステージ | 新版ID | 主な変更 | 実機画像 |
| --- | --- | --- | --- |
| WOMB | `womb-v2` | 4フロアの遮蔽、吹き抜けの音響反射板と吊り照明、4Fの波形天井 | [メイン](previews/club.png) ・ [サブ](previews/sub.png) |
| TRC | `trc-v2` | 斜めに配置した展示島、A・Bで異なる大屋根、MIDの折り返し、湾岸の遠景 | [A](previews/a-hall.png) ・ [B](previews/b-hall.png) ・ [屋外](previews/site.png) |
| 橋本駅 | `hashimoto-v2` | バス乗り場の曲面屋根と島状の遮蔽、中央広場への進入路 | [広場](previews/junction.png) |
| 枚方市駅 | `hirakata-v2` | 南デッキのアーチと支柱、中央改札・Bサイト周囲の遮蔽 | [デッキ](previews/ramp.png) |

元のサイト、階段、ゲート、動くバス、扉などは既存のゲーム側の仕組みを使います。旧版にも新しい描画処理と最適化が適用されます。

## 実行

リポジトリ直下で `node server.cjs` を実行して [WOMBのマップ練習](http://127.0.0.1:8018/play.html?map=womb-v2&practice=1) を開きます。オンライン用の起動方法は [README](../README.md) にあります。

Three.js r187 と TSL を使います。デスクトップ版Edgeは軽量版のWebGL2を選択します。他のブラウザーでは通常 WebGPU で初期化し、使えない環境では WebGL2 を試します。URLに `&renderer=webgl2` を追加すると WebGL2 版の TSL を確認できます。`&renderer=classic` では互換用の WebGLRenderer を使用します。こちらは一部のマテリアル表現が変わります。開発者コンソールで `window.hashimotoGame.snapshot()` を呼ぶと `backend`、`mapId`、`fastAtlas`、`renderCalls` を確認できます。

## Blender 4.2 で編集する

1. `womb.blend`、`trc.blend`、`hashimoto.blend`、`hirakata.blend` のいずれかを開きます。TRCの外周にある遠景は `campus.blend` にまとまっています。1単位は1mです。Blenderの座標 (x, y, z) はゲーム内の (x, z, −y) に対応します。
2. 新設した造形と照明をコレクション単位で編集します。WOMB・TRCの Reference コレクションは位置合わせ用です。既存の躯体や階段は `public/*-map.js` と各レイアウト定義が管理しています。
3. 遮蔽物の親メッシュを移動・回転すると、子の文字や装飾が追従します。`perimeter` は輪郭1周の頂点数です。下から2周目の断面が衝突と戦術マップの外形になります。ゲームプレイ用の形状は垂直方向に押し出した凸形状を使い、頂点順を変えたら再確認します。吊り照明と化粧天井にはプレイヤーの足場を追加していません。
4. マテリアルのビューポート色とカスタムプロパティ `glow` を編集します。エリアライトの位置、矩形サイズ、色、出力はTRCとWOMBのベイクに使います。枚方市駅は既存の破壊グループを `owner` で指定します。
5. 保存後、以下のコマンドを実行します。`seed` は原型を生成し直して編集内容を置き換えるため、通常の編集では `export` を使います。

```powershell
$blender = 'C:\Program Files\Blender Foundation\Blender 4.2\blender.exe'
$stage = 'womb'
& $blender --background "art/$stage.blend" --python-exit-code 2 --python scripts/stage-studio.py -- export
```

出力先は `public/studio/<stage>.js` です。頂点は1/256m単位で量子化され、照明マスクと頂点色を含めてコレクションごとに1回の描画にまとめられます。

## WOMB と TRC の再ベイク

新版の遮蔽と天井を遮光物として含め、既存躯体に対して Cycles で拡散光、間接光、AO を計算します。新設した立体の表面は TSL と実時間照明で仕上げます。旧版と新版の光源や遮光物が異なるため、照明画像は別ファイルです。遠景はベイク対象外です。

```powershell
$stage = 'womb'
$inputFile = Join-Path $env:TEMP "$stage-studio.json"
node "scripts/export-$stage-bake.mjs" $inputFile --studio
& $blender --background --factory-startup --python-exit-code 2 --python scripts/bake-trc.py -- $inputFile "public/lightmaps/${stage}2"
node scripts/compile-atlases.mjs
```

TRCは `$stage = 'trc'` で実行します。元の壁や床も変えた場合は旧版のベイクも必要です。旧版の出力先は `public/lightmaps/$stage` で、エクスポート時に `--studio` を省きます。

## 回帰確認

```powershell
node tests-studio.mjs
node tests-stage-rays.mjs
node tests-venue-routes.cjs
node tests-online.cjs
node --expose-gc tests-studio.mjs --bench
```

- `tests-studio.mjs` は光源・ジオメトリの一致、UVの誤差、スポーン、設置候補、ゲート、32個の遮蔽物の輪郭640か所を検査します。
- `tests-stage-rays.mjs` は通常と空間分割後の当たり面、距離、UVを比較します。壁の裏にいるモデルを描画から外した場合にも、判定や別カメラに影響しないことを確認します。
- `tests-venue-routes.cjs` はTRCとWOMBの新旧で、攻守それぞれ5体のBOTが20Hz・60Hzで指定した地点に着くかを検査します。戦闘や目標変更は除外しています。
- `--bench` は同じ新版でUV事前計算を切り替えます。Node.js上で最初の1組を除く7回のマップ生成時間の中央値を出します。画像ダウンロード、GPUでの初回描画、オンライン通信は測定に含みません。

## 計測例

同一PCで同一の新版マップについて、それぞれの最適化を有効・無効にして比較しました。初期化は上記の中央値、射線は1回のテスト内で全レイを処理した合計時間です。GPUのフレーム時間やFPSとは別の値です。

| マップ | マップ生成時間（通常 → UV事前計算） | 射線数 | 交差判定の合計（通常 → BVH） | BVH構築 |
| --- | ---: | ---: | ---: | ---: |
| TRC | 796.9 → 514.2 ms | 324 | 1105.9 → 137.2 ms | 26.8 ms |
| WOMB | 197.1 → 146.5 ms | 288 | 232.3 → 66.6 ms | 27.7 ms |
| 橋本駅 | 対象外 | 204 | 340.2 → 216.2 ms | 3.3 ms |
| 枚方市駅 | 対象外 | 228 | 606.2 → 95.5 ms | 79.1 ms |

ブラウザーでは空間分割の構築をメッシュごとにアイドル時間へ分散します。準備が終わるまでは通常の交差判定が動作します。

Microsoft Edgeのヘッドレス実行で WebGPU と WebGL2 の両方を確認しました。WebGPUで影の更新を固定して、同じBOT配置と視点で遮蔽判定のオン・オフを切り替えた際の画像は、TRCの8視点、WOMBの6視点で一致しました。TRCのAホールでは313回から42回、下MIDでは345回から74回に描画命令が減りました。見える人数や視点で結果は変わります。
