# 実装メモ

仕様書は Claude のドキュメント「電磁誘導検出アプリ 仕様書（コイル＋スマホのマイク入力）」。

## 構成

| 場所 | 中身 |
| --- | --- |
| public/recorder-worklet.js | AudioWorklet：標本を 1024 個ずつメインスレッドへ送る（加工しない） |
| src/audio/capture.ts | getUserMedia（echoCancellation・noiseSuppression・autoGainControl を false）、入力機器の一覧 |
| src/audio/engine.ts | 直近 3 秒のリングバッファ、トリガー記録、手動記録、レベル |
| src/core/ring.ts | リングバッファ（通し番号で取り出す） |
| src/core/trigger.ts | 1 ms の移動平均の絶対値がしきい値を超えたら、前後を切り出す |
| src/core/filters.ts | 移動平均、中央値、外れ値に強い標準偏差、雑音からしきい値の目安（6σ、下限 0.003） |
| src/core/pulse.ts | 最大・最小と、その間で符号が変わる位置 |
| src/core/wav.ts・csv.ts | WAV（PCM 8〜32 ビット、浮動小数）の読み込みと 16 ビットでの書き出し、CSV の読み書き |
| src/ui/ | 準備・記録・解析の各タブ、波形グラフ（WaveView）、いまの入力（LiveScope） |

## 決めごと

- 値は入力いっぱいを 1 とした相対値。ボルトへの換算はしない（端末ごとに違い、校正できない）。
- 解析では、記録全体の中央値を直流分として引いてから表示・検出する。
- 記録はメモリの中だけ（最大 20 件）。ページを閉じると消える。

## 動作確認

- 自動テスト：作った信号（双極子のパルス＋雑音）で、トリガーの切り出し・極値と符号の変わり目の検出・WAV と CSV の往復を確かめる。
- ブラウザでの確認：実測した波形（銅線 17 回巻き＋磁石 1 個の落下）を WAV にし、Chromium の偽のマイク入力（--use-file-for-fake-audio-capture）として流して、トリガー記録から解析までを通した。検出した山 +0.0524、谷 −0.0437 は、元の記録を直接解析した値と一致した。
