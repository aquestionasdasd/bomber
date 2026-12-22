# REBUILD 制作ガイド

ゲームのマップ選択で「再設計版」を選びます。「前回版」は Studio の4ステージ、「旧版」は従来の4ステージです。保存している選択はそのまま使えます。

| 再設計版 | 主な経路と目印 |
| --- | --- |
| [WOMB / 音の螺旋](http://127.0.0.1:8018/play.html?map=womb-v3&practice=1) | 1階のバーから東西の階段へ。Aは2階の吹き抜け、Bは4階のサブフロア。1→3階と4→2階の片道ゲートがあります。 |
| [TRC / 音の市](http://127.0.0.1:8018/play.html?map=trc-v3&practice=1) | 屋外の前庭から西展示棟、総合受付、東搬入口へ。A側はダクトとはしご、B側は地下搬入路で回り込めます。 |
| [橋本駅 / 北口デッキ](http://127.0.0.1:8018/play.html?map=hashimoto-v3&practice=1) | JR北口から地上のAバス乗り場、2階のBミウィ前へ。デッキがバス島を囲み、5本の階段が地上とつながります。 |
| [枚方市駅 / 南口歩道橋](http://127.0.0.1:8018/play.html?map=hirakata-v3&practice=1) | 南口から西のバス通りA、歩道橋から中央改札、東改札から枚方モール前Bへ。5本の階段が地上とつながります。南口では2台のバスが周回します。 |

リポジトリ直下で `node server.cjs` を実行すると、表のリンクからマップ練習を開始できます。対戦するときはゲーム内のモードを変更します。

## ChromeとEdgeの描画設定

デスクトップ版ChromeとEdgeの既定はWebGL2＋TSLです。MSAAを切り、3D描画を最大約207万ピクセルに制限します。負荷が続いた場合は縦横を88%、76%と段階的に落とし、余裕が続くと徐々に戻します。照準、メニュー、入力処理とゲーム進行は独立しています。旧ステージでの動的な影は1536px、更新は通常時に最大18Hzです。

Chromeの標準設定では、視点を動かしたときの表示待ちを減らすため、WebGL2の `desynchronized` を要求します。ブラウザーが受け付けない場合は通常の描画を続けます。適用状況は開発者ツールの `window.hashimotoGame.snapshot().lowLatencyCanvas` で確認できます。

- URLに `&quality=high` を追加すると、高画質設定でWebGPUを優先します。利用できない場合はWebGL2に切り替わります。
- `&quality=fast` を追加すると、他のブラウザーでも軽量設定で起動します。
- 画面のちらつきや横ずれがある場合は `&lowLatencyCanvas=0` で低遅延描画だけを切れます。
- 自動選択を上書きするには `&renderer=webgpu`、`&renderer=webgl2` または `&renderer=classic` を使います。

## ステージごとの遮蔽

`scripts/rebuild-plans.py` の `fixture` で位置、向き、床からの高さ、角の丸みを指定します。描画、衝突、戦術マップが同じ平面形状を使います。装飾の詳細は `scripts/rebuild-scenes.py` で変更できます。

読み込み時に `public/architecture.js` が近接する区画をまとめて描画命令を減らします。WOMBの階層、崩壊時に残る地面、バスによる破壊対象は個別に扱います。階段の上端にある壁は、上端から22cmの開口を除いて遮蔽に使います。Blender側で階段の断面を変えた場合は `public/stage-visibility.js` と `tests-rebuild.mjs` の射線テストも確認してください。

| ステージ | 主な遮蔽物 | 背景と目印 |
| --- | --- | --- |
| WOMB | スピーカー、ソファ、DJ卓、ボトルバー | ミラーボール、吸音壁、光の帯 |
| TRC | 頒布卓、試聴台、機材ケース、搬入コンテナ | ブース番号、アルバムジャケット、ライブステージ |
| 橋本駅 | 停車中のバスとタクシー、ロッカー、券売機 | 時計塔、環状デッキ、JR北口と商業施設 |
| 枚方市駅 | 本棚、植栽、カフェカウンター | T-SITE、サンプラザ、分岐する高架 |

タクシーは車体、窓、屋根に沿って段階的に当たり判定を狭めています。瓶や葉、細い縁などは装飾用で、個別の当たり判定はありません。

## 枚方市駅のバス

マップ練習で M を押して「南口バス停」を選び、停車したバスに F で乗ります。車内で運転手を倒し、もう一度 F で運転席に移ります。南口の停留所から W と A を押し続けると、左に曲がって中央の植栽に当たります。

運転者がいるバスが前進または後退して秒速0.5m以上になると、接触した地上の柱、間仕切り、カウンター、植栽、本棚が壊れます。対象は41個です。歩道橋、階段、外周と上階は維持します。破壊した物は次のラウンドで復元します。

平面図の `busTargets` と制作データの `busItems` は同じ順序です。Blenderのカスタムプロパティ `bus_target` が同じ部品は接地影や文字もまとめて書き出します。バッチの頂点数を表す32ビットのうち上位9ビットが破壊対象の番号です。0は固定の建築部分です。平面図で対象や順序を変えたら、必ず枚方市駅の .blend と .bin も再生成してください。

## 入口からの見通し

WOMBは吸音壁を直角に折り返し、TRCは展示ブースと搬入口の壁をずらしました。各入口から候補7地点へ、立ったときの目の高さ（床上1.62m）で射線を調べました。視点と候補の座標は `tests-rebuild.mjs` の `peeks` にあります。

| 入口 | 改修前 → 改修後 |
| --- | --- |
| WOMB 2F A 西・東 | 5 → 3、7 → 1 |
| WOMB 4F B 西・東 | 6 → 2、7 → 1 |
| TRC A 正面・側面 | 6 → 3、7 → 3 |
| TRC B 正面・側面 | 6 → 2、5 → 3 |

## 2駅の構成と参照資料

駅前の位置関係と見通しを公開資料から読み取り、線路の向きを基準にマップを回転・圧縮しました。商業棟の内装、階段の数と幅、壁、バスの軌道と設置範囲は対戦用です。時期の異なる資料を使っており、現地の最新の工事状況や実寸は再現していません。

- 橋本は[相模原市の駅前写真](https://www.city.sagamihara.kanagawa.jp/shisei/1026823/koikikoryu/nowthen/index.html)と[ミウィ橋本の案内図](https://www.mewe.jp/guide/access.jsp)を参照。JR北口から正面左にイオン、右にミウィを配置し、地上のバス島をデッキが囲みます。写真で目立つ水色の屋根に時計を加え、上下両方から探しやすい目印としました。
- 枚方市は[京阪の構内図](https://www.keihan.co.jp/traffic/station/stationinfo/pdf/090.pdf)、[枚方モールの周辺図](https://www.hirakata-mall.jp/access/)、[大阪府の写真](https://www.pref.osaka.lg.jp/o130170/kenshi_kikaku/viewspotosakaproject/4rdviewspot_hirakata.html)を参照。南口歩道橋から駅を背にすると左にT-SITE、右にサンプラザ。改札は2階で、3階相当の線路は景観用です。バスの描画と移動は `busLoop` の同じ楕円を使います。

プリエイム用の直角の壁は `pier` です。高さ1.62mの固定視点から同じ階の候補6地点に射線を引いたところ、この壁を除いた場合と配置した場合で、橋本Bの南階段上は5地点から1地点、枚方市Aの西入口は6地点から2地点に減りました。比較の基準は同じ新レイアウトです。全域の可視性や対戦勝率を示す値ではありません。`tests-rebuild.mjs` が配置後の見える地点、開始位置間の射線、枚方市のバス車体と固定障害物の接触を検査します。

## 制作と書き出し

各ステージの .blend には床、壁面、建具、照明、サインなどを独立したオブジェクトとして収録しています。1単位が1mで、ゲームの (x, y, z) はBlenderの (x, −z, y) です。形状の頂点カラーは `Paint` です。英字はフォントオブジェクト、日本語を含む案内板の文字はアウトラインをメッシュに変換して保存しています。Blender 4.2 のバックグラウンドモードで作成しています。

装飾の編集後はBlenderで保存してから、次の例のように書き出せます。ゲームは .blend を読み込まず、色と法線を含む圧縮メッシュを使います。

```powershell
$blender = 'C:\Program Files\Blender Foundation\Blender 4.2\blender.exe'
& $blender --background art/rebuild/womb.blend --python-exit-code 2 --python scripts/rebuild-scenes.py -- export
```

壁の移動や経路の変更は `scripts/rebuild-plans.py` に反映します。通行可能な平面の輪郭から、表示メッシュ用の面、物理形状、戦術マップを作ります。移動時の階段は連続した斜面、射線判定は個々の段です。床色は生成時にBlenderのBVHで遮蔽と日向をサンプリングし、照明の色を加算します。動的GIや全ステージのCyclesライトマップは使っていません。

**再生成すると指定したステージの .blend とゲームデータを上書きします。** 手作業の編集は先に別名で保存してください。Python 3.13、Shapely 2.1.2、FontTools 4.64.0 と Blender 4.2 で確認しました。

再生成時に `C:/Windows/Fonts/NotoSansJP-VF.ttf` を使います。別の場所にある場合は、環境変数 `BOMBER_JP_FONT` に日本語フォントのファイルパスを指定してください。可変フォントは太さ800で出力します。既存の .blend からの書き出しやゲームのプレイにフォントのインストールは不要です。

```powershell
python -m pip install shapely==2.1.2 fonttools==4.64.0
$plans = Join-Path $env:TEMP 'bomber-rebuild'
python scripts/rebuild-plans.py $plans
& $blender --background --factory-startup --python-exit-code 2 --python scripts/rebuild-scenes.py -- $plans womb trc hashimoto hirakata
node tests-rebuild.mjs
node tests-bus-impact-game.cjs --rebuild
node tests-venue-routes.cjs --rebuild
```

駅だけ作り直す場合は、上の計画生成コマンドの `$plans` の後に `hashimoto hirakata` を付け、Blenderにもこの2ステージだけを渡してください。

最初のテストはメッシュ、開始位置、設置位置、練習場、階段と各ステージの遮蔽物を横切る射線、ギミック、建物崩壊後の床、可変解像度を検証します。2番目はバスへの乗車、ステアリング操作、衝突、破壊音の通知、ホストとゲストの状態同期を検証します。3番目は目標地点を固定し、攻守それぞれ5体で20Hzと60Hzの移動を検証します。交戦やバスへの衝突などを含む全試合展開の検証には、実際のプレイも必要です。

## 2026-12-18 の確認範囲

4ステージ合計で配置118地点、階段18本、遮蔽物8か所、固定目標へのBOT移動延べ80件が通りました。再設計版4マップはEdgeの既定設定（WebGL2＋TSL）で対戦を開始し、95フレーム後に9体全員が移動していることをヘッドレス実行で確認しました。WebGPUでも外観を確認しました。60Hzの固定目標テストで攻撃側BOTが橋本のAへ14.8秒、Bへ15.8秒、枚方市のAへ16.4秒、Bへ18.9秒で到達しました。長時間の対戦やフレームレートの比較はこの確認に含みません。

旧配置の `mid-column-13` を参照する `tests-bus-demolition-game.cjs` と、破壊単位が82を超えると仮定する `tests-bus-architecture.cjs` は変更前から失敗します。従来版の現在のモデルは39単位で、`tests-hirakata-complete-map.cjs`、`tests-hirakata-complete-traffic.cjs`、`tests-hirakata-complete-game.cjs` で確認しました。
